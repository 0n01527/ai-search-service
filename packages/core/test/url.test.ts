import { checkPublicUrl, createItem, createQuotaPolicy, processUrlJob, asUserId, asJobId } from '@dmi/core';
import type { PageFetcher, VideoFetcher } from '@dmi/core';
import { aUser, fakeHasher, fixedClock, sequentialIds } from '@dmi/core/testing';
import { memoryBlobs, memoryChunks, memoryDailyCounters, memoryItems, memoryJobs, memoryKeywordIndex } from '@dmi/adapters-local';

describe('SSRF 방어 (NFR-07)', () => {
  it.each([
    ['http://127.0.0.1/', false], ['http://localhost:8080/', false], ['http://10.0.0.5/x', false], ['http://192.168.0.1', false], ['http://169.254.169.254/latest', false],
    ['http://[::1]/', false], ['http://[fd00::1]/', false], ['http://[::ffff:127.0.0.1]/', false], ['http://0x7f.1/', false], ['http://2130706433/', false], ['http://intranet/', false],
    ['ftp://example.com/', false], ['file:///etc/passwd', false], ['http://user:pw@example.com/', false], ['https://example.com:8443/', false], ['http://printer.local/', false],
    ['https://example.com/a?b=1', true], ['http://news.example.co.kr:80/x', true], ['https://8.8.8.8/', true],
  ])('%s → %s', (u, okay) => {
    expect(checkPublicUrl(u).ok).toBe(okay);
  });
});

describe('URL 수집 (FR-01·09)', () => {
  async function setup(fetcher: PageFetcher) {
    const d = { items: memoryItems(), chunks: memoryChunks(), keywordIndex: memoryKeywordIndex(), blobs: memoryBlobs(), jobs: memoryJobs(), counters: memoryDailyCounters(), quota: createQuotaPolicy(), ids: sequentialIds('it'), clock: fixedClock(), pages: fetcher, hasher: fakeHasher() };
    const user = aUser({ id: asUserId('u1') });
    const r = await createItem(d, user, { meta: { fileName: 'https://news.example.com/a', mime: 'text/uri-list', size: 10, sha256: 'c'.repeat(64), kind: 'url', sourceUrl: 'https://news.example.com/a', textLength: 0, needsExtraction: true }, chunks: [], storeOriginal: false });
    if (!r.ok) throw new Error();
    const job = (await d.jobs.claim(asJobId(`${r.value.item.id}:fetch:0`), { now: 0, leaseMs: 1000, by: 't' }))!;
    return { d, user, item: r.value.item, job };
  }
  it('본문을 조각으로 저장하고 제목·사본을 남긴 뒤 임베딩·분류가 이어진다', async () => {
    const { d, user, item, job } = await setup({ fetchPage: async (url) => ({ finalUrl: url, title: '소켓 기사', text: '# 소켓\n\nUDP는 경계가 있다.\n\n## TCP\n\n스트림이다.', html: '<html>…</html>', mime: 'text/html' }) });
    expect(await processUrlJob(d, job)).toBe('done');
    const it = (await d.items.get(user.id, item.id))!;
    expect(it).toMatchObject({ title: '소켓 기사', status: 'processing' });
    expect(it.blobKey).toMatch(/^page\/u1\//u);
    expect((await d.keywordIndex.search(user.id, ['스트림'], 5))[0]?.itemId).toBe(item.id);
    expect((await d.chunks.listByItem(user.id, item.id)).at(-1)?.locator.section).toBe('TCP');
    expect((await d.jobs.list(user.id, 10)).map((j) => `${j.kind}:${j.status}`).sort()).toEqual(['classify:queued', 'embed:queued', 'fetch:done']);
  });
  it('받지 못하면 링크만 남긴다', async () => {
    const { d, user, item, job } = await setup({ fetchPage: async () => { throw new Error('timeout'); } });
    expect(await processUrlJob(d, job)).toBe('link-only');
    expect((await d.items.get(user.id, item.id))?.status).toBe('ready');
  });
});

describe('유튜브 링크 (FR-04, Day 55)', () => {
  it('여러 모양의 유튜브 주소에서 영상 id·시작 시각을 읽는다', async () => {
    const { youtubeId, youtubeStart, captionBlocks, clock } = await import('@dmi/core');
    for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s', 'https://youtu.be/dQw4w9WgXcQ?si=abc', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ']) expect(youtubeId(u), u).toBe('dQw4w9WgXcQ');
    for (const u of ['https://example.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/@channel', 'https://www.youtube.com/watch?v=short', 'not a url']) expect(youtubeId(u), u).toBeNull();
    expect([youtubeStart('https://youtu.be/x?t=90'), youtubeStart('https://youtu.be/x?t=1h2m3s'), youtubeStart('https://youtu.be/x')]).toEqual([90, 3723, null]);
    expect([clock(192_400), clock(3_723_000)]).toEqual(['03:12', '1:02:03']);
    // 60초 창, 자동 자막의 반복 줄은 한 번만
    const b = captionBlocks([{ startMs: 0, text: '안녕하세요' }, { startMs: 2000, text: '안녕하세요' }, { startMs: 30_000, text: 'UDP는' }, { startMs: 61_000, text: '경계가 있습니다' }, { startMs: 70_000, text: '[음악]' }]);
    expect(b).toEqual([{ text: '안녕하세요 UDP는', locator: { time: '00:00' } }, { text: '경계가 있습니다', locator: { time: '01:01' } }]);
  });

  async function setupVideo(videos: VideoFetcher) {
    const d = { items: memoryItems(), chunks: memoryChunks(), keywordIndex: memoryKeywordIndex(), blobs: memoryBlobs(), jobs: memoryJobs(), counters: memoryDailyCounters(), quota: createQuotaPolicy(), ids: sequentialIds('it'), clock: fixedClock(), pages: { fetchPage: async () => { throw new Error('유튜브는 페이지로 받지 않는다'); } }, videos, hasher: fakeHasher() };
    const user = aUser({ id: asUserId('u1') });
    const url = 'https://youtu.be/dQw4w9WgXcQ?si=share';
    const r = await createItem(d, user, { meta: { fileName: url, mime: 'text/uri-list', size: 10, sha256: 'd'.repeat(64), kind: 'video', sourceUrl: url, textLength: 0, needsExtraction: true }, chunks: [], storeOriginal: false });
    if (!r.ok) throw new Error();
    const job = (await d.jobs.claim(asJobId(`${r.value.item.id}:fetch:0`), { now: 0, leaseMs: 1000, by: 't' }))!;
    return { d, user, item: r.value.item, job };
  }
  it('자막이 있으면 "03:12" 위치가 붙은 조각으로, 제목·채널·설명도 검색된다', async () => {
    const { d, user, item, job } = await setupVideo({ youtube: async () => ({ title: 'UDP 소켓 강의', author: '호서대', description: '7주차 강의', lengthSec: 754, captions: [{ startMs: 192_000, text: '데이터그램은 경계가 있습니다' }], captionLang: 'ko' }) });
    expect(await processUrlJob(d, job)).toBe('done');
    const it = (await d.items.get(user.id, item.id))!;
    expect(it).toMatchObject({ kind: 'video', title: 'UDP 소켓 강의', sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', status: 'processing' });
    const cs = await d.chunks.listByItem(user.id, item.id);
    expect(cs.find((c) => c.text.includes('데이터그램'))!.locator).toEqual({ time: '03:12' });
    expect((await d.keywordIndex.search(user.id, ['호서대'], 5))[0]?.itemId).toBe(item.id);
  });
  it('자막을 못 받아도 저장은 성공 (제목·설명만), 아무것도 못 받으면 링크만', async () => {
    const a = await setupVideo({ youtube: async () => ({ title: '제목', author: '채널', description: '', lengthSec: null, captions: null, captionLang: null }) });
    expect(await processUrlJob(a.d, a.job)).toBe('done');
    expect((await a.d.chunks.listByItem(a.user.id, a.item.id)).map((c) => c.text)).toEqual(['제목\n\n채널']);
    const b = await setupVideo({ youtube: async () => { throw new Error('oembed:404'); } });
    expect(await processUrlJob(b.d, b.job)).toBe('link-only');
    expect(await b.d.items.get(b.user.id, b.item.id)).toMatchObject({ kind: 'video', status: 'ready' });
  });
});

import { checkPublicUrl, createItem, createQuotaPolicy, processUrlJob, asUserId, asJobId } from '@dmi/core';
import type { PageFetcher } from '@dmi/core';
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
    const job = (await d.jobs.claim(asJobId(`${r.value.item.id}:extract:0`), { now: 0, leaseMs: 1000, by: 't' }))!;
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
    expect((await d.jobs.list(user.id, 10)).map((j) => `${j.kind}:${j.status}`).sort()).toEqual(['classify:queued', 'embed:queued', 'extract:done']);
  });
  it('받지 못하면 링크만 남긴다', async () => {
    const { d, user, item, job } = await setup({ fetchPage: async () => { throw new Error('timeout'); } });
    expect(await processUrlJob(d, job)).toBe('link-only');
    expect((await d.items.get(user.id, item.id))?.status).toBe('ready');
  });
});

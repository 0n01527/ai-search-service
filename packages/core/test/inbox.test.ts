import { approveInbox, asCategoryId, asItemId, asUserId, attachInboxFile, createQuotaPolicy, createShare, getUniverse, INBOX, listInbox, rejectInbox, searchItems, sendToInbox } from '@dmi/core';
import type { InboxDeps, ShareDeps } from '@dmi/core';
import { aCategory, aUser, fixedClock, hashEmbedder, sequentialIds, sequentialTokens } from '@dmi/core/testing';
import { memoryBlobs, memoryCategories, memoryChunks, memoryDailyCounters, memoryInbox, memoryItemLinks, memoryItems, memoryJobs, memoryKeywordIndex, memoryRateLimiter, memorySettings, memoryShares, memoryUsers, memoryVectorIndex } from '@dmi/adapters-local';

const owner = aUser({ id: asUserId('u_o'), role: 'owner' });
const net = asCategoryId('c_net');
const meta = (sha: string, over: Record<string, unknown> = {}) => ({ fileName: '과제.txt', mime: 'text/plain', size: 30, sha256: sha.repeat(64).slice(0, 64), kind: 'text' as const, textLength: 20, ...over });

async function setup(canUpload = true) {
  const items = memoryItems();
  const d: InboxDeps & ShareDeps & Record<string, unknown> = {
    items, chunks: memoryChunks(), keywordIndex: memoryKeywordIndex(), blobs: memoryBlobs(), jobs: memoryJobs(), counters: memoryDailyCounters(), quota: createQuotaPolicy(),
    ids: sequentialIds('i'), clock: fixedClock(), shares: memoryShares(), users: memoryUsers(), categories: memoryCategories(items), tokens: sequentialTokens(),
    vectors: memoryVectorIndex(), links: memoryItemLinks(), inbox: memoryInbox(), rateLimiter: memoryRateLimiter(), embedder: hashEmbedder(64), settings: memorySettings(), minVectorScore: 0.1,
  };
  await d.users.create(owner);
  await d.categories.create(aCategory({ id: net, userId: owner.id, name: '네트워크' }));
  const s = await createShare(d, owner, { scope: 'category', targetId: net, access: 'link', expires: '7d', canUpload });
  if (!s.ok) throw new Error(s.error.code);
  return { d, token: s.value.share.token };
}

describe('받은 자료함 (FR-27)', () => {
  it('승인 전에는 검색·우주·라이브러리에 안 보이고, 승인하면 보통 자료처럼 처리된다', async () => {
    const { d, token } = await setup();
    const r = await sendToInbox(d, token, null, { meta: meta('a'), chunks: [{ text: '소켓 과제 제출합니다', locator: {} }], storeOriginal: false, guestName: '민아', note: '7주차' });
    if (!r.ok || !r.value.itemId) throw new Error(JSON.stringify(r));
    const id = r.value.itemId;
    expect((await searchItems(d as never, owner, '소켓')).hits).toEqual([]);
    expect((await getUniverse(d as never, owner, { level: 'universe' }))!.total).toBe(0);
    expect((await d.items.list(owner.id, {})).items).toEqual([]);
    expect((await d.jobs.list(owner.id, 10))).toEqual([]);
    const box = await listInbox(d, owner);
    expect(box.map((b) => [b.item.title, b.entry.guestName, b.entry.note, b.shareTitle, b.item.categoryId])).toEqual([['과제.txt', '민아', '7주차', '네트워크', net]]);

    expect(await approveInbox(d, owner, id)).toEqual({ ok: true, value: true });
    expect((await d.items.get(owner.id, id))?.status).toBe('processing');
    expect((await d.jobs.list(owner.id, 10)).map((j) => j.kind).sort()).toEqual(['classify', 'embed']);
    expect((await searchItems(d as never, owner, '소켓')).hits.map((h) => h.item.id)).toEqual([id]);
    expect(await listInbox(d, owner)).toEqual([]);
  });
  it('거절하면 조각·원본까지 지운다', async () => {
    const { d, token } = await setup();
    const r = await sendToInbox(d, token, null, { meta: meta('b'), chunks: [{ text: '광고', locator: {} }], storeOriginal: true, guestName: '누군가' });
    if (!r.ok || !r.value.itemId) throw new Error();
    expect(r.value.needsFile).toBe(true);
    expect((await attachInboxFile(d, token, null, r.value.itemId, { body: new Uint8Array(30), size: 30 })).ok).toBe(true);
    // 한 번 올린 원본은 다시 못 바꾼다
    expect((await attachInboxFile(d, token, null, r.value.itemId, { body: new Uint8Array(30), size: 30 })).ok).toBe(false);
    const it = (await d.items.get(owner.id, r.value.itemId))!;
    expect(await d.blobs.get(it.blobKey!)).not.toBeNull();
    expect(await rejectInbox(d, owner, it.id)).toEqual({ ok: true, value: true });
    expect(await d.items.get(owner.id, it.id)).toBeNull();
    expect(await d.chunks.listByItem(owner.id, it.id)).toEqual([]);
    expect(await d.blobs.get(it.blobKey!)).toBeNull();
  });
  it('보내기를 켜지 않은 링크·이름 없음·큰 파일·하루 한도는 거절', async () => {
    const closed = await setup(false);
    expect(await sendToInbox(closed.d, closed.token, null, { meta: meta('c'), chunks: [], storeOriginal: false, guestName: '민아' })).toEqual({ ok: false, error: { code: 'INBOX_CLOSED' } });
    const { d, token } = await setup();
    expect((await sendToInbox(d, token, null, { meta: meta('d'), chunks: [], storeOriginal: false, guestName: '  ' })).ok).toBe(false);
    expect(await sendToInbox(d, token, null, { meta: meta('e', { size: INBOX.maxBytes + 1 }), chunks: [], storeOriginal: true, guestName: '민아' })).toMatchObject({ ok: false, error: { code: 'FILE_TOO_LARGE' } });
    for (let k = 0; k < INBOX.perShareDaily; k++) await sendToInbox(d, token, null, { meta: meta(`f${k}`), chunks: [], storeOriginal: false, guestName: '민아' });
    expect(await sendToInbox(d, token, null, { meta: meta('g'), chunks: [], storeOriginal: false, guestName: '민아' })).toEqual({ ok: false, error: { code: 'INBOX_DAILY_LIMIT', params: { limit: INBOX.perShareDaily } } });
  });
  it('항목 공유에는 보내기를 켤 수 없고, 남의 자료함 항목은 승인할 수 없다', async () => {
    const { d, token } = await setup();
    expect((await createShare(d, owner, { scope: 'item', targetId: 'x', access: 'link', expires: '7d', canUpload: true })).ok).toBe(false);
    const r = await sendToInbox(d, token, null, { meta: meta('h'), chunks: [], storeOriginal: false, guestName: '민아' });
    if (!r.ok || !r.value.itemId) throw new Error();
    const other = aUser({ id: asUserId('u_x') });
    expect(await approveInbox(d, other, r.value.itemId)).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(await approveInbox(d, owner, asItemId('nope'))).toEqual({ ok: false, error: { code: 'not_found' } });
  });
});

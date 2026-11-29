import { appendChunks, attachFile, createItem, createQuotaPolicy, precheck, LIMITS, asUserId } from '@dmi/core';
import type { IngestDeps, ItemMeta } from '@dmi/core';
import { aUser, fixedClock, sequentialIds } from '@dmi/core/testing';
import { memoryBlobs, memoryChunks, memoryDailyCounters, memoryItems, memoryJobs, memoryKeywordIndex } from '@dmi/adapters-local';

function deps() {
  const d: IngestDeps & { jobs: ReturnType<typeof memoryJobs> } = { items: memoryItems(), chunks: memoryChunks(), keywordIndex: memoryKeywordIndex(), blobs: memoryBlobs(), jobs: memoryJobs(), counters: memoryDailyCounters(), quota: createQuotaPolicy(), ids: sequentialIds('it'), clock: fixedClock() };
  return d;
}
const owner = aUser({ id: asUserId('u_o'), role: 'owner' });
const member = aUser({ id: asUserId('u_m'), role: 'member', email: 'm@x.com' });
const meta = (over: Partial<ItemMeta> = {}): ItemMeta => ({ fileName: '소켓.pdf', mime: 'application/pdf', size: 1000, sha256: 'a'.repeat(64), kind: 'pdf', textLength: 20, ...over });
const chunks = [{ text: 'UDP 소켓은 경계가 있다', locator: { page: 1 } }, { text: 'TCP는 스트림이다', locator: { page: 2 } }];

describe('업로드 (FR-05·06·13)', () => {
  it('항목·조각을 저장하고 바로 키워드로 찾히며, 임베딩·분류 작업이 줄을 선다', async () => {
    const d = deps();
    const r = await createItem(d, owner, { meta: meta(), chunks, storeOriginal: true });
    if (!r.ok) throw new Error(r.error.code);
    expect(r.value).toMatchObject({ duplicate: false, needsFile: true });
    expect(r.value.item).toMatchObject({ status: 'processing', blobKey: `blob/u_o/${'a'.repeat(64)}`, title: '소켓.pdf' });
    expect((await d.keywordIndex.search(owner.id, ['소켓'], 5))[0]?.chunkId).toBe('it_0001:0');
    expect((await d.chunks.listByItem(owner.id, r.value.item.id)).map((c) => c.locator.page)).toEqual([1, 2]);
    expect((await d.jobs.list(owner.id, 10)).map((j) => j.kind).sort()).toEqual(['classify', 'embed']);
  });
  it('같은 파일을 다시 올리면 기존 항목을 돌려주고 다시 처리하지 않는다', async () => {
    const d = deps();
    const a = await createItem(d, owner, { meta: meta(), chunks, storeOriginal: true });
    const b = await createItem(d, owner, { meta: meta({ fileName: '다른이름.pdf' }), chunks, storeOriginal: true });
    expect(b.ok && b.value).toMatchObject({ duplicate: true, needsFile: false });
    expect(a.ok && b.ok && a.value.item.id === b.value.item.id).toBe(true);
    expect(await d.jobs.list(owner.id, 10)).toHaveLength(2);
    const other = await createItem(d, member, { meta: meta(), chunks, storeOriginal: false });
    expect(other.ok && other.value.duplicate).toBe(false);
  });
  it('25MiB 초과·용량 초과·조각 200개 초과는 코드로 거절', async () => {
    const d = deps();
    const big = await createItem(d, owner, { meta: meta({ size: LIMITS.fileMaxBytes + 1 }), chunks, storeOriginal: true });
    expect(!big.ok && big.error.code).toBe('FILE_TOO_LARGE');
    const m = await createItem(d, member, { meta: meta({ size: 21 * 1024 * 1024 }), chunks, storeOriginal: true });
    expect(!m.ok && m.error).toEqual({ code: 'STORAGE_QUOTA_EXCEEDED', params: { limit: 20 * 1024 * 1024, used: 0 } });
    const many = await createItem(d, owner, { meta: meta(), chunks: Array.from({ length: 201 }, () => chunks[0]!), storeOriginal: false });
    expect(!many.ok && many.error.code).toBe('TOO_MANY_CHUNKS');
  });
  it('원본 없이 본문만이면 용량을 세지 않는다', async () => {
    const d = deps();
    const r = await createItem(d, member, { meta: meta({ size: 21 * 1024 * 1024 }), chunks, storeOriginal: false });
    expect(r.ok && r.value.needsFile).toBe(false);
  });
  it('긴 문서는 나머지 조각을 이어 받는다', async () => {
    const d = deps();
    const r = await createItem(d, owner, { meta: meta(), chunks, storeOriginal: false });
    if (!r.ok) throw new Error();
    const more = await appendChunks(d, owner, r.value.item.id, { start: 2, chunks: [{ text: '세 번째 조각', locator: { page: 3 } }] });
    expect(more.ok && more.value.complete).toBe(false);
    expect((await d.chunks.listByItem(owner.id, r.value.item.id)).map((c) => c.ord)).toEqual([0, 1, 2]);
    expect((await appendChunks(d, member, r.value.item.id, { start: 3, chunks: [] })).ok).toBe(false);
  });
  it('원본은 크기가 맞을 때만 붙는다', async () => {
    const d = deps();
    const r = await createItem(d, owner, { meta: meta({ size: 3 }), chunks, storeOriginal: true });
    if (!r.ok) throw new Error();
    expect((await attachFile(d, owner, r.value.item.id, { body: new Uint8Array([1, 2]), size: 2, mime: 'x' })).ok).toBe(false);
    expect((await attachFile(d, owner, r.value.item.id, { body: new Uint8Array([1, 2, 3]), size: 3, mime: 'x' })).ok).toBe(true);
    expect((await d.blobs.get(r.value.item.blobKey!))?.data.length).toBe(3);
  });
  it('미리 확인: 중복이면 기존 항목, 하루 업로드 한도를 본다', async () => {
    const d = deps();
    await d.counters.add('2026-11-21', '*', { uploads: LIMITS.uploadsPerDay });
    expect((await precheck(d, owner, { sha256: 'b'.repeat(64), size: 1, storeOriginal: true })).error?.code).toBe('DAILY_UPLOAD_LIMIT');
  });
  it('추출을 못 한 문서는 "추출 대기"로 저장되고 추출 작업만 선다', async () => {
    const d = deps();
    const r = await createItem(d, owner, { meta: meta({ kind: 'hwp', needsExtraction: true }), chunks: [], storeOriginal: true });
    expect(r.ok && r.value.item.status).toBe('awaiting_extract');
    expect((await d.jobs.list(owner.id, 5)).map((j) => j.kind)).toEqual(['extract']);
  });
});

describe('긴 문서는 조각이 다 와야 임베딩·분류', () => {
  it('chunkCount보다 적게 보내면 작업을 미루고, 마지막 묶음에서 시작', async () => {
    const d = deps();
    const r = await createItem(d, owner, { meta: meta({ chunkCount: 3 }), chunks, storeOriginal: false });
    if (!r.ok) throw new Error();
    expect(await d.jobs.list(owner.id, 10)).toHaveLength(0);
    const more = await appendChunks(d, owner, r.value.item.id, { start: 2, chunks: [{ text: '끝', locator: {} }], total: 3 });
    expect(more.ok && more.value.complete).toBe(true);
    expect((await d.jobs.list(owner.id, 10)).map((j) => j.kind).sort()).toEqual(['classify', 'embed']);
  });
});

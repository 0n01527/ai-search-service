import { appendChunks, asUserId, createQuotaPolicy, restoreFromExport } from '@dmi/core';
import type { RestoreInput } from '@dmi/core';
import { aUser, fixedClock, sequentialIds } from '@dmi/core/testing';
import { memoryBlobs, memoryCategories, memoryChunks, memoryDailyCounters, memoryItems, memoryJobs, memoryKeywordIndex } from '@dmi/adapters-local';

const NOW = Date.UTC(2026, 10, 24, 3);
const me = aUser({ id: asUserId('u_o'), role: 'owner' });
function setup() {
  const items = memoryItems();
  return { items, chunks: memoryChunks(), categories: memoryCategories(items), keywordIndex: memoryKeywordIndex(), blobs: memoryBlobs(), jobs: memoryJobs(), counters: memoryDailyCounters(), quota: createQuotaPolicy(), ids: sequentialIds('x'), clock: fixedClock(NOW) };
}
const meta = (sha: string, extra: object = {}) => ({ fileName: 'udp.pdf', mime: 'application/pdf', size: 10, sha256: sha.repeat(64), kind: 'pdf' as const, textLength: 9, ...extra });
const restored = (over: Partial<RestoreInput> = {}): RestoreInput => ({
  category: ['네트워크', '소켓'], title: 'UDP 강의 정리', summaryShort: 'UDP는 경계가 있다', summaryLong: '긴 요약', docType: 'lecture', tags: ['UDP', '소켓'], docDate: '2026-10-01',
  entities: ['RFC 768'], memo: '시험 범위', userEdited: { title: true }, aiProvider: 'runner', createdAt: Date.UTC(2026, 9, 1), ...over,
});

describe('zip 복원 한 건 (FR-31)', () => {
  it('AI가 만든 메타데이터가 있으면 그대로 넣고 임베딩만 한다 (분류 다시 안 함)', async () => {
    const d = setup();
    const r = await restoreFromExport(d, me, { meta: meta('a'), chunks: [{ text: 'UDP 소켓', locator: { page: 1 } }], storeOriginal: true, restore: restored() });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ duplicate: false, needsFile: true });
    const it = (await d.items.get(me.id, r.value.item.id))!;
    expect(it).toMatchObject({ status: 'ready', title: 'UDP 강의 정리', summaryShort: 'UDP는 경계가 있다', tags: ['UDP', '소켓'], memo: '시험 범위', aiProvider: 'runner', createdAt: Date.UTC(2026, 9, 1), userEdited: { title: true, category: false, tags: false } });
    const cats = await d.categories.list(me.id);
    const child = cats.find((c) => c.id === it.categoryId)!;
    expect([cats.find((c) => c.id === child.parentId)!.name, child.name]).toEqual(['네트워크', '소켓']);
    expect((await d.jobs.list(me.id, 10)).map((j) => j.kind)).toEqual(['embed']);
  });
  it('같은 파일이 이미 있으면 건너뛰고 카테고리도 만들지 않는다', async () => {
    const d = setup();
    await restoreFromExport(d, me, { meta: meta('b'), chunks: [{ text: 'x', locator: {} }], storeOriginal: true, restore: restored({ category: [] }) });
    const again = await restoreFromExport(d, me, { meta: meta('b'), chunks: [{ text: 'x', locator: {} }], storeOriginal: true, restore: restored() });
    expect(again.ok && again.value.duplicate).toBe(true);
    expect(await d.categories.list(me.id)).toEqual([]);
  });
  it('AI 요약이 없던 항목(AI 끄기)은 보통처럼 분류까지 맡기고, 미래 시각은 지금으로', async () => {
    const d = setup();
    const r = await restoreFromExport(d, me, { meta: meta('c'), chunks: [{ text: 'x', locator: {} }], storeOriginal: false, restore: restored({ summaryShort: '', aiProvider: null, category: [], createdAt: NOW + 1e9 }) });
    if (!r.ok) throw new Error('fail');
    expect(r.value.item).toMatchObject({ status: 'processing', createdAt: NOW, categoryId: null });
    expect((await d.jobs.list(me.id, 10)).map((j) => j.kind).sort()).toEqual(['classify', 'embed']);
  });
  it('긴 문서를 나눠 보내도 복원한 항목은 임베딩만', async () => {
    const d = setup();
    const r = await restoreFromExport(d, me, { meta: meta('d', { chunkCount: 3 }), chunks: [{ text: '1', locator: {} }], storeOriginal: true, restore: restored() });
    if (!r.ok) throw new Error('fail');
    expect(await d.jobs.list(me.id, 10)).toEqual([]);
    await appendChunks(d, me, r.value.item.id, { start: 1, chunks: [{ text: '2', locator: {} }, { text: '3', locator: {} }], total: 3 });
    expect((await d.jobs.list(me.id, 10)).map((j) => j.kind)).toEqual(['embed']);
  });
});

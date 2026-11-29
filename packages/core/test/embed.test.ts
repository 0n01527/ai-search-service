import { asChunkId, asItemId, asJobId, asUserId, createQuotaPolicy, groupForEmbedding, meanVector, runEmbedJob, LIMITS, cosine } from '@dmi/core';
import type { EmbedDeps, Job } from '@dmi/core';
import { aChunk, anItem, aUser, fixedClock, hashEmbedder } from '@dmi/core/testing';
import { memoryCategories, memoryItemLinks, memoryChunks, memoryDailyCounters, memoryItems, memoryJobs, memoryUsage, memoryUsers, memoryVectorIndex } from '@dmi/adapters-local';

const U = asUserId('u1');
async function setup(nChunks: number, role: 'owner' | 'member' = 'owner') {
  const items = memoryItems();
  const d: EmbedDeps = { items, chunks: memoryChunks(), users: memoryUsers(), vectors: memoryVectorIndex(), categories: memoryCategories(items), links: memoryItemLinks(), embedder: { ...hashEmbedder(256), space: { model: 'hash:256', dimensions: 256 }, embed: async (t, p, o) => ({ ...(await hashEmbedder(256).embed(t, p, o)), neurons: 0.5, inputTokens: 100 }) }, jobs: memoryJobs(), usage: memoryUsage(), counters: memoryDailyCounters(), quota: createQuotaPolicy(), clock: fixedClock() };
  await d.users.create(aUser({ id: U, role }));
  const item = anItem({ id: asItemId('i1'), userId: U, title: '소켓' });
  await d.items.create(item);
  await d.chunks.insertMany(Array.from({ length: nChunks }, (_, k) => aChunk({ id: asChunkId(`i1:${k}`), itemId: item.id, userId: U, ord: k, text: `소켓 조각 ${k} UDP 경계` })));
  const job: Job = { id: asJobId('i1:embed:0'), userId: U, itemId: item.id, kind: 'embed', status: 'queued', attempts: 0, runAfter: 0, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: 0 };
  await d.jobs.enqueue(job);
  const leased = (await d.jobs.claim(job.id, { now: 0, leaseMs: 1000, by: 't' }))!;
  return { d, job: leased };
}

describe('임베딩 작업 (FR-14)', () => {
  it('조각 벡터와 항목 벡터(item:<id>)를 넣고 사용량을 남긴다', async () => {
    const { d, job } = await setup(3);
    expect(await runEmbedJob(d, job)).toBe('done');
    expect(await d.vectors.count(U)).toBe(4);
    expect((await d.vectors.getItemVectors(U, [asItemId('i1')])).size).toBe(1);
    expect(await d.usage.daily('2026-11-21')).toMatchObject({ calls: 1, neurons: 0.5 });
    expect((await d.counters.get('2026-11-21', '*')).neurons).toBe(0.5);
    expect((await d.jobs.get(job.id))?.status).toBe('done');
    // 끝나면 지식 우주에 자리가 생긴다
    expect((await d.items.get(U, asItemId('i1')))?.layout).not.toBeNull();
  });
  it('조각이 40개를 넘으면 묶어서 40개 이하', async () => {
    const { d, job } = await setup(100);
    await runEmbedJob(d, job);
    expect(await d.vectors.count(U)).toBe(34 + 1);
    expect(groupForEmbedding(Array.from({ length: 100 }, (_, k) => aChunk({ id: asChunkId(`x:${k}`) })), 40).length).toBeLessThanOrEqual(LIMITS.vectorsPerItem);
  });
  it('회원 벡터 300개 한도를 넘지 않는다', async () => {
    const { d, job } = await setup(50, 'member');
    await d.vectors.upsert(U, Array.from({ length: 290 }, (_, k) => ({ id: `old:${k}`, itemId: asItemId('old'), vector: new Float32Array(256), kind: 'chunk' as const })));
    await runEmbedJob(d, job);
    expect(await d.vectors.count(U)).toBe(300);
  });
  it('하루 뉴런 예산을 넘으면 내일로 미룬다 (키워드 검색은 그대로)', async () => {
    const { d, job } = await setup(3);
    await d.counters.add('2026-11-21', '*', { neurons: LIMITS.neuronBudget });
    expect(await runEmbedJob(d, job)).toBe('deferred');
    expect((await d.jobs.get(job.id))?.runAfter).toBe(Date.UTC(2026, 10, 22, 0, 10));
  });
  it('실패하면 다시 시도 시각을 잡는다', async () => {
    const { d, job } = await setup(2);
    d.embedder = { space: { model: 'x', dimensions: 256 }, embed: async () => { throw new Error('ai down'); } };
    expect(await runEmbedJob(d, job)).toBe('failed');
    expect((await d.jobs.get(job.id))).toMatchObject({ status: 'queued', error: 'Error: ai down' });
  });
  it('평균 벡터는 정규화된다', () => {
    const m = meanVector([new Float32Array([1, 0]), new Float32Array([0, 1])]);
    expect(cosine(m, new Float32Array([1, 1]))).toBeCloseTo(1);
    expect(Math.hypot(...m)).toBeCloseTo(1);
  });
});

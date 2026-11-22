import { asItemId, asJobId, asUserId, listMyJobs, retryJob, usageSummary } from '@dmi/core';
import { anItem, aUser, fixedClock } from '@dmi/core/testing';
import { memoryDailyCounters, memoryItems, memoryJobs, memoryVectorIndex } from '@dmi/adapters-local';

describe('처리 대기열·사용량 (FR-30)', () => {
  it('내 작업만 제목과 함께, 실패한 것은 다시 시도', async () => {
    const d = { jobs: memoryJobs(), items: memoryItems(), counters: memoryDailyCounters(), vectors: memoryVectorIndex(), clock: fixedClock() };
    const me = aUser({ id: asUserId('u1'), role: 'member' });
    await d.items.create(anItem({ id: asItemId('i1'), userId: me.id, title: '소켓' }));
    const base = { userId: me.id, itemId: asItemId('i1'), status: 'queued' as const, attempts: 0, runAfter: 0, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: 1 };
    await d.jobs.enqueue({ ...base, id: asJobId('i1:classify:0'), kind: 'classify' });
    await d.jobs.enqueue({ ...base, id: asJobId('x'), userId: asUserId('other'), kind: 'embed' });
    const [j] = await d.jobs.lease({ kinds: ['classify'], now: 0, leaseMs: 10, by: 't', limit: 1 });
    await d.jobs.fail(j!.id, j!.version, 'down', null);
    const list = await listMyJobs(d, me);
    expect(list).toEqual([expect.objectContaining({ kind: 'classify', status: 'failed', itemTitle: '소켓', error: 'down' })]);
    expect((await retryJob(d, me, asJobId('i1:classify:0'))).ok).toBe(true);
    expect((await d.jobs.get(asJobId('i1:classify:0')))?.status).toBe('queued');
    expect((await retryJob(d, me, asJobId('x'))).ok).toBe(false);
    const u = await usageSummary(d, me);
    expect(u).toMatchObject({ items: 1, storageCap: 20 * 1024 * 1024, aiCallsCap: 30, extraCostKrw: 0 });
  });
});

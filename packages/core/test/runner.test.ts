import { asChunkId, asItemId, asJobId, asUserId, completeRunnerTask, failRunnerTask, leaseRunnerTasks, runnerBlob, LIMITS, utcDay } from '@dmi/core';
import type { Job, RunnerDeps } from '@dmi/core';
import { aChunk, anItem, aUser, fixedClock, sequentialIds } from '@dmi/core/testing';
import { memorySettings, memoryBlobs, memoryCategories, memoryChunks, memoryDailyCounters, memoryItems, memoryJobs, memoryKeywordIndex, memoryPresence, memoryUsage, memoryUsers, memoryAnswers, memoryCareer, hashEmbedder } from '@dmi/adapters-local';

const O = asUserId('owner'), M = asUserId('member');
const job = (id: string, user: typeof O, kind: Job['kind']): Job => ({ id: asJobId(`${id}:${kind}:0`), userId: user, itemId: asItemId(id), kind, status: 'queued', attempts: 0, runAfter: 0, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: 0 });

async function setup() {
  const items = memoryItems();
  const d: RunnerDeps = { answers: memoryAnswers(), items, chunks: memoryChunks(), users: memoryUsers(), categories: memoryCategories(items), keywordIndex: memoryKeywordIndex(), blobs: memoryBlobs(), jobs: memoryJobs(), usage: memoryUsage(), counters: memoryDailyCounters(), presence: memoryPresence(), settings: memorySettings(), ids: sequentialIds('c'), clock: fixedClock(), career: memoryCareer(), embedder: hashEmbedder(64) };
  await d.users.create(aUser({ id: O, role: 'owner', email: 'o@x.com' }));
  await d.users.create(aUser({ id: M, role: 'member', email: 'm@x.com' }));
  await items.create(anItem({ id: asItemId('o1'), userId: O, fileName: '소켓.pdf', status: 'awaiting_ai' }));
  await d.chunks.insertMany([aChunk({ id: asChunkId('o1:0'), itemId: asItemId('o1'), userId: O, text: 'UDP 경계' })]);
  await items.create(anItem({ id: asItemId('o2'), userId: O, kind: 'hwp', fileName: '과제.hwp', blobKey: 'blob/owner/x', status: 'awaiting_extract', mime: 'application/x-hwp' }));
  await d.blobs.put('blob/owner/x', new Uint8Array([1, 2, 3]), { mime: 'application/x-hwp' });
  await items.create(anItem({ id: asItemId('m1'), userId: M }));
  for (const j of [job('o1', O, 'classify'), job('o2', O, 'extract'), job('m1', M, 'classify')]) await d.jobs.enqueue(j);
  return d;
}
const GOOD = JSON.stringify({ title: 'UDP 정리', summary_short: 's', summary_long: '', doc_type: '강의자료', category: '네트워크', tags: ['UDP'], doc_date: null, entities: [] });

describe('노트북 러너 (D-28)', () => {
  it('소유자 작업만 임대하고, 회원 작업은 가져가지 못한다', async () => {
    const d = await setup();
    const tasks = await leaseRunnerTasks(d, { runnerId: 'laptop', limit: 10 });
    expect(tasks.map((t) => t.kind).sort()).toEqual(['classify', 'extract']);
    expect(tasks.find((t) => t.kind === 'classify')).toMatchObject({ locale: 'ko' });
    expect((await d.jobs.get(asJobId('m1:classify:0')))?.status).toBe('queued');
    expect(await d.presence.isOnline(d.clock.now())).toBe(true);
  });
  it('분류 결과를 반영하고 "러너"로 표시, 사용량은 토큰만(뉴런 0)', async () => {
    const d = await setup();
    const t = (await leaseRunnerTasks(d, { runnerId: 'laptop', limit: 10 })).find((x) => x.kind === 'classify')!;
    const r = await completeRunnerTask(d, { jobId: t.jobId, version: t.version, runnerId: 'laptop', result: { kind: 'classify', text: GOOD, inputTokens: 900, outputTokens: 120, model: 'haiku' } });
    expect(r).toEqual({ ok: true, value: { applied: 'runner' } });
    expect(await d.items.get(O, asItemId('o1'))).toMatchObject({ title: 'UDP 정리', status: 'ready', aiProvider: 'runner' });
    expect(await d.usage.range(O, '2026-11-21', '2026-11-21')).toEqual([{ day: '2026-11-21', provider: 'runner', purpose: 'classify', calls: 1, inputTokens: 900, outputTokens: 120, neurons: 0 }]);
    // 같은 결과를 두 번 보내도 한 번만 반영
    expect((await completeRunnerTask(d, { jobId: t.jobId, version: t.version, runnerId: 'laptop', result: { kind: 'classify', text: GOOD } })).ok).toBe(false);
  });
  it('다른 러너는 남의 임대를 끝낼 수 없다', async () => {
    const d = await setup();
    const t = (await leaseRunnerTasks(d, { runnerId: 'laptop', limit: 10 }))[0]!;
    expect((await completeRunnerTask(d, { jobId: t.jobId, version: t.version, runnerId: 'evil', result: { kind: 'classify', text: GOOD } })).ok).toBe(false);
  });
  it('추출 대기 HWP: 원본을 받아 가고, 결과는 조각·임베딩·분류로 이어진다', async () => {
    const d = await setup();
    const t = (await leaseRunnerTasks(d, { runnerId: 'laptop', limit: 10 })).find((x) => x.kind === 'extract')!;
    expect((await runnerBlob(d, t.jobId, 'laptop'))?.data).toEqual(new Uint8Array([1, 2, 3]));
    expect(await runnerBlob(d, t.jobId, 'other')).toBeNull();
    const r = await completeRunnerTask(d, { jobId: t.jobId, version: t.version, runnerId: 'laptop', result: { kind: 'extract', title: '운영체제 과제', blocks: [{ text: '교착 상태 회피', locator: { section: '평가' } }] } });
    expect(r.ok).toBe(true);
    expect((await d.keywordIndex.search(O, ['교착'], 5))[0]?.itemId).toBe('o2');
    expect((await d.items.get(O, asItemId('o2')))).toMatchObject({ title: '운영체제 과제', status: 'processing' });
    expect((await d.jobs.list(O, 10)).filter((j) => j.itemId === 'o2').map((j) => `${j.kind}:${j.status}`).sort()).toEqual(['classify:queued', 'embed:queued', 'extract:done']);
  });
  it('실패를 3번 넘으면 추출은 실패, 분류는 규칙으로 정리', async () => {
    const d = await setup();
    const tasks = await leaseRunnerTasks(d, { runnerId: 'laptop', limit: 10 });
    const ex = tasks.find((x) => x.kind === 'extract')!;
    const cl = tasks.find((x) => x.kind === 'classify')!;
    const exJob = (await d.jobs.get(ex.jobId))!;
    // 마지막 시도라고 가정
    await d.jobs.fail(exJob.id, exJob.version, 'x', 0);
    for (let i = 0; i < LIMITS.jobAttempts; i++) {
      const [again] = (await leaseRunnerTasks(d, { runnerId: 'laptop', limit: 10 })).filter((x) => x.kind === 'extract');
      if (!again) break;
      const r = await failRunnerTask(d, { jobId: again.jobId, version: again.version, runnerId: 'laptop', error: 'hwp parse error' });
      if (r.ok && !r.value.retry) break;
      d.clock.now = ((n) => () => n + 3600_000 * (i + 1))(d.clock.now());
    }
    expect((await d.items.get(O, asItemId('o2')))?.status).toBe('failed');
    await failRunnerTask(d, { jobId: cl.jobId, version: cl.version, runnerId: 'laptop', error: 'claude 없음' });
    expect((await d.jobs.get(cl.jobId))?.status).toBe('queued');
  });
});

describe('러너와 처리 방식', () => {
  it('소유자가 Workers AI를 고르면 러너는 분류를 가져가지 않는다 (추출은 그대로)', async () => {
    const d = await setup();
    await d.settings.set(`ai_mode:${O}`, 'workers-ai');
    expect((await leaseRunnerTasks(d, { runnerId: 'laptop', limit: 10 })).map((t) => t.kind)).toEqual(['extract']);
  });
});

describe('러너와 취업 준비 작업', () => {
  const careerJob = (id: string, kind: Job['kind'], payload: Record<string, unknown> = {}): Job => ({ ...job(id, O, kind), id: asJobId(`${id}:${kind}:1`), payload });
  it('공고 해석 다듬기를 빌려 주고, 검증에 걸리는 출력이면 규칙 결과를 그대로 둔다', async () => {
    const d = await setup();
    await d.career.setDoc({ itemId: asItemId('o1'), userId: O, purpose: 'posting', status: 'done', by: 'rules', updatedAt: 0 });
    await d.jobs.enqueue(careerJob('o1', 'career_ai'));
    const t = (await leaseRunnerTasks(d, { runnerId: 'laptop', limit: 10 })).find((x) => x.kind === 'career');
    expect(t).toMatchObject({ kind: 'career', tier: 'fast' });
    const r = await completeRunnerTask(d, { jobId: t!.jobId, version: t!.version, runnerId: 'laptop', result: { kind: 'career', text: '모르겠어요' } });
    // 왜 규칙을 남겼는지 알려 준다 (실제 노트북에서 갭 다듬기가 반영 안 된 까닭을 로그로 못 봤음)
    expect(r).toEqual({ ok: true, value: { applied: 'rules', reason: 'bad_output' } });
    expect((await d.jobs.get(t!.jobId))?.status).toBe('done');
    // 실패한 출력이어도 쓴 토큰은 기록한다
    expect((await d.usage.daily(utcDay(d.clock.now()), O)).calls).toBe(1);
  });
  it('그사이 바뀐 갭 분석 작업은 빌려 주지 않고 끝낸다', async () => {
    const d = await setup();
    await d.jobs.enqueue(careerJob('o1', 'career_gap', { postingId: 'o1', fingerprint: 'old' }));
    expect((await leaseRunnerTasks(d, { runnerId: 'laptop', limit: 10 })).some((x) => x.kind === 'career')).toBe(false);
    expect((await d.jobs.get(asJobId('o1:career_gap:1')))?.status).toBe('done');
  });
  it('실패는 다시 시도하고, 다른 러너가 보고하면 거절', async () => {
    const d = await setup();
    await d.career.setDoc({ itemId: asItemId('o1'), userId: O, purpose: 'experience', status: 'done', by: 'rules', updatedAt: 0 });
    await d.jobs.enqueue(careerJob('o1', 'career_ai'));
    const t = (await leaseRunnerTasks(d, { runnerId: 'laptop', limit: 10 })).find((x) => x.kind === 'career')!;
    expect((await failRunnerTask(d, { jobId: t.jobId, version: t.version, runnerId: 'other', error: 'x' })).ok).toBe(false);
    expect(await failRunnerTask(d, { jobId: t.jobId, version: t.version, runnerId: 'laptop', error: 'timeout' })).toEqual({ ok: true, value: { retry: true } });
    expect((await d.jobs.get(t.jobId))?.status).toBe('queued');
  });
  it('Workers AI를 고르면 취업 다듬기도 가져가지 않는다', async () => {
    const d = await setup();
    await d.settings.set(`ai_mode:${O}`, 'workers-ai');
    await d.jobs.enqueue(careerJob('o1', 'career_ai'));
    expect((await leaseRunnerTasks(d, { runnerId: 'laptop', limit: 10 })).some((x) => x.kind === 'career')).toBe(false);
  });
});

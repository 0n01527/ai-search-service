import { asChunkId, asItemId, asJobId, asUserId, askQuestion, completeRunnerTask, createQuotaPolicy, getAnswerJob, leaseRunnerTasks, locatorLabel, LIMITS, utcDay } from '@dmi/core';
import type { AnswerDeps, RunnerDeps } from '@dmi/core';
import { aChunk, anItem, aUser, fakeHasher, fakeModel, fixedClock, hashEmbedder, sequentialIds } from '@dmi/core/testing';
import { memoryAnswers, memoryBlobs, memoryCategories, memoryChunks, memoryDailyCounters, memoryItems, memoryJobs, memoryKeywordIndex, memoryPresence, memorySettings, memoryUsage, memoryUsers, memoryVectorIndex, memoryCareer } from '@dmi/adapters-local';

const NOW = Date.UTC(2026, 10, 23, 3);
const owner = aUser({ id: asUserId('u_o'), role: 'owner', locale: 'ko' });
const member = aUser({ id: asUserId('u_m'), role: 'member', locale: 'ko', email: 'm@ex.com' });
const GOOD = JSON.stringify({ answer: 'UDP는 데이터 경계가 있다 [1]. TCP는 스트림이다 [2].', citations: [1, 2, 9] });

async function setup() {
  const items = memoryItems();
  const model = fakeModel(() => GOOD);
  const clock = fixedClock(NOW);
  const d: AnswerDeps & RunnerDeps & { clock: typeof clock } = {
    items, chunks: memoryChunks(), categories: memoryCategories(items), keywordIndex: memoryKeywordIndex(), vectors: memoryVectorIndex(), embedder: hashEmbedder(256),
    counters: memoryDailyCounters(), quota: createQuotaPolicy(), clock, minVectorScore: 0.05,
    users: memoryUsers(), jobs: memoryJobs(), usage: memoryUsage(), settings: memorySettings(), presence: memoryPresence(), memberModel: model, ids: sequentialIds('x'),
    answers: memoryAnswers(), hasher: fakeHasher(), blobs: memoryBlobs(), career: memoryCareer(),
  };
  for (const u of [owner, member]) {
    await d.users.create(u);
    const add = async (id: string, title: string, texts: string[]) => {
      await d.items.create(anItem({ id: asItemId(`${u.id}-${id}`), userId: u.id, title }));
      const cs = texts.map((t, k) => aChunk({ id: asChunkId(`${u.id}-${id}:${k}`), itemId: asItemId(`${u.id}-${id}`), userId: u.id, ord: k, text: t, locator: { page: k + 1 } }));
      await d.chunks.insertMany(cs);
      await d.keywordIndex.index(u.id, cs.map((c) => ({ id: c.id, itemId: c.itemId, text: c.text })));
    };
    await add('udp', 'UDP 강의', ['UDP 소켓은 데이터 경계가 있다.']);
    await add('tcp', 'TCP 강의', ['TCP 소켓은 스트림이라 경계가 없다.']);
  }
  return { d, model };
}

describe('요약 답변 (FR-20)', () => {
  it('회원: Workers AI로 바로 답하고, 근거 번호는 실제 근거만 남긴다', async () => {
    const { d, model } = await setup();
    const r = await askQuestion(d, member, { q: '소켓 경계 정리해줘' });
    if (!r.ok || r.value.status !== 'done') throw new Error(JSON.stringify(r));
    expect(r.value.citations).toEqual([1, 2]);
    expect(r.value.sources.map((s) => s.itemId).sort()).toEqual(['u_m-tcp', 'u_m-udp']);
    expect(r.value.sources[0]).toMatchObject({ n: 1, locator: { page: 1 } });
    expect(r.value).toMatchObject({ cached: false, provider: 'fake', model: 'fake-1' });
    expect(model.calls).toHaveLength(1);
    expect(model.calls[0]!.prompt).toContain('<source n="1"');
    expect(model.calls[0]!.prompt).not.toContain('u_o');
    expect((await d.counters.get(utcDay(NOW), member.id)).aiCalls).toBe(1);
  });
  it('같은 질문은 AI 호출 없이 캐시로 (띄어쓰기·물음표가 달라도)', async () => {
    const { d, model } = await setup();
    await askQuestion(d, member, { q: '소켓 경계 정리해줘' });
    const again = await askQuestion(d, member, { q: '  소켓   경계 정리해줘?? ' });
    expect(again).toMatchObject({ ok: true, value: { status: 'done', cached: true } });
    expect(model.calls).toHaveLength(1);
  });
  it('소유자: 러너가 켜져 있으면 작업을 맡기고, 러너 답을 검증해 캐시에 넣는다', async () => {
    const { d, model } = await setup();
    await d.presence.heartbeat('r1', NOW);
    const r = await askQuestion(d, owner, { q: '소켓 경계' });
    if (!r.ok || r.value.status !== 'pending') throw new Error(JSON.stringify(r));
    expect(model.calls).toHaveLength(0);
    expect(await getAnswerJob(d, owner, r.value.jobId)).toEqual({ ok: true, value: { status: 'pending' } });
    const [task] = await leaseRunnerTasks(d, { runnerId: 'r1', limit: 5 });
    expect(task).toMatchObject({ kind: 'answer', jobId: r.value.jobId });
    if (task?.kind !== 'answer') throw new Error();
    expect(task.prompt).toContain('question: 소켓 경계');
    expect(await completeRunnerTask(d, { jobId: task.jobId, version: task.version, runnerId: 'r1', result: { kind: 'answer', text: GOOD, inputTokens: 800, outputTokens: 60, model: 'claude-sonnet' } })).toEqual({ ok: true, value: { applied: 'runner' } });
    expect(await getAnswerJob(d, owner, r.value.jobId)).toMatchObject({ ok: true, value: { status: 'done', provider: 'runner', model: 'claude-sonnet', citations: [1, 2], inputTokens: 800 } });
    // 같은 질문은 이제 캐시 (러너가 꺼져도)
    d.clock.set(NOW + 10 * 60_000);
    expect(await askQuestion(d, owner, { q: '소켓 경계' })).toMatchObject({ ok: true, value: { status: 'done', cached: true, provider: 'runner' } });
  });
  it('소유자: 러너가 꺼져 있거나 "바로 답하기"를 고르면 Workers AI', async () => {
    const { d, model } = await setup();
    expect(await askQuestion(d, owner, { q: '소켓 경계' })).toMatchObject({ ok: true, value: { status: 'done', provider: 'fake' } });
    await d.presence.heartbeat('r1', NOW);
    expect(await askQuestion(d, owner, { q: 'TCP 스트림', prefer: 'workers-ai' })).toMatchObject({ ok: true, value: { status: 'done', provider: 'fake' } });
    expect(model.calls).toHaveLength(2);
  });
  it('러너가 형식이 틀린 답을 보내면 작업은 실패로 끝난다', async () => {
    const { d } = await setup();
    await d.presence.heartbeat('r1', NOW);
    const r = await askQuestion(d, owner, { q: '소켓' });
    if (!r.ok || r.value.status !== 'pending') throw new Error();
    const [task] = await leaseRunnerTasks(d, { runnerId: 'r1', limit: 5 });
    await completeRunnerTask(d, { jobId: task!.jobId, version: task!.version, runnerId: 'r1', result: { kind: 'answer', text: '그냥 글' } });
    expect(await getAnswerJob(d, owner, r.value.jobId)).toEqual({ ok: true, value: { status: 'failed' } });
  });
  it('근거가 없으면 AI를 부르지 않는다', async () => {
    const { d, model } = await setup();
    expect(await askQuestion(d, member, { q: '양자역학 파동함수' })).toEqual({ ok: true, value: { status: 'no_sources', sources: [] } });
    expect(model.calls).toHaveLength(0);
  });
  it('AI를 껐거나 회원 하루 한도를 넘으면 코드로 알린다, 두 번 다 틀린 형식이면 AI_FAILED', async () => {
    const { d, model } = await setup();
    await d.settings.set(`ai_mode:${member.id}`, 'off');
    expect(await askQuestion(d, member, { q: '소켓' })).toEqual({ ok: false, error: { code: 'AI_DISABLED' } });
    await d.settings.set(`ai_mode:${member.id}`, 'auto');
    await d.counters.add(utcDay(NOW), member.id, { aiCalls: LIMITS.memberAiCallsPerDay });
    expect(await askQuestion(d, member, { q: '소켓' })).toEqual({ ok: false, error: { code: 'MEMBER_DAILY_LIMIT', params: { limit: LIMITS.memberAiCallsPerDay } } });
    model.queue.push('틀림', '또 틀림');
    expect(await askQuestion(d, owner, { q: '소켓 경계' })).toEqual({ ok: false, error: { code: 'AI_FAILED' } });
    expect(model.calls).toHaveLength(2);
  });
  it('남의 답변 작업은 볼 수 없다', async () => {
    const { d } = await setup();
    await d.presence.heartbeat('r1', NOW);
    const r = await askQuestion(d, owner, { q: '소켓' });
    if (!r.ok || r.value.status !== 'pending') throw new Error();
    expect(await getAnswerJob(d, member, r.value.jobId)).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(await getAnswerJob(d, owner, asJobId('nope'))).toEqual({ ok: false, error: { code: 'not_found' } });
  });
  it('위치 표시는 언어와 상관없는 짧은 글', () => {
    expect(locatorLabel({ page: 3 })).toBe('p.3');
    expect(locatorLabel({ slide: 2, section: '요구사항' })).toBe('slide 2 §요구사항');
    expect(locatorLabel({ sheet: '지출', row: 27 })).toBe('지출!27');
  });
});

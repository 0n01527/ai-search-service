import { applyClassification, asChunkId, asItemId, asJobId, asUserId, createQuotaPolicy, runClassifyJob, categoryColor, LIMITS } from '@dmi/core';
import type { ClassifyDeps, Job, Role } from '@dmi/core';
import { aChunk, anItem, aUser, fakeModel, fixedClock, sequentialIds } from '@dmi/core/testing';
import { memoryCategories, memoryChunks, memoryDailyCounters, memoryItems, memoryJobs, memoryPresence, memorySettings, memoryUsage, memoryUsers } from '@dmi/adapters-local';

const U = asUserId('u1');
const GOOD = JSON.stringify({ title: 'UDP 소켓 정리', summary_short: 'UDP 경계 설명', summary_long: '길게', doc_type: '강의자료', category: '네트워크 프로그래밍/강의자료', tags: ['UDP', '#소켓', 'UDP'], doc_date: '2026-11-03', entities: ['임헌국'] });

async function setup(role: Role = 'member', opts: { runner?: boolean } = {}) {
  const items = memoryItems();
  const clock = fixedClock();
  const d: ClassifyDeps = { items, chunks: memoryChunks(), users: memoryUsers(), categories: memoryCategories(items), jobs: memoryJobs(), usage: memoryUsage(), counters: memoryDailyCounters(), settings: memorySettings(), presence: memoryPresence(), quota: createQuotaPolicy(), memberModel: fakeModel(() => GOOD), ids: sequentialIds('cat'), clock };
  const model = fakeModel(() => GOOD);
  d.memberModel = Object.assign(model, { provider: 'workers-ai' as const });
  if (opts.runner) await d.presence.heartbeat('r', clock.now());
  await d.users.create(aUser({ id: U, role, locale: 'ko' }));
  await items.create(anItem({ id: asItemId('i1'), userId: U, fileName: 'udp.pdf', title: 'udp.pdf', status: 'processing' }));
  await d.chunks.insertMany([aChunk({ id: asChunkId('i1:0'), itemId: asItemId('i1'), userId: U, text: 'UDP는 경계가 있다' })]);
  const job: Job = { id: asJobId('i1:classify:0'), userId: U, itemId: asItemId('i1'), kind: 'classify', status: 'queued', attempts: 0, runAfter: 0, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: 0 };
  await d.jobs.enqueue(job);
  const leased = (await d.jobs.claim(job.id, { now: 0, leaseMs: 1000, by: 't' }))!;
  return { d, model, job: leased };
}

describe('분류 파이프라인 (FR-10·11·12, 설계서 12장)', () => {
  it('회원: Workers AI 결과를 검증해 반영하고 카테고리를 2단계로 만든다', async () => {
    const { d, job } = await setup('member');
    expect(await runClassifyJob(d, job)).toBe('ai');
    const it = (await d.items.get(U, asItemId('i1')))!;
    expect(it).toMatchObject({ title: 'UDP 소켓 정리', status: 'ready', tags: ['UDP', '소켓'], docDate: '2026-11-03', aiProvider: 'workers-ai', entities: ['임헌국'] });
    const cats = await d.categories.list(U);
    const child = cats.find((c) => c.id === it.categoryId)!;
    expect(child.name).toBe('강의자료');
    expect(cats.find((c) => c.id === child.parentId)?.name).toBe('네트워크 프로그래밍');
    expect(await d.usage.daily('2026-11-21', U)).toMatchObject({ calls: 1 });
    expect((await d.counters.get('2026-11-21', U)).aiCalls).toBe(1);
  });
  it('같은 카테고리 이름이 있으면 새로 만들지 않는다', async () => {
    const { d, job } = await setup('member');
    await runClassifyJob(d, job);
    await d.items.create(anItem({ id: asItemId('i2'), userId: U }));
    const j2: Job = { ...job, id: asJobId('i2:classify:0'), itemId: asItemId('i2'), status: 'queued', version: 0 };
    await d.jobs.enqueue(j2);
    await runClassifyJob(d, (await d.jobs.claim(j2.id, { now: 0, leaseMs: 1, by: 't' }))!);
    expect(await d.categories.list(U)).toHaveLength(2);
  });
  it('틀린 JSON이면 한 번 다시 묻고, 그래도 틀리면 규칙으로', async () => {
    const { d, model, job } = await setup('member');
    model.queue.push('죄송합니다', '여전히 아님');
    expect(await runClassifyJob(d, job)).toBe('rules');
    expect(model.calls).toHaveLength(2);
    expect((await d.items.get(U, asItemId('i1')))?.aiProvider).toBe('rules');
  });
  it('두 번째에 맞으면 AI 결과를 쓴다', async () => {
    const { d, model, job } = await setup('member');
    model.queue.push('```\n{"title": 1}\n```');
    expect(await runClassifyJob(d, job)).toBe('ai');
  });
  it('소유자 + 러너 켜짐 → 러너가 가져가게 둔다', async () => {
    const { d, model, job } = await setup('owner', { runner: true });
    expect(await runClassifyJob(d, job)).toBe('runner');
    expect(model.calls).toHaveLength(0);
    expect((await d.jobs.get(job.id))?.status).toBe('deferred');
  });
  it('소유자 + 러너 꺼짐 → 대기 (AI 정리 대기 표시)', async () => {
    const { d, job } = await setup('owner');
    expect(await runClassifyJob(d, job)).toBe('waiting');
    expect((await d.items.get(U, asItemId('i1')))?.status).toBe('awaiting_ai');
  });
  it('일일 예산 소진 → AI 없이 저장하고 다음 날 다시 처리', async () => {
    const { d, model, job } = await setup('member');
    await d.counters.add('2026-11-21', '*', { neurons: LIMITS.llmNeuronCeiling });
    expect(await runClassifyJob(d, job)).toBe('rules');
    expect(model.calls).toHaveLength(0);
    const again = (await d.jobs.list(U, 10)).find((j) => j.kind === 'reclassify');
    expect(again?.runAfter).toBe(Date.UTC(2026, 10, 22, 0, 20));
  });
  it('AI 끄기 → 규칙, 다시 시도하지 않음', async () => {
    const { d, job } = await setup('member');
    await d.settings.set('ai_enabled', 'false');
    expect(await runClassifyJob(d, job)).toBe('rules');
    expect((await d.jobs.list(U, 10)).some((j) => j.kind === 'reclassify')).toBe(false);
  });
  it('사용자가 고친 제목·카테고리·태그는 재처리로 덮지 않는다 (FR-21)', async () => {
    const { d } = await setup('member');
    const item = anItem({ id: asItemId('i1'), userId: U, title: '내가 지은 제목', tags: ['내태그'], userEdited: { title: true, tags: true, category: true } });
    const out = await applyClassification(d, item, { title: 'AI 제목', summaryShort: 's', summaryLong: '', docType: 'x', category: '아무거나', tags: ['a'], docDate: null, entities: [] }, 'workers-ai');
    expect(out).toMatchObject({ title: '내가 지은 제목', tags: ['내태그'], categoryId: null });
  });
  it('모델이 계속 실패하면 3번 다시 시도한 뒤 규칙으로 정리', async () => {
    const { d, model, job } = await setup('member');
    model.queue.push(new Error('down'));
    expect(await runClassifyJob(d, { ...job, attempts: LIMITS.jobAttempts })).toBe('failed');
    expect((await d.items.get(U, asItemId('i1')))?.aiProvider).toBe('rules');
  });
  it('카테고리 색은 이름으로 정해진다', () => {
    expect(categoryColor('수업')).toBe(categoryColor('수업'));
    expect(categoryColor('수업')).toMatch(/^#[0-9A-F]{6}$/u);
  });
});

describe('회원 AI 한도 (FR-35, NFR-05·06)', () => {
  it('회원 하루 30건을 넘으면 AI 없이 규칙으로 저장하고 다음 날 다시 처리한다', async () => {
    const { d, model, job } = await setup('member');
    await d.counters.add('2026-11-21', U, { aiCalls: LIMITS.memberAiCallsPerDay });
    expect(await runClassifyJob(d, job)).toBe('rules');
    expect(model.calls).toHaveLength(0);
    expect((await d.jobs.list(U, 10)).some((j) => j.kind === 'reclassify')).toBe(true);
  });
  it('하루 동안 회원 분류를 많이 돌려도 뉴런 합계가 예산 안에 머문다', async () => {
    const { d, model } = await setup('member');
    // 실제 단가로 계산한 분류 1건(입력 2,000·출력 400토큰 ≈ 21뉴런)을 흉내
    model.complete = async (req) => { model.calls.push(req); return { text: GOOD, inputTokens: 2000, outputTokens: 400, neurons: 21.4, model: '@cf/qwen/qwen3-30b-a3b-fp8', provider: 'workers-ai' }; };
    // 회원 30명이 각자 하루 한도까지 쓰는 상황: 900건 요청
    for (let m = 0; m < 30; m++) {
      const uid = asUserId(`m${m}`);
      await d.users.create(aUser({ id: uid, role: 'member', email: `m${m}@x.com` }));
      for (let k = 0; k < 30; k++) {
        const iid = asItemId(`m${m}-${k}`);
        await d.items.create(anItem({ id: iid, userId: uid }));
        const j: Job = { id: asJobId(`${iid}:classify:0`), userId: uid, itemId: iid, kind: 'classify', status: 'queued', attempts: 0, runAfter: 0, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: 0 };
        await d.jobs.enqueue(j);
        await runClassifyJob(d, (await d.jobs.claim(j.id, { now: 0, leaseMs: 1, by: 't' }))!);
      }
    }
    const total = (await d.counters.get('2026-11-21', '*')).neurons;
    expect(total).toBeLessThanOrEqual(LIMITS.llmNeuronCeiling);
    expect(total).toBeGreaterThan(LIMITS.llmNeuronCeiling - 30);
    // 나머지는 규칙으로 저장되고 다음 날 다시 처리될 차례
    const rest = (d.items as ReturnType<typeof memoryItems>)._all().filter((i) => i.aiProvider === 'rules').length;
    expect(rest).toBeGreaterThan(500);
  });
});

describe('AI 처리 방식 (FR-30)', () => {
  it('"끄기"를 고르면 새 자료는 규칙으로만 정리된다', async () => {
    const { d, model, job } = await setup('member');
    const { setAiMode, getAiMode } = await import('@dmi/core');
    expect(await getAiMode(d, U)).toBe('auto');
    await setAiMode(d, U, 'off');
    expect(await runClassifyJob(d, job)).toBe('rules');
    expect(model.calls).toHaveLength(0);
  });
  it('소유자가 Workers AI를 고르면 러너 없이 바로 정리된다', async () => {
    const { d, job } = await setup('owner');
    const { setAiMode } = await import('@dmi/core');
    await setAiMode(d, U, 'workers-ai');
    expect(await runClassifyJob(d, job)).toBe('ai');
  });
});

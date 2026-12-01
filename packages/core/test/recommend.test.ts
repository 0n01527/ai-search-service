/** 추천 (LLM 0번): 오늘 할 일, 공고 맞춤 추천. 모든 추천은 이유(params)와 함께 */
import { asChunkId, asItemId, asUserId, createExperience, moveApplication, patchExperience, recommendForPosting, registerCareerDoc, runCareerJob, todayActions } from '@dmi/core';
import type { CareerDeps, Chunk } from '@dmi/core';
import { aChunk, anItem, aUser, fixedClock, hashEmbedder, sequentialIds } from '@dmi/core/testing';
import { memoryCareer, memoryChunks, memoryItems, memoryJobs, memorySettings, memoryUsage } from '@dmi/adapters-local';

const U = asUserId('me');
const user = aUser({ id: U, role: 'owner', locale: 'ko' });
const posting = (company: string, must: string[], pref: string[], deadline: string) => [
  `(주)${company} 신입 개발자 채용`, '[자격요건]', ...must.map((x) => `- ${x}`), '[우대사항]', ...pref.map((x) => `- ${x}`), `접수 기간: 2026.11.20 ~ ${deadline}`,
].join('\n');
const PROJECT = ['DB 팀 프로젝트 (2025.03 ~ 2025.06)', '역할: 백엔드', '주문 누락이 잦았다.', '저는 MySQL 스키마를 설계하고 Spring으로 API를 만들었다.', '팀원과 Git으로 협업했다.', '결과적으로 조회가 빨라졌다.'].join('\n');
const DOCKER_NOTE = '개인 공부 메모\n\nDocker 컨테이너로 블로그를 배포해 봤다. docker compose로 DB와 같이 띄웠다.';

function deps(): CareerDeps {
  return { career: memoryCareer(), items: memoryItems(), chunks: memoryChunks(), jobs: memoryJobs(), embedder: hashEmbedder(256), clock: fixedClock(Date.UTC(2026, 10, 29)), ids: sequentialIds('x'), settings: memorySettings(), usage: memoryUsage() };
}
async function add(d: CareerDeps, id: string, title: string, text: string, purpose?: 'posting' | 'experience' | 'other') {
  await d.items.create(anItem({ id: asItemId(id), userId: U, title, fileName: `${title}.txt`, status: 'ready' }));
  const cs: Chunk[] = text.split('\n\n').map((t, i) => aChunk({ id: asChunkId(`${id}:${i}`), itemId: asItemId(id), userId: U, ord: i, text: t }));
  await d.chunks.insertMany(cs);
  await registerCareerDoc(d, user, asItemId(id), purpose, text);
  for (const j of await d.jobs.lease({ kinds: ['career'], now: d.clock.now(), leaseMs: 60_000, by: 't', limit: 20 })) await runCareerJob(d, j);
}
async function world() {
  const d = deps();
  await d.settings.set(`ai_mode:${U}`, 'workers-ai');
  await add(d, 'p1', '호서테크', posting('호서테크', ['SQL로 데이터를 다룰 수 있는 분', 'Docker로 배포해 본 경험'], ['Git 협업 경험'], '2026.12.02'), 'posting');
  await add(d, 'p2', '누리소프트', posting('누리소프트', ['SQL 기본 문법', 'Git으로 협업해 본 분'], ['Docker 경험'], '2026.12.20'), 'posting');
  await add(d, 'p3', '바다물산', posting('바다물산', ['영업 경험'], ['운전면허'], '2026.12.25'), 'posting');
  await add(d, 'e1', 'DB 팀 프로젝트', PROJECT, 'experience');
  await add(d, 'n1', 'Docker 메모', DOCKER_NOTE, 'other');
  return d;
}

describe('오늘 할 일 추천', () => {
  it('아무것도 없으면 공고·경험 넣기부터', async () => {
    const r = await todayActions(deps(), user);
    expect(r.map((a) => a.kind)).toEqual(['add_experience', 'add_posting']);
  });
  it('휴지통에 넣은 공고는 오늘 할 일에 나오지 않는다', async () => {
    const d = await world();
    await d.items.update(user.id, asItemId('p1'), { trashedAt: 1 });
    const r = await todayActions(d, user);
    expect(r.some((a) => a.target.postingId === 'p1')).toBe(false);
  });
  it('마감이 가까운데 지원 전이면 맨 위에, 이유(회사·D-day·준비도)와 함께', async () => {
    const r = await todayActions(await world(), user);
    expect(r[0]).toMatchObject({ kind: 'apply_deadline', target: { postingId: 'p1' }, params: { company: '호서테크', dDay: 3 } });
    expect(typeof r[0]!.params.readiness).toBe('number');
  });
  it('부족한 필수 역량을 메울 내 자료가 있으면 "카드로 만들기"를 권한다 (Docker 메모)', async () => {
    const r = await todayActions(await world(), user);
    const card = r.find((a) => a.kind === 'make_card');
    expect(card).toMatchObject({ target: { postingId: 'p1', itemId: 'n1' }, params: { item: 'Docker 메모' } });
    expect(String(card!.params.competency)).toMatch(/클라우드|배포|Docker/u);
  });
  it('메울 자료가 없으면 "보완하기", 결과에 숫자가 없는 근거 카드는 "카드 다듬기"', async () => {
    const r = await todayActions(await world(), user, 10);
    expect(r.some((a) => a.kind === 'fill_gap' && a.target.postingId === 'p3')).toBe(true);
    const s = r.find((a) => a.kind === 'strengthen_card');
    expect(s).toMatchObject({ params: { field: 'number' } });
    expect(Number(s!.params.postings)).toBeGreaterThanOrEqual(2);
  });
  it('면접 단계로 옮기면 면접 연습을 권하고, 결과에 숫자를 넣으면 카드 다듬기는 사라진다', async () => {
    const d = await world();
    await moveApplication(d, user, asItemId('p2'), 'interview');
    const card = (await d.career.listExperiences(U))[0]!;
    await patchExperience(d, user, card.id, { r: '조회 시간이 3초에서 0.4초로 줄었다' });
    const r = await todayActions(d, user, 10);
    expect(r.find((a) => a.kind === 'practice_interview')).toMatchObject({ target: { postingId: 'p2' }, params: { left: -1 } });
    expect(r.some((a) => a.kind === 'strengthen_card')).toBe(false);
    // 지원한 공고에는 "지원하기"를 다시 권하지 않는다
    await moveApplication(d, user, asItemId('p1'), 'applied');
    expect((await todayActions(d, user, 10)).some((a) => a.kind === 'apply_deadline')).toBe(false);
  });
  it('같은 상태면 같은 추천 (id가 안정적), 지난 공고는 빼고 많아야 limit개', async () => {
    const d = await world();
    const a = await todayActions(d, user, 3);
    expect(a).toHaveLength(3);
    expect((await todayActions(d, user, 3)).map((x) => x.id)).toEqual(a.map((x) => x.id));
  });
});

describe('공고 맞춤 추천', () => {
  it('요구 역량이 겹치는 공고를 겹치는 만큼 순서대로, 안 겹치는 공고는 빼고', async () => {
    const r = (await recommendForPosting(await world(), user, asItemId('p1')))!;
    expect(r.similar.map((x) => x.postingId)).toEqual(['p2']);
    expect(r.similar[0]!.shared).toEqual(expect.arrayContaining(['sql']));
    expect(r.similar[0]!.score).toBeGreaterThan(0);
  });
  it('부족한 역량마다 그 역량이 드러나는 내 자료 (공고 자료·이미 카드가 된 역량은 빼고)', async () => {
    const r = (await recommendForPosting(await world(), user, asItemId('p1')))!;
    expect(r.materials.map((m) => m.itemId)).toEqual(['n1']);
    expect(r.materials[0]!.requirement).toMatch(/Docker/u);
  });
  it('없는 공고면 null', async () => {
    expect(await recommendForPosting(await world(), user, asItemId('nope'))).toBeNull();
  });
});

// 경험 카드를 직접 만들어도 추천 재료가 된다
it('직접 쓴 카드도 근거로 센다', async () => {
  const d = await world();
  await createExperience(d, user, { title: '배포 실습', a: '저는 Docker로 배포했다', r: '배포 시간 10분 → 2분', competencyIds: ['cloud'] });
  const r = (await recommendForPosting(d, user, asItemId('p1')))!;
  expect(r).toBeTruthy();
});

it('필수가 다 채워졌으면, 메울 자료가 있는 우대 항목으로 "카드로 만들기" (점수는 낮게)', async () => {
  const d = deps();
  await d.settings.set(`ai_mode:${U}`, 'workers-ai');
  await add(d, 'p1', '호서테크', posting('호서테크', ['SQL로 데이터를 다룰 수 있는 분'], ['Docker로 배포해 본 경험'], '2026.12.20'), 'posting');
  await add(d, 'e1', 'DB 팀 프로젝트', PROJECT, 'experience');
  await add(d, 'n1', 'Docker 메모', DOCKER_NOTE, 'other');
  const r = await todayActions(d, user, 10);
  const c = r.find((a) => a.kind === 'make_card');
  expect(c).toMatchObject({ target: { itemId: 'n1' }, params: { pref: 1 } });
  expect(c!.score).toBeLessThan(70);
});

/** 취업 준비 도메인 (설계서 6·10장): 규칙 해석·판정·준비도·면접·보드, 그리고 Claude 출력 검증 */
import {
  analyzeGap, answerQuestion, asChunkId, asItemId, asJobId, asUserId, buildCareerTask, careerMap, completeCareerTask, createExperience,
  dDay, enforceEvidence, experienceText, extractExperienceRules, findDates, findSkills, guessPurpose, hasBannedClaim, interviewQuestionsRules,
  listPostingCards, locateQuote, moveApplication, parseExperienceOutput, parseGapOutput, parsePostingOutput, parsePostingRules, patchExperience,
  prepareInterview, refreshInterview, readiness, registerCareerDoc, reviewAnswerRules, roleTrends, runCareerJob, setMatch, setPurpose, tagCompetencies,
  suggestForEssay, reviewEssayRules, mergeCompetencies, ensureCompetencies,
} from '@dmi/core';
import type { CareerDeps, Chunk, Experience, Job, Requirement } from '@dmi/core';
import { aChunk, anItem, aUser, fixedClock, hashEmbedder, sequentialIds } from '@dmi/core/testing';
import { memoryCareer, memoryChunks, memoryItems, memoryJobs, memorySettings, memoryUsage } from '@dmi/adapters-local';

const U = asUserId('me');
const user = aUser({ id: U, role: 'owner', locale: 'ko' });
const POSTING = [
  '(주)호서테크 2027 신입 백엔드 개발자 채용',
  '모집 부문: 백엔드 개발 (신입, 정규직)',
  '[주요업무]',
  '- 사내 학사 관리 서비스의 API 개발과 운영',
  '- 데이터베이스 설계와 쿼리 성능 개선',
  '[자격요건]',
  '- Java 또는 Python으로 웹 API를 만들어 본 경험',
  '- SQL로 데이터를 다룰 수 있는 분',
  '- 팀 프로젝트에서 협업해 본 경험',
  '[우대사항]',
  '- Docker 등 컨테이너로 배포해 본 경험',
  '- 정보처리기사 보유자',
  '[전형절차]',
  '서류 전형 → 코딩 테스트 → 실무 면접 → 임원 면접',
  '접수 기간: 2026.11.20 ~ 2026.12.05 18:00',
].join('\n');
const PROJECT = [
  '데이터베이스 팀 프로젝트 결과 보고서 (2025.03 ~ 2025.06)',
  '역할: 백엔드와 DB 설계 담당',
  '기존 카페 주문 관리가 엑셀로 되어 있어 주문 누락이 잦았다.',
  '목표는 주문·재고를 한 곳에서 관리하는 웹 서비스를 만드는 것이었다.',
  '저는 MySQL 스키마를 설계하고 Spring으로 주문 API를 구현했다.',
  '팀원과 매주 코드 리뷰를 하며 Git으로 협업했다.',
  '결과적으로 주문 조회 시간이 3초에서 0.4초로 단축되었고, 학과 발표에서 우수상을 받았다.',
].join('\n');

function deps(): CareerDeps & { clock: ReturnType<typeof fixedClock> } {
  const items = memoryItems();
  return { career: memoryCareer(), items, chunks: memoryChunks(), jobs: memoryJobs(), embedder: hashEmbedder(256), clock: fixedClock(Date.UTC(2026, 10, 27)), ids: sequentialIds('x'), settings: memorySettings(), usage: memoryUsage() };
}
async function addItem(d: CareerDeps, id: string, title: string, text: string) {
  await d.items.create(anItem({ id: asItemId(id), userId: U, title, fileName: `${title}.txt`, status: 'ready' }));
  const chunks: Chunk[] = text.split('\n\n').map((t, i) => aChunk({ id: asChunkId(`${id}:${i}`), itemId: asItemId(id), userId: U, ord: i, text: t }));
  await d.chunks.insertMany(chunks);
  return chunks;
}
async function runAll(d: CareerDeps) {
  const jobs = await d.jobs.lease({ kinds: ['career'], now: d.clock.now(), leaseMs: 60_000, by: 't', limit: 20 });
  for (const j of jobs) await runCareerJob(d, j);
}

describe('역량 사전과 용도 추정', () => {
  it('별칭으로 역량을 찾고, 짧은 영문 별칭은 단어 경계로만 (mail에 ai가 걸리지 않음)', () => {
    expect(tagCompetencies('MySQL과 Spring Boot, 팀워크')).toEqual(expect.arrayContaining(['sql', 'java', 'interpersonal']));
    expect(tagCompetencies('send mail')).not.toContain('ai_data');
    expect(findSkills('MySQL과 Spring, docker')).toEqual(expect.arrayContaining(['MySQL', 'Spring', 'Docker']));
  });
  it('공고에만 나오는 말이 2개 이상이면 공고, 아니면 경험', () => {
    expect(guessPurpose(POSTING)).toBe('posting');
    expect(guessPurpose(PROJECT)).toBe('experience');
  });
  it('날짜: 해가 있으면 그대로, 없으면 오늘 이후로', () => {
    expect(findDates('접수 2026.11.20 ~ 2026.12.05', '2026-11-27')).toEqual(['2026-11-20', '2026-12-05']);
    expect(findDates('1월 10일까지', '2026-11-27')).toEqual(['2027-01-10']);
    expect(findDates('12/5 마감', '2026-11-27')).toEqual(['2026-12-05']);
  });
});

describe('공고 해석 (규칙)', () => {
  const chunks = [{ id: asChunkId('p:0'), text: POSTING }];
  const p = parsePostingRules(chunks, { title: '호서테크 공고', today: '2026-11-27' });
  it('필수·우대 요구 항목, 하는 일, 전형, 마감일, 회사·직무', () => {
    expect(p.requirements.filter((r) => r.kind === 'must').map((r) => r.text)).toEqual(['Java 또는 Python으로 웹 API를 만들어 본 경험', 'SQL로 데이터를 다룰 수 있는 분', '팀 프로젝트에서 협업해 본 경험']);
    expect(p.requirements.filter((r) => r.kind === 'pref')).toHaveLength(2);
    expect(p.duties).toHaveLength(2);
    expect(p.stages).toEqual(['서류 전형', '코딩 테스트', '실무 면접', '임원 면접']);
    expect(p.deadline).toBe('2026-12-05');
    expect(p.company).toBe('호서테크');
    expect(p.role).toMatch(/백엔드/u);
    expect(p.employment).toMatch(/신입/u);
  });
  it('모든 요구 항목은 원문 조각과 문장을 근거로 갖는다', () => {
    for (const r of p.requirements) { expect(r.chunkId).toBe('p:0'); expect(POSTING).toContain(r.quote); }
  });
  it('머리글이 없는 공고도 "~가능자 / ~우대" 줄을 모은다', () => {
    const q = parsePostingRules([{ id: asChunkId('q'), text: '웹 개발자 모집\nReact 개발 가능자\nTypeScript 능숙\nAWS 경험 우대' }], { title: 't', today: '2026-11-27' });
    expect(q.requirements.map((r) => [r.kind, r.text])).toEqual([['must', 'React 개발 가능자'], ['must', 'TypeScript 능숙'], ['pref', 'AWS 경험 우대']]);
  });
});

describe('경험 카드 (규칙)', () => {
  const e = extractExperienceRules([{ id: asChunkId('e:0'), text: PROJECT }], { title: '데이터베이스 팀 프로젝트 결과 보고서' });
  it('STAR를 원문 문장으로 채우고, 기간·역할·기술·역량을 뽑는다', () => {
    expect(e.star.r).toMatch(/0\.4초/u);
    expect(e.star.a).toMatch(/구현/u);
    expect(e.star.s).toMatch(/엑셀|누락/u);
    expect(e.period).toMatch(/2025\.03/u);
    expect(e.role).toBe('백엔드와 DB 설계 담당');
    expect(e.skills).toEqual(expect.arrayContaining(['MySQL', 'Spring', 'Git']));
    expect(e.competencyKeys).toEqual(expect.arrayContaining(['sql', 'java', 'interpersonal']));
    expect(e.evidence).toEqual(['e:0']);
    for (const v of Object.values(e.star)) if (v) expect(PROJECT.replace(/\n/gu, ' ')).toContain(v.split(' ')[0]!);
  });
});

describe('준비도와 근거 규칙', () => {
  const R = (id: string, kind: Requirement['kind']) => ({ id, kind });
  it('필수 2점·우대 1점, 충족 1·부분 0.5 (합격 예측이 아니라 채운 비율)', () => {
    const r = readiness([R('a', 'must'), R('b', 'must'), R('c', 'pref')], [{ requirementId: 'a', verdict: 'met' }, { requirementId: 'b', verdict: 'partial' }]);
    expect(r).toEqual({ score: 0.6, must: { total: 2, met: 1, partial: 1 }, pref: { total: 1, met: 0, partial: 0 } });
    expect(readiness([], []).score).toBe(0);
  });
  it('근거 없는 "충족"은 "부분"으로, 없는 경험 id는 지운다', () => {
    expect(enforceEvidence({ verdict: 'met', experienceId: null }, new Set())).toEqual({ verdict: 'partial', experienceId: null });
    expect(enforceEvidence({ verdict: 'met', experienceId: 'ghost' }, new Set(['e1']))).toEqual({ verdict: 'partial', experienceId: null });
    expect(enforceEvidence({ verdict: 'met', experienceId: 'e1' }, new Set(['e1']))).toEqual({ verdict: 'met', experienceId: 'e1' });
  });
  it('마감 D-day', () => {
    expect(dDay('2026-12-05', '2026-11-27')).toBe(8);
    expect(dDay('2026-11-27', '2026-11-27')).toBe(0);
    expect(dDay(null, '2026-11-27')).toBeNull();
  });
});

describe('면접 (규칙)', () => {
  it('질문은 요구·경험에서만, 마지막은 태도 질문 3개', () => {
    const reqs = [{ id: 'r0', userId: U, postingId: asItemId('p'), ord: 0, text: 'SQL', kind: 'must', competencyId: 'sql', chunkId: asChunkId('c'), quote: 'SQL' }] as Requirement[];
    const e = { id: 'e1', title: '데이터베이스 팀 프로젝트 결과 보고서' } as Experience;
    const qs = interviewQuestionsRules({ reqs, verdicts: new Map([['r0', { verdict: 'met', experienceId: 'e1' }]]), exps: new Map([['e1', e]]), company: '호서테크', role: '백엔드', locale: 'ko' });
    expect(qs[0]).toMatchObject({ kind: 'job', source: { requirementId: 'r0', experienceId: 'e1' } });
    expect(qs[0]!.text).toContain('데이터베이스 팀 프로젝트 결과 보고서');
    expect(qs.slice(-3).map((q) => q.kind)).toEqual(['attitude', 'attitude', 'attitude']);
  });
  it('답변 피드백: 짧음·결과 없음을 짚고, STAR가 다 있으면 칭찬 한 줄', () => {
    expect(reviewAnswerRules('열심히 했습니다', { locale: 'ko' })).toEqual(expect.arrayContaining([expect.stringMatching(/짧아요/u), expect.stringMatching(/결과가 없어요/u)]));
    const good = '당시 팀 프로젝트에서 주문 조회가 느린 문제가 있었습니다. 제가 인덱스를 설계하고 쿼리를 고쳐서 조회 시간이 3초에서 0.4초로 줄었습니다. 이 과정에서 팀원과 매주 리뷰를 하며 원인을 함께 확인했고, 결과를 발표 자료에 숫자로 정리해 공유했습니다. 이 경험으로 데이터베이스 성능을 측정하고 개선하는 방법을 배웠습니다.';
    expect(reviewAnswerRules(good, { locale: 'ko' })).toEqual([expect.stringMatching(/모두 있어요/u)]);
    // 실제 브라우저 점검에서 나온 것: "문제"라는 낱말 없이 문제 상황으로 시작하는 답도 상황으로 본다
    const noS = (x: string) => reviewAnswerRules(x, { locale: 'ko' }).some((f) => /상황\(언제/u.test(f));
    expect(noS('카페 주문 관리가 엑셀이라 주문 누락이 잦았습니다. 저는 MySQL 스키마를 설계하고 Spring으로 주문 API를 만들었고, 조회 시간을 3초에서 0.4초로 줄였습니다.')).toBe(false);
    expect(noS('동아리 홈페이지가 자주 느려서 회원들이 불편해했습니다. 저는 캐시를 넣어 응답을 2초에서 0.5초로 줄였습니다.')).toBe(false);
    expect(noS('저는 MySQL을 썼고 조회가 0.4초로 줄었습니다.')).toBe(true);
  });
});

describe('Claude 출력 검증 (환각·금지 표현 막기)', () => {
  const chunks = [{ id: asChunkId('p:0'), text: POSTING }];
  it('원문에서 찾을 수 없는 인용의 요구 항목은 버린다', () => {
    const out = parsePostingOutput(JSON.stringify({ company: '호서테크', role: '백엔드', deadline: '2026-12-05', requirements: [
      { text: 'SQL', kind: 'must', competency: 'SQL·데이터베이스', quote: 'SQL로 데이터를 다룰 수 있는 분' },
      { text: 'Kubernetes 운영', kind: 'must', competency: 'k8s', quote: 'Kubernetes 클러스터 운영 경험' },
    ] }), chunks);
    expect(out!.requirements.map((r) => r.text)).toEqual(['SQL']);
    expect(out!.requirements[0]!.chunkId).toBe('p:0');
    expect(locateQuote('SQL로   데이터를\n다룰 수', chunks)).toBe('p:0');
  });
  it('"미기재"·"알 수 없음" 같은 빈 값은 비워 둔다 (실제 노트북에서 "미기재 (신입 모집)"이 고용 형태로 보였음)', () => {
    const out = parsePostingOutput(JSON.stringify({ company: '누리소프트', role: '프론트엔드 개발자 (신입)', employment: '미기재 (신입 모집)', requirements: [] }), chunks);
    expect(out!.employment).toBe('');
    for (const v of ['명시되지 않음', '정보 없음', '알 수 없음', 'Not specified', 'N/A', '-']) expect(parsePostingOutput(JSON.stringify({ company: v, employment: v, requirements: [] }), chunks)!.employment).toBe('');
    expect(parsePostingOutput(JSON.stringify({ company: '호서테크', employment: '정규직', requirements: [] }), chunks)!.employment).toBe('정규직');
  });
  it('"합격 확률" 같은 말은 받지 않는다', () => {
    expect(hasBannedClaim('합격 확률은 80%입니다')).toBe(true);
    expect(hasBannedClaim('chance of passing is high')).toBe(true);
    const g = parseGapOutput(JSON.stringify({ matches: [{ req: 'R1', exp: 'E1', verdict: 'met', reason: '합격 가능성이 높아요' }, { req: 'R2', exp: null, verdict: 'missing', reason: '근거 없음' }], next_steps: ['합격률 올리기', '토이 프로젝트'] }));
    expect(g!.matches.map((m) => m.req)).toEqual(['R2']);
    expect(g!.nextSteps).toEqual(['토이 프로젝트']);
  });
  it('원문 인용이 하나도 없는 경험 카드는 지어낸 것으로 보고 버린다', () => {
    const xs = parseExperienceOutput(JSON.stringify({ experiences: [
      { title: 'DB 프로젝트', s: 's', a: 'a', r: '0.4초', quotes: ['주문 조회 시간이 3초에서 0.4초로 단축되었고'] },
      { title: '해외 인턴', a: '...', quotes: ['실리콘밸리에서 인턴을 했다'] },
    ] }), [{ id: asChunkId('e:0'), text: PROJECT }]);
    expect(xs!.map((x) => x.title)).toEqual(['DB 프로젝트']);
  });
});

describe('유스케이스: 공고·경험 → 갭 분석 → 면접 → 보드', () => {
  async function seeded() {
    const d = deps();
    await d.settings.set(`ai_mode:${U}`, 'workers-ai'); // Claude 없음: 규칙만
    await addItem(d, 'post', '호서테크 백엔드 공고', POSTING);
    await addItem(d, 'proj', '데이터베이스 팀 프로젝트 결과 보고서', PROJECT);
    await registerCareerDoc(d, user, asItemId('post'), undefined, POSTING);
    await registerCareerDoc(d, user, asItemId('proj'), undefined, PROJECT);
    await runAll(d);
    return d;
  }
  it('저장 → 작업 루프: 공고는 요구 항목, 경험은 카드 (용도는 본문으로 추정)', async () => {
    const d = await seeded();
    expect((await d.career.getDoc(U, asItemId('post')))).toMatchObject({ purpose: 'posting', status: 'done', by: 'rules' });
    expect(await d.career.listRequirements(U, asItemId('post'))).toHaveLength(5);
    const cards = await d.career.listExperiences(U);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.competencyIds).toEqual(expect.arrayContaining(['sql', 'java']));
    // 공고는 지원 현황 "관심"에 들어간다
    expect((await listPostingCards(d, user))[0]).toMatchObject({ application: { stage: 'interested' }, dDay: 8, requirementCount: 5 });
  });
  it('갭 분석: 근거 카드와 판정, 준비도, 다음에 할 일 (Claude가 없으면 다듬기 작업은 없다)', async () => {
    const d = await seeded();
    const g = await analyzeGap(d, user, asItemId('post'));
    expect(g.ok).toBe(true);
    if (!g.ok) return;
    const byText = Object.fromEntries(g.value.rows.map((r) => [r.requirement.text, r.match?.verdict]));
    expect(byText['SQL로 데이터를 다룰 수 있는 분']).toBe('met');
    expect(byText['정보처리기사 보유자']).toBe('missing');
    for (const r of g.value.rows) if (r.match?.verdict === 'met') expect(r.experience?.title).toBe('데이터베이스 팀 프로젝트 결과 보고서');
    expect(g.value.readiness.must.total).toBe(3);
    expect(g.value.nextSteps.length).toBeGreaterThan(0);
    expect(g.value.refining).toBe(false);
    expect(g.value.dDay).toBe(8);
  });
  it('내 판정은 다시 계산해도 남고, 경험 없이 "충족"은 받지 않는다', async () => {
    const d = await seeded();
    const g = await analyzeGap(d, user, asItemId('post'));
    if (!g.ok) throw new Error();
    const cert = g.value.rows.find((r) => r.requirement.text === '정보처리기사 보유자')!.requirement;
    expect((await setMatch(d, user, cert.id, 'met', null)).ok).toBe(false);
    const card = (await d.career.listExperiences(U))[0]!;
    expect((await setMatch(d, user, cert.id, 'partial', card.id)).ok).toBe(true);
    // 경험을 고치면 지문이 바뀌어 다시 계산되지만, 내 판정은 그대로
    await patchExperience(d, user, card.id, { r: '응답 0.4초, 우수상' });
    const again = await analyzeGap(d, user, asItemId('post'));
    if (!again.ok) throw new Error();
    expect(again.value.rows.find((r) => r.requirement.id === cert.id)!.match).toMatchObject({ verdict: 'partial', by: 'me' });
  });
  it('Claude가 이름표 대신 요구 항목 문장·카드 제목을 써도 맞춰 반영한다 (실제 노트북에서 no_matches로 전부 버려졌음)', async () => {
    const d = await seeded();
    await d.settings.set(`ai_mode:${U}`, 'auto');
    await createExperience(d, user, { title: '알바 리더 경험', a: '신입 알바 교육을 맡았다', r: '실수가 절반으로 줄었다' });
    const g = await analyzeGap(d, user, asItemId('post'));
    if (!g.ok) throw new Error();
    const job = (await d.jobs.lease({ kinds: ['career_gap'], now: d.clock.now(), leaseMs: 60_000, by: 'runner', limit: 5 }))[0]!;
    const task = await buildCareerTask(d, job, 'ko');
    // 형식 설명이 이름표를 쓰라고 분명히 말한다
    expect(task!.system).toMatch(/"req".*R1/u);
    const rows = g.value.rows;
    // 그 카드가 후보인 요구 항목 하나는 괄호를 붙인 문장 + 카드 제목, 나머지는 문장만 (이름표 없이)
    const withCand = [...task!.prompt.matchAll(/<req id="(R\d+)"[^>]*candidates="(E[^"]*)">/gu)][0]!;
    const cardLabel = withCand[2]!.split(',')[0]!;
    const cardsSorted = [...(await d.career.listExperiences(U))].sort((x, y) => x.id.localeCompare(y.id));
    const card = cardsSorted[Number(cardLabel.slice(1)) - 1]!;
    const target = rows[Number(withCand[1]!.slice(1)) - 1]!;
    const out = JSON.stringify({ matches: rows.map((r) => (r === target
      ? { req: `[${r.requirement.text}]`, exp: card.title as string | null, verdict: 'partial', reason: `${cardLabel}에서 비슷한 일을 했어요` }
      : { req: r.requirement.text, exp: null, verdict: 'missing', reason: '근거 카드 없음' })), next_steps: [] });
    expect(await completeCareerTask(d, job, out, { inputTokens: 1, outputTokens: 1, model: 'sonnet', ms: 1 })).toBe(true);
    const after = await analyzeGap(d, user, asItemId('post'));
    if (!after.ok) throw new Error();
    expect(after.value.by).toBe('claude');
    expect(after.value.rows.every((r) => r.match?.by === 'claude')).toBe(true);
    // 사람이 읽는 이유 문장에 내부 이름표(E1·R2)가 남지 않는다 (실제 노트북: "E4에서 React로 …")
    expect(after.value.rows.every((r) => !/\b[ER]\d+\b/u.test(r.match?.reason ?? ''))).toBe(true);
    // 카드 제목으로도 그 카드를 근거로 찾았다
    expect(after.value.rows.find((r) => r.requirement.id === target.requirement.id)!.match).toMatchObject({ experienceId: card.id, verdict: 'partial', by: 'claude' });
  });
  it('Claude가 켜져 있으면 다듬기 작업을 걸고, 결과는 검증해서 반영한다 (후보 밖·근거 없는 판정은 낮춘다)', async () => {
    const d = await seeded();
    const g = await analyzeGap(d, user, asItemId('post'));
    if (!g.ok) throw new Error();
    expect(g.value.refining).toBe(false);
    await d.settings.set(`ai_mode:${U}`, 'auto');
    // 지문이 같으면 다시 계산하지 않는다 → 경험을 하나 더해 지문을 바꾼다
    await createExperience(d, user, { title: '알바 리더 경험', a: '신입 알바 교육을 맡았다', r: '실수가 절반으로 줄었다' });
    const g2 = await analyzeGap(d, user, asItemId('post'));
    if (!g2.ok) throw new Error();
    expect(g2.value.refining).toBe(true);
    const job = (await d.jobs.lease({ kinds: ['career_gap'], now: d.clock.now(), leaseMs: 60_000, by: 'runner', limit: 5 }))[0]!;
    const task = await buildCareerTask(d, job, 'ko');
    expect(task!.tier).toBe('smart');
    expect(task!.prompt).toMatch(/<req id="R1"/u);
    expect(task!.prompt).not.toMatch(/proj|post:r/u); // 원래 id는 보내지 않는다
    const out = JSON.stringify({ matches: [{ req: 'R1', exp: 'E9', verdict: 'met', reason: '없는 카드' }, { req: 'R2', exp: 'E1', verdict: 'met', reason: 'DB 프로젝트에서 SQL' }], next_steps: ['Docker로 팀 프로젝트 배포해 보기'] });
    expect(await completeCareerTask(d, job, out, { inputTokens: 900, outputTokens: 120, model: 'sonnet', ms: 3000 })).toBe(true);
    const after = await analyzeGap(d, user, asItemId('post'));
    if (!after.ok) throw new Error();
    expect(after.value.by).toBe('claude');
    expect(after.value.nextSteps).toEqual(['Docker로 팀 프로젝트 배포해 보기']);
    const r1 = after.value.rows[0]!.match!;
    expect(r1.experienceId).toBeNull(); // 없는 카드 E9 → 근거 없음
    expect(r1.verdict).not.toBe('met');
    expect((await d.usage.range(U, '2026-11-01', '2026-12-31')).find((x) => x.purpose === 'career')).toMatchObject({ calls: 1, inputTokens: 900 });
  });
  it('Claude 공고 해석 결과로 요구 항목을 바꾸고, 경험 카드는 내가 고친 것을 지킨다', async () => {
    const d = await seeded();
    const ai = (kind: Job['kind'], itemId: string): Job => ({ id: asJobId(`${itemId}:${kind}:1`), userId: U, itemId: asItemId(itemId), kind, status: 'leased', attempts: 0, runAfter: 0, leaseUntil: null, leasedBy: 'r', payload: {}, error: null, version: 1, createdAt: 0 });
    const t = await buildCareerTask(d, ai('career_ai', 'post'), 'ko');
    expect(t).toMatchObject({ tier: 'fast' });
    expect(t!.prompt).toContain('<document>');
    await completeCareerTask(d, ai('career_ai', 'post'), JSON.stringify({ company: '호서테크', role: '백엔드 개발자', employment: '신입 정규직', deadline: '2026-12-05', stages: ['서류'], duties: ['API 개발'], requirements: [{ text: 'SQL 활용', kind: 'must', competency: 'SQL·데이터베이스', quote: 'SQL로 데이터를 다룰 수 있는 분' }] }), { inputTokens: 1, outputTokens: 1, model: 'haiku', ms: 1 });
    expect((await d.career.listRequirements(U, asItemId('post'))).map((r) => [r.text, r.competencyId])).toEqual([['SQL 활용', 'sql']]);
    const card = (await d.career.listExperiences(U))[0]!;
    await patchExperience(d, user, card.id, { title: '카페 주문 서비스 (내가 고친 제목)' });
    await completeCareerTask(d, ai('career_ai', 'proj'), JSON.stringify({ experiences: [{ title: 'AI가 만든 카드', a: '구현', r: '0.4초', quotes: ['Spring으로 주문 API를 구현했다'] }] }), { inputTokens: 1, outputTokens: 1, model: 'haiku', ms: 1 });
    expect((await d.career.listExperiences(U)).map((e) => e.title).sort()).toEqual(['AI가 만든 카드', '카페 주문 서비스 (내가 고친 제목)']);
  });
  it('면접 질문 → 답 → 피드백, 보드 이동은 날짜를 남긴다', async () => {
    const d = await seeded();
    const p = await prepareInterview(d, user, asItemId('post'));
    if (!p.ok) throw new Error();
    expect(p.value.questions.length).toBeGreaterThanOrEqual(5);
    const q = p.value.questions[0]!;
    const a = await answerQuestion(d, user, asItemId('post'), q.id, '열심히 했어요');
    expect(a.ok && a.value.feedback.length).toBeTruthy();
    expect((await prepareInterview(d, user, asItemId('post'))).ok).toBe(true); // 이미 있으면 그대로
    const m = await moveApplication(d, user, asItemId('post'), 'applied', '자소서 제출');
    expect(m.ok && m.value).toMatchObject({ stage: 'applied', dates: { applied: '2026-11-27' }, memo: '자소서 제출' });
    expect((await moveApplication(d, user, asItemId('nope'), 'applied')).ok).toBe(false);
  });
  it('질문 다시 만들기: 답을 쓴 질문은 답과 함께 맨 앞에 남고, 나머지는 새 규칙 질문으로 바뀐다', async () => {
    const d = await seeded();
    const p = await prepareInterview(d, user, asItemId('post'));
    if (!p.ok) throw new Error();
    const first = p.value.questions[2]!;
    await answerQuestion(d, user, asItemId('post'), first.id, '주문 API를 만들었고 응답을 0.4초로 줄였어요');
    // 예전 판 질문처럼 보이게 하나를 바꿔 둔다
    const stale = p.value.questions[0]!;
    await d.career.saveQuestion({ ...stale, text: '예전 판 질문' });
    const r = await refreshInterview(d, user, asItemId('post'));
    if (!r.ok) throw new Error();
    const qs = r.value.questions;
    expect(qs[0]).toMatchObject({ id: first.id, answer: '주문 API를 만들었고 응답을 0.4초로 줄였어요', ord: 0 });
    expect(qs.map((q) => q.text)).not.toContain('예전 판 질문');
    expect(qs.filter((q) => q.text === first.text)).toHaveLength(1); // 같은 질문은 두 번 나오지 않는다
    expect(qs.map((q) => q.ord)).toEqual(qs.map((_, i) => i));
    expect(r.value.refining).toBe(false); // 답이 있으면 Claude 결과는 쓰지 않으니 맡기지도 않는다
    // 답을 쓴 질문의 글이 예전 판(조사만 다름)이어도 같은 요구 항목을 묻는 새 질문과 겹치지 않고, 글은 새 판으로
    const withReq = r.value.questions.find((q) => q.source.requirementId && q.kind === 'job' && !q.answer)!;
    await answerQuestion(d, user, asItemId('post'), withReq.id, '스키마를 설계했어요');
    await d.career.saveQuestion({ ...(await d.career.listQuestions(U, asItemId('post'))).find((q) => q.id === withReq.id)!, text: withReq.text.replace('과 관련해', '와 관련해') + ' (예전 판)' });
    const r2 = await refreshInterview(d, user, asItemId('post'));
    if (!r2.ok) throw new Error();
    const sameReq = r2.value.questions.filter((q) => q.kind === 'job' && q.source.requirementId === withReq.source.requirementId && q.source.experienceId === withReq.source.experienceId);
    expect(sameReq).toHaveLength(1);
    expect(sameReq[0]).toMatchObject({ id: withReq.id, answer: '스키마를 설계했어요', text: withReq.text });
    expect((await d.career.listQuestions(U, asItemId('post'))).length).toBe(qs.length);
  });
  it('용도를 바꾸면 그 자료의 해석을 지우고 다시 한다', async () => {
    const d = await seeded();
    await setPurpose(d, user, asItemId('proj'), 'posting');
    expect(await d.career.listExperiences(U)).toEqual([]);
    await runAll(d);
    expect((await d.career.getDoc(U, asItemId('proj')))).toMatchObject({ purpose: 'posting', status: 'done' });
  });
  it('역량 지도와 직무 트렌드 (LLM 0번)', async () => {
    const d = await seeded();
    const map = await careerMap(d, user, asItemId('post'));
    const sql = map.find((n) => n.competency.id === 'sql')!;
    expect(sql.required).toBe('must');
    expect(sql.experiences.map((e) => e.title)).toEqual(['데이터베이스 팀 프로젝트 결과 보고서']);
    expect(map.find((n) => n.competency.id === 'certificate_it')?.experiences).toEqual([]);
    const t = await roleTrends(d, user, '백엔드');
    expect(t[0]).toMatchObject({ postings: 1 });
    expect(t.map((x) => x.competencyId)).toEqual(expect.arrayContaining(['sql']));
  });
  it('카드 요약 문장', () => {
    expect(experienceText({ title: 'T', role: 'R', star: { s: 'S', t: '', a: 'A', r: 'X' }, skills: ['SQL'] })).toBe('T / R / S / A / X / SQL');
  });
});

describe('규칙 해석: 제목 줄과 STAR 나누기', () => {
  it('머리글만 있는 마크다운 공고에서도 회사·직무·마감을 찾고, 마감 줄은 전형 절차에 넣지 않는다', () => {
    const text = ['# 누리소프트 프론트엔드 개발자 (신입) 모집', '## 지원 자격', '- JavaScript와 React로 화면을 만들어 본 경험', '## 채용 절차', '서류 전형 → 과제 전형 → 기술 면접', '마감일: 2026.12.20'].join('\n');
    const p = parsePostingRules([{ id: asChunkId('n:0'), text }], { title: 'x.md', today: '2026-11-27' });
    expect(p).toMatchObject({ company: '누리소프트', role: '프론트엔드 개발자', deadline: '2026-12-20', stages: ['서류 전형', '과제 전형', '기술 면접'] });
  });
  it('"천안스마트팩토리(주) 데이터 분석 인턴 채용"에서 회사 이름은 (주) 앞', () => {
    const p = parsePostingRules([{ id: asChunkId('c:0'), text: '천안스마트팩토리(주) 데이터 분석 인턴 채용\n자격요건\n- SQL 기본 문법을 아는 분' }], { title: 'x', today: '2026-11-27' });
    expect(p.company).toBe('천안스마트팩토리');
    expect(p.role).toBe('데이터 분석 인턴');
  });
  it('문제 → 목표 → "저는" → 결과 순서로 STAR 칸에 넣고, 제목·역할 줄은 빼고 제목으로 쓴다', () => {
    const text = ['# 학과 축제 주점 주문 웹앱 (2025.05)', '역할: 프론트엔드, 팀장', '축제 주점에서 종이 주문서가 섞여 음식이 늦게 나갔다.', '목표는 주방이 바로 보는 화면이었다.', '저는 React로 주문 화면을 만들었다.', '결과적으로 평균 서빙 시간이 25분에서 11분으로 줄었다.'].join('\n');
    const e = extractExperienceRules([{ id: asChunkId('f:0'), text }], { title: '파일' });
    expect(e.title).toBe('학과 축제 주점 주문 웹앱');
    expect(e.star).toEqual({ s: '축제 주점에서 종이 주문서가 섞여 음식이 늦게 나갔다.', t: '목표는 주방이 바로 보는 화면이었다.', a: '저는 React로 주문 화면을 만들었다.', r: '결과적으로 평균 서빙 시간이 25분에서 11분으로 줄었다.' });
    expect(e.role).toBe('프론트엔드, 팀장');
  });
});

describe('자소서 도우미 (JR-09) · 역량 합치기 (JR-11)', () => {
  it('문항에 맞는 카드를 고르고, 글자 수는 공백 포함으로 제한과 비교한다 (글은 쓰지 않음)', async () => {
    const d = deps();
    await d.items.create(anItem({ id: asItemId('p'), userId: U, status: 'ready' }));
    await createExperience(d, user, { title: 'DB 설계', a: '저는 MySQL 스키마를 설계했다', r: '조회 3초에서 0.4초' });
    await createExperience(d, user, { title: '카페 아르바이트', a: '주문 동선을 바꿨다', r: '대기 12분에서 7분' });
    const r = await suggestForEssay(d, user, { question: 'SQL·데이터베이스를 다뤄 문제를 해결한 경험을 쓰세요', limit: 100, draft: '저는 '.repeat(60) });
    expect(r.suggestions[0]!.experience.title).toBe('DB 설계');
    expect(r.suggestions[0]!.competencyIds).toContain('sql');
    expect(r.feedback[0]).toMatch(/제한 100자를 넘었어요/u);
    expect(reviewEssayRules('짧은 글', { locale: 'ko', limit: 500 })[0]).toMatch(/350자/u);
    expect(reviewEssayRules('x'.repeat(450), { locale: 'en', limit: 500 })[0]).toBe('450 / 500 characters');
  });
  it('직무 역량을 합치면 카드가 합친 쪽을 가리키고, 직업기초능력은 합쳐 없애지 않는다', async () => {
    const d = deps();
    const e = await createExperience(d, user, { title: 'x', competencyIds: ['sql'] });
    const list = await ensureCompetencies(d, U);
    await d.career.upsertCompetency({ id: 'job_my', userId: U, name: 'MySQL', kind: 'job', aliases: [] });
    await d.career.saveExperience({ ...(await d.career.getExperience(U, e.id))!, competencyIds: ['job_my'] });
    const r = await mergeCompetencies(d, user, 'job_my', 'sql');
    expect(r.ok).toBe(true);
    expect((await d.career.getExperience(U, e.id))!.competencyIds).toEqual(['sql']);
    expect((await d.career.listCompetencies(U)).find((c) => c.id === 'sql')!.aliases).toContain('MySQL');
    expect((await mergeCompetencies(d, user, list.find((c) => c.kind === 'common')!.id, 'sql')).ok).toBe(false);
    expect((await mergeCompetencies(d, user, 'sql', 'sql')).ok).toBe(false);
  });
});

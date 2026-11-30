/** 취업 준비 API (설계서 8장): 자료를 넣으면 공고·경험 카드가 생기고, 갭 분석·면접·지원 현황까지 */
import { SELF, applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { createOwner } from '@dmi/core';
import { buildDeps } from '../src/container';
import { runCloudJobs } from '../src/jobs';

const e = env as unknown as { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };
const BASE = 'https://dmi.test';
let cookie = '';
async function call(path: string, method = 'GET', body?: unknown) {
  const res = await SELF.fetch(`${BASE}${path}`, { method, headers: { 'content-type': 'application/json', 'x-dmi-csrf': '1', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sid = (res.headers.get('set-cookie') ?? '').match(/__Host-sid=([^;]*)/u)?.[1];
  const text = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 테스트에서 응답을 자유롭게 들여다본다
  return { status: res.status, json: (text ? JSON.parse(text) : null) as any, sid };
}
const deps = () => buildDeps(e as unknown as Record<string, unknown>);
const sha = (c: string) => c.repeat(64);

const POSTING = [
  '(주)호서테크 2027 신입 백엔드 개발자 채용',
  '모집 부문: 백엔드 개발 (신입, 정규직)',
  '[주요업무]',
  '- 사내 학사 관리 서비스의 API 개발과 운영',
  '[자격요건]',
  '- Java 또는 Python으로 웹 API를 만들어 본 경험',
  '- SQL로 데이터를 다룰 수 있는 분',
  '- 팀 프로젝트에서 협업해 본 경험',
  '[우대사항]',
  '- Docker 등 컨테이너로 배포해 본 경험',
  '[전형절차]',
  '서류 전형 → 코딩 테스트 → 실무 면접 → 임원 면접',
  '접수 기간: 2026.11.20 ~ 2099.12.05 18:00',
].join('\n');
const PROJECT = [
  '데이터베이스 팀 프로젝트 결과 보고서 (2025.03 ~ 2025.06)',
  '역할: 백엔드와 DB 설계 담당',
  '기존 카페 주문 관리가 엑셀로 되어 있어 주문 누락이 잦았다.',
  '저는 MySQL 스키마를 설계하고 Spring으로 주문 API를 구현했다.',
  '팀원과 매주 코드 리뷰를 하며 Git으로 협업했다.',
  '결과적으로 주문 조회 시간이 3초에서 0.4초로 단축되었다.',
].join('\n');
const mk = (s: string, fileName: string, text: string, purpose?: string) =>
  call('/api/items', 'POST', { meta: { fileName, mime: 'text/plain', size: text.length, sha256: sha(s), kind: 'text', textLength: text.length }, chunks: [{ text, locator: {} }], storeOriginal: false, purpose });

let postingId = '';
let projectId = '';
beforeAll(async () => {
  await applyD1Migrations(e.DB, e.TEST_MIGRATIONS);
  await createOwner(deps(), { email: 'o@ex.com', password: 'password1', displayName: 'O', locale: 'ko' });
  cookie = `__Host-sid=${(await call('/api/auth/login', 'POST', { email: 'o@ex.com', password: 'password1' })).sid}`;
  postingId = (await mk('a', '호서테크 공고.txt', POSTING)).json.item.id;
  projectId = (await mk('b', 'DB 프로젝트.txt', PROJECT, 'experience')).json.item.id;
  for (let k = 0; k < 4; k++) await runCloudJobs(deps());
});

describe('자료 → 공고·경험 카드', () => {
  it('용도를 주지 않으면 본문으로 공고라고 추정하고, 요구 항목을 원문 근거와 함께 뽑는다', async () => {
    const doc = await call(`/api/career/docs/${postingId}`);
    expect(doc.json.doc).toMatchObject({ purpose: 'posting', status: 'done', by: 'rules' });
    const r = await call(`/api/career/postings/${postingId}`);
    expect(r.status).toBe(200);
    expect(r.json.posting.title).toBe('호서테크 공고.txt');
    expect(r.json.posting.deadline).toBe('2099-12-05');
    expect(r.json.requirements.filter((x: { kind: string }) => x.kind === 'must')).toHaveLength(3);
    for (const q of r.json.requirements) expect(POSTING).toContain(q.quote);
    expect(r.json.application.stage).toBe('interested');
    expect(JSON.stringify(r.json)).not.toContain('userId');
  });
  it('경험 자료는 STAR 카드가 되고, 직접 쓴 카드도 만들 수 있다', async () => {
    const list = await call('/api/career/experiences');
    expect(list.json.experiences).toHaveLength(1);
    expect(list.json.experiences[0]).toMatchObject({ itemId: projectId, itemTitle: 'DB 프로젝트.txt' });
    expect(list.json.experiences[0].competencyIds).toEqual(expect.arrayContaining(['sql']));
    const made = await call('/api/career/experiences', 'POST', { title: '카페 아르바이트', s: '주말 손님이 몰렸다', a: '주문 순서를 바꿨다', r: '대기 시간이 줄었다' });
    expect(made.status).toBe(201);
    expect(made.json.experience.itemId).toBeNull();
    expect((await call('/api/career/experiences', 'POST', { title: '' })).json.error.code).toBe('VALIDATION');
  });
  it('카드를 고치면 고친 칸이 남는다 (AI가 덮지 않게)', async () => {
    const id = (await call('/api/career/experiences')).json.experiences.find((x: { itemId: string | null }) => x.itemId).id;
    const r = await call(`/api/career/experiences/${encodeURIComponent(id)}`, 'PATCH', { r: '조회 시간 87% 단축' });
    expect(r.json.experience.star.r).toBe('조회 시간 87% 단축');
    expect(r.json.experience.edited).toContain('r');
  });
});

describe('갭 분석 · 면접 · 지원 현황', () => {
  it('요구 항목마다 판정과 근거 경험, 준비도(예측 아님)를 준다', async () => {
    const r = await call(`/api/career/postings/${postingId}/gap`);
    expect(r.status).toBe(200);
    expect(r.json.rows.length).toBeGreaterThanOrEqual(4);
    expect(r.json.readiness.score).toBeGreaterThan(0);
    expect(r.json.readiness.score).toBeLessThanOrEqual(1);
    const sql = r.json.rows.find((x: { requirement: { text: string } }) => x.requirement.text.includes('SQL'));
    expect(sql.match.verdict).not.toBe('missing');
    expect(sql.experience).not.toBeNull();
    expect(JSON.stringify(r.json)).not.toMatch(/합격\s*(확률|가능성)/u);
  });
  it('내 판정은 by=me로 남고, 경험 없이 충족은 받지 않는다', async () => {
    const g = await call(`/api/career/postings/${postingId}/gap`);
    const row = g.json.rows.find((x: { requirement: { kind: string } }) => x.requirement.kind === 'pref');
    const rid = encodeURIComponent(row.requirement.id);
    expect((await call(`/api/career/matches/${rid}`, 'PUT', { verdict: 'met' })).json.error.code).toBe('VALIDATION');
    const ok = await call(`/api/career/matches/${rid}`, 'PUT', { verdict: 'missing' });
    expect(ok.json.match).toMatchObject({ verdict: 'missing', by: 'me' });
    const again = await call(`/api/career/postings/${postingId}/gap`);
    expect(again.json.rows.find((x: { requirement: { id: string } }) => x.requirement.id === row.requirement.id).match.by).toBe('me');
  });
  it('면접 질문을 만들고, 답을 쓰면 피드백을 준다', async () => {
    const r = await call(`/api/career/postings/${postingId}/interview`, 'POST');
    expect(r.json.questions.length).toBeGreaterThanOrEqual(3);
    const q = r.json.questions[0];
    const a = await call(`/api/career/questions/${encodeURIComponent(q.id)}/answer`, 'PUT', { answer: '열심히 했습니다.' });
    expect(a.json.question.answer).toBe('열심히 했습니다.');
    expect(a.json.question.feedback.length).toBeGreaterThan(0);
  });
  it('지원 현황: 단계를 옮기면 날짜가 남고, 목록은 마감 순', async () => {
    const r = await call(`/api/career/applications/${postingId}`, 'PUT', { stage: 'applied', memo: '자소서 제출' });
    expect(r.json.application).toMatchObject({ stage: 'applied', memo: '자소서 제출' });
    expect(r.json.application.dates.applied).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    expect((await call(`/api/career/applications/${postingId}`, 'PUT', { stage: 'nope' })).json.error.code).toBe('VALIDATION');
    const list = await call('/api/career/postings');
    expect(list.json.postings).toHaveLength(1);
    expect(list.json.postings[0].dDay).toBeGreaterThan(0);
  });
  it('역량 지도와 직무 트렌드', async () => {
    const m = await call(`/api/career/map?posting=${postingId}`);
    expect(m.json.nodes.some((n: { required: string | null; experiences: unknown[] }) => n.required === 'must' && n.experiences.length)).toBe(true);
    const t = await call('/api/career/trends?role=백엔드');
    expect(t.json.trends.length).toBeGreaterThan(0);
    expect((await call('/api/career/competencies')).json.competencies.length).toBeGreaterThanOrEqual(10);
  });
});

describe('용도 바꾸기 · 휴지통 · 남의 것', () => {
  it('휴지통에 넣으면 공고가 목록에서 빠지고, 되살리면 돌아온다', async () => {
    await call(`/api/items/${postingId}/trash`, 'POST');
    expect((await call('/api/career/postings')).json.postings).toHaveLength(0);
    expect((await call(`/api/career/postings/${postingId}/gap`)).status).toBe(404);
    await call(`/api/items/${postingId}/restore`, 'POST');
    expect((await call('/api/career/postings')).json.postings).toHaveLength(1);
  });
  it('용도를 기타로 바꾸면 그 자료의 카드가 사라진다', async () => {
    const r = await call(`/api/career/docs/${projectId}/purpose`, 'PUT', { purpose: 'other' });
    expect(r.json.doc.purpose).toBe('other');
    await runCloudJobs(deps());
    // 그 자료에서 나온 카드는 지워지고, 직접 쓴 카드는 남는다
    expect((await call('/api/career/experiences')).json.experiences.every((x: { itemId: string | null; edited: string[] }) => !x.itemId || x.edited.length)).toBe(true);
    expect((await call('/api/career/docs/x/purpose', 'PUT', { purpose: 'posting' })).status).toBe(404);
  });
  it('로그인 없이는 401', async () => {
    const saved = cookie;
    cookie = '';
    expect((await call('/api/career/postings')).status).toBe(401);
    cookie = saved;
  });
});

describe('자소서 도우미 · 역량 합치기 API', () => {
  it('문항으로 카드를 고르고 초안을 점검한다', async () => {
    const r = await call('/api/career/essay', 'POST', { question: '협업 경험', limit: 200, draft: '저는 팀원과 함께 했습니다.' });
    expect(r.status).toBe(200);
    expect(Array.isArray(r.json.suggestions)).toBe(true);
    expect(r.json.feedback[0]).toMatch(/200자/u);
    expect((await call('/api/career/essay', 'POST', { question: '' })).json.error.code).toBe('VALIDATION');
  });
  it('직업기초능력은 합쳐 없애지 않는다', async () => {
    expect((await call('/api/career/competencies/communication/merge', 'POST', { into: 'sql' })).json.error.code).toBe('VALIDATION');
    expect((await call('/api/career/competencies/nope/merge', 'POST', { into: 'sql' })).status).toBe(404);
  });
});

describe('추천 API', () => {
  it('오늘 할 일과 공고 맞춤 추천 (이유 값과 함께)', async () => {
    const t = await call('/api/career/today');
    expect(t.status).toBe(200);
    expect(Array.isArray(t.json.actions)).toBe(true);
    for (const a of t.json.actions) { expect(typeof a.kind).toBe('string'); expect(a.params).toBeTypeOf('object'); }
    const r = await call(`/api/career/postings/${postingId}/recommend`);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ similar: expect.any(Array), materials: expect.any(Array) });
    expect((await call('/api/career/postings/nope/recommend')).status).toBe(404);
  });
});

describe('대화 연습 API', () => {
  it('꼬리질문: 빈 기록이면 첫 질문, 답을 보내면 다음 꼬리질문과 디테일 점검', async () => {
    const s = await call('/api/career/drill', 'POST', { chain: [] });
    expect(s.json.next).toBe(s.json.start);
    const n = await call('/api/career/drill', 'POST', { chain: [{ q: s.json.start, a: '우리 팀이 만들었습니다.' }] });
    expect(n.json.next).toMatch(/본인이 직접/u);
    expect(n.json.profile.checks.self).toBe(false);
    expect((await call('/api/career/drill', 'POST', { experienceId: 'nope', chain: [] })).status).toBe(404);
    expect((await call('/api/career/drill', 'POST', { chain: Array.from({ length: 7 }, () => ({ q: 'q', a: 'a' })) })).json.error.code).toBe('VALIDATION');
  });
  it('20분 모의 대화 순서', async () => {
    const r = await call(`/api/career/practice?posting=${postingId}`);
    expect(r.json.segments.map((s: { minutes: number }) => s.minutes)).toEqual([4, 8, 5, 3]);
    expect((await call('/api/career/practice?posting=nope')).status).toBe(404);
  });
  it('대화 연습 메모: 남기고, 다시 불러오고, 지운다 (빈 메모는 거절)', async () => {
    expect((await call('/api/career/practice/notes', 'POST', { text: '   ', mode: 'drill' })).json.error.code).toBe('VALIDATION');
    const made = await call('/api/career/practice/notes', 'POST', { text: '숫자로 다시 말하기', mode: 'drill', context: '2단계' });
    expect(made.status).toBe(201);
    expect((await call('/api/career/practice/notes')).json.notes).toEqual([expect.objectContaining({ text: '숫자로 다시 말하기', mode: 'drill', context: '2단계' })]);
    expect((await call(`/api/career/practice/notes/${made.json.id}`, 'DELETE')).status).toBe(204);
    expect((await call(`/api/career/practice/notes/${made.json.id}`, 'DELETE')).status).toBe(404);
    expect((await call('/api/career/practice/notes')).json.notes).toEqual([]);
  });
});

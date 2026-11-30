/** 대화형 면접 준비: 디테일 점검, 꼬리질문, 20분 모의 대화 (LLM 0번) */
import { asItemId, asUserId, cardDepth, createExperience, detailProfile, drillNext, drillStart, drillTurn, MAX_DRILL, practiceFor, practicePlan } from '@dmi/core';
import type { CareerDeps, Experience } from '@dmi/core';
import { aUser, fixedClock, hashEmbedder, sequentialIds } from '@dmi/core/testing';
import { memoryCareer, memoryChunks, memoryItems, memoryJobs, memorySettings, memoryUsage } from '@dmi/adapters-local';

const U = asUserId('me');
const user = aUser({ id: U, role: 'owner', locale: 'ko' });
const deps = (): CareerDeps => ({ career: memoryCareer(), items: memoryItems(), chunks: memoryChunks(), jobs: memoryJobs(), embedder: hashEmbedder(64), clock: fixedClock(), ids: sequentialIds('x'), settings: memorySettings(), usage: memoryUsage() });

describe('디테일 점검', () => {
  it('본인 역할·숫자·도구·이유·막힌 점·대안·배운 점 일곱 가지를 본다', () => {
    const rich = '저는 MySQL 인덱스를 설계했다. 처음엔 쿼리가 느렸고 실패했다. 캐시 대신 인덱스를 고른 이유는 데이터가 자주 바뀌기 때문이다. 조회가 3초에서 0.4초로 줄었다. 다음에는 처음부터 실행 계획을 보겠다고 배웠다.';
    const p = detailProfile(rich);
    expect(p.score).toBe(7);
    expect(p.tools).toContain('MySQL');
    expect(p.numbers).toEqual(expect.arrayContaining(['3초', '0.4초']));
    expect(detailProfile('열심히 했습니다.').score).toBe(0);
  });
  it('카드의 빠진 디테일 = 꼬리질문이 들어올 곳', () => {
    const c = cardDepth({ title: 'x', role: '', star: { s: '주문 누락이 잦았다', t: '', a: '저는 스키마를 설계했다', r: '빨라졌다' } });
    expect(c.missing).toEqual(expect.arrayContaining(['number', 'why', 'alternative', 'lesson']));
    expect(c.missing).not.toContain('self');
  });
});

describe('꼬리질문', () => {
  it('첫 질문은 카드 제목으로, 없으면 일반 질문으로', () => {
    expect(drillStart('ko', { title: 'DB 팀 프로젝트' })).toMatch(/“DB 팀 프로젝트”에서 가장 어려웠던 문제/u);
    expect(drillStart('en')).toMatch(/hardest problem/u);
  });
  it('빠진 디테일부터 판다: 팀 이야기만 하면 "본인이 직접 한 일"을 묻는다', () => {
    const s = drillNext([{ q: 'q0', a: '우리 팀이 주문 시스템을 만들었습니다.' }], 'ko');
    expect(s.next).toMatch(/본인이 직접 한 일/u);
    expect(s.level).toBe(1);
    expect(s.missing).toContain('self');
  });
  it('이미 말한 숫자·도구는 그 단어를 집어 한 단계 더 판다, 같은 질문은 두 번 묻지 않는다', () => {
    const chain = [{ q: 'q0', a: '저는 MySQL로 스키마를 설계해서 조회를 3초에서 0.4초로 줄였습니다. 인덱스가 없어서 느렸기 때문입니다. 캐시 대신 인덱스를 골랐고, 처음엔 실패했습니다. 다음에는 실행 계획부터 보겠다고 배웠습니다.' }];
    const s = drillNext(chain, 'ko');
    expect(s.missing).toEqual([]);
    expect(s.next).toMatch(/“3초”는 어떻게 재었나요/u);
    const s2 = drillNext([...chain, { q: s.next!, a: '세 번 재서 평균을 냈습니다.' }], 'ko');
    expect(s2.next).toMatch(/MySQL을 쓴 이유/u); // 조사는 받침에 맞춰 (을(를) 대신)
    expect(s2.next).not.toBe(s.next);
  });
  it('새 디테일 없이 넘어간 답은 "막힘"으로 센다, 여섯 단계에서 끝', () => {
    const chain = Array.from({ length: MAX_DRILL }, (_, i) => ({ q: `q${i}`, a: i === 0 ? '저는 API를 만들었습니다.' : '잘 기억나지 않습니다.' }));
    const s = drillNext(chain, 'ko');
    expect(s.next).toBeNull();
    expect(s.stuck).toBe(MAX_DRILL - 1);
    expect(s.gained).toBe(0);
  });
  it('유스케이스: 없는 카드는 not_found, 빈 기록이면 첫 질문, 카드의 빠진 디테일도 같이', async () => {
    const d = deps();
    expect((await drillTurn(d, user, { experienceId: 'nope', chain: [] })).ok).toBe(false);
    const e = await createExperience(d, user, { title: '축제 주문 웹앱', a: '저는 React로 화면을 만들었다' });
    const r = await drillTurn(d, user, { experienceId: e.id, chain: [] });
    expect(r.ok && r.value.next).toMatch(/축제 주문 웹앱/u);
    expect(r.ok && r.value.cardMissing).toContain('number');
  });
});

describe('20분 모의 대화', () => {
  const card = (id: string, title: string, comps: string[], r: string): Experience => ({ id, userId: U, itemId: null, ord: 0, title, period: '', role: '', star: { s: '', t: '', a: '저는 만들었다', r }, skills: [], competencyIds: comps, evidence: [], edited: [], updatedAt: 0 });
  it('4·8·5·3분 = 20분, 어려운 문제는 공고 필수 역량을 가진 카드로', () => {
    const plan = practicePlan({ locale: 'ko', exps: [card('a', '카페 알바', ['teamwork'], '12분에서 7분'), card('b', 'DB 프로젝트', ['sql'], '빨라짐')], must: [{ id: 'r1', text: 'SQL을 다룰 수 있는 분', competencyId: 'sql' }] });
    expect(plan.map((s) => s.key)).toEqual(['life', 'hardest', 'role', 'reverse']);
    expect(plan.reduce((n, s) => n + s.minutes, 0)).toBe(20);
    expect(plan[1]).toMatchObject({ experienceId: 'b' });
    expect(plan[2]!.question).toMatch(/SQL을 다룰 수 있는 분/u);
  });
  it('공고 없이도 되고, 없는 공고는 not_found', async () => {
    const d = deps();
    const r = await practiceFor(d, user);
    expect(r.ok && r.value).toHaveLength(4);
    expect((await practiceFor(d, user, asItemId('nope'))).ok).toBe(false);
  });
});

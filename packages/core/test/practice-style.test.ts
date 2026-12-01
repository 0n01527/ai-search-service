import { describe, expect, it } from 'vitest';
import { practicePlan, PRACTICE_STYLES } from '../src';
import type { Experience } from '../src';

const exp = (id: string, title: string, competencyIds: string[], r = '') => ({ id, title, star: { s: '상황', t: '과제', a: '행동', r }, skills: [], competencyIds, updatedAt: 1, period: '', role: '', fieldsBy: {} }) as unknown as Experience;
const exps = [exp('e1', '카페 주문 웹 서비스', ['sql', 'java'], '조회 3초 → 0.4초'), exp('e2', '학과 축제 주점 앱', ['communication', 'javascript'])];

describe('모의면접 종류 (표준 20분, 실무·인성·임원 15분)', () => {
  it('종류마다 시간 합이 맞고 구간이 다르다', () => {
    const mins = (s: (typeof PRACTICE_STYLES)[number]) => practicePlan({ locale: 'ko', exps, style: s }).reduce((n, x) => n + x.minutes, 0);
    expect(PRACTICE_STYLES.map(mins)).toEqual([20, 15, 15, 15]);
  });
  it('1차 실무: 설계·구현 → 공고 필수 → CS 기본기(공고 기술로) → 역질문', () => {
    const p = practicePlan({ locale: 'ko', exps, style: 'tech', role: '백엔드', must: [{ id: 'r1', text: 'SQL로 데이터를 다룰 수 있는 분', competencyId: 'sql' }] });
    expect(p.map((x) => x.key)).toEqual(['design', 'role', 'cs', 'reverse']);
    expect(p[2]!.question).toMatch(/인덱스/u);
  });
  it('인성: 협업 역량 카드로 갈등을 묻는다', () => {
    const p = practicePlan({ locale: 'ko', exps, style: 'personality' });
    expect(p.map((x) => x.key)).toEqual(['life', 'conflict', 'failure', 'value', 'reverse']);
    expect(p[1]).toMatchObject({ experienceId: 'e2' });
  });
  it('임원(압박): 회사 이름으로 동기를 흔들고, 숫자가 있는 카드로 근거를 따진다', () => {
    const p = practicePlan({ locale: 'ko', exps, style: 'executive', company: '호서테크' });
    expect(p.map((x) => x.key)).toEqual(['motive', 'pressure', 'assume', 'future']);
    expect(p[0]!.question).toContain('호서테크');
    expect(p[1]).toMatchObject({ experienceId: 'e1' });
  });
  it('카드가 없어도 질문은 나온다', () => {
    for (const s of PRACTICE_STYLES) expect(practicePlan({ locale: 'en', exps: [], style: s }).every((x) => x.question.length > 10)).toBe(true);
  });
});

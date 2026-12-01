import { describe, expect, it } from 'vitest';
import { asChunkId, asItemId, asUserId } from '../src';
import { CS_AREAS, CS_TOPICS, csExperience, csQuestionText, csQuestionsRules, interviewQuestionsRules, pickCsTopics, reviewCsAnswer } from '../src';
import type { Experience, Requirement } from '../src';

const U = asUserId('me');
const req = (text: string, competencyId: string | null = null) => ({ id: `r-${text}`, userId: U, postingId: asItemId('p'), ord: 0, text, kind: 'must', competencyId, chunkId: asChunkId('c'), quote: text }) as Requirement;
const exp = (id: string, title: string, a = '', competencyIds: string[] = []) => ({ id, title, star: { s: '', t: '', a, r: '' }, skills: [], competencyIds }) as unknown as Experience;

describe('CS 기본기 문제 은행', () => {
  it('주제마다 한·영 질문과 핵심어가 있고, 갈래는 정해진 것만', () => {
    const areas = new Set(CS_AREAS.map((a) => a.key));
    expect(CS_TOPICS.length).toBeGreaterThanOrEqual(20);
    for (const t of CS_TOPICS) {
      expect(t.q.ko.length).toBeGreaterThan(10);
      expect(t.q.en.length).toBeGreaterThan(10);
      expect(t.keys.length).toBeGreaterThan(2);
      expect(areas.has(t.area)).toBe(true);
    }
    expect(new Set(CS_TOPICS.map((t) => t.id)).size).toBe(CS_TOPICS.length);
  });
  it('공고의 기술 요구로 주제를 고르고, 갈래가 겹치지 않는다', () => {
    const t = pickCsTopics({ reqs: [req('SQL로 데이터를 다룰 수 있음', 'sql'), req('리눅스·네트워크 기초', 'linux_network')], role: '백엔드' });
    expect(t).toHaveLength(2);
    expect(t[0]!.area).toBe('db');
    expect(t[1]!.area).not.toBe('db');
  });
  it('백엔드 공고(Java·SQL)면 DB 인덱스와 프로세스·스레드처럼 그 직무에서 흔한 주제가 먼저', () => {
    const t = pickCsTopics({ reqs: [req('Java 또는 Python으로 웹 API를 만들어 본 경험', 'java'), req('SQL로 데이터를 다룰 수 있는 분', 'sql'), req('Docker 배포 경험', 'cloud')], role: '백엔드 개발 (신입)' });
    expect(t.map((x) => x.id)).toEqual(['db-index', 'os-process-thread']);
  });
  it('기술 요구가 없으면 직무 이름으로 기본 주제', () => {
    expect(pickCsTopics({ reqs: [req('성실한 분')], role: '프론트엔드 개발자' }).map((t) => t.id)).toEqual(['net-url-flow', 'web-cors']);
    expect(pickCsTopics({ reqs: [], role: '' })).toHaveLength(2);
  });
  it('핵심어가 나오는 경험 카드와 잇고, 없으면 "직접 써 본 적" 질문', () => {
    const db = CS_TOPICS.find((t) => t.id === 'db-index')!;
    const cafe = exp('e1', '카페 주문 웹 서비스', '주문 조회에 인덱스를 걸어 3초를 0.4초로');
    expect(csExperience(db, [exp('e0', '카페 아르바이트'), cafe])?.id).toBe('e1');
    expect(csQuestionText(db, cafe, 'ko')).toContain('카페 주문 웹 서비스에서 이 개념이');
    expect(csQuestionText(db, undefined, 'ko')).toContain('직접 만든 코드나 과제에서');
    expect(csQuestionText(db, undefined, 'en')).toMatch(/^How does a database index/u);
  });
  it('면접 질문에 CS 질문 2개가 태도 질문 앞에 들어간다', () => {
    const qs = interviewQuestionsRules({ reqs: [req('SQL', 'sql')], verdicts: new Map(), exps: new Map(), company: '호서테크', role: '백엔드', locale: 'ko' });
    const cs = qs.filter((q) => q.kind === 'cs');
    expect(cs).toHaveLength(2);
    expect(cs[0]!.source.csTopic).toBe('db-index');
    expect(qs.slice(-3).every((q) => q.kind === 'attitude')).toBe(true);
    expect(csQuestionsRules({ reqs: [], exps: new Map(), role: '', locale: 'en' })[0]!.text).toMatch(/[A-Za-z]/u);
  });
  it('답 점검: 짧음, 핵심어 없음, 경험 없음을 짚고, 다 있으면 대안 준비 한 줄', () => {
    const t = CS_TOPICS.find((x) => x.id === 'db-index')!;
    const bad = reviewCsAnswer('빠르게 해 줍니다', t, 'ko');
    expect(bad.join(' ')).toMatch(/짧아요/u);
    expect(bad.join(' ')).toMatch(/핵심 개념어/u);
    expect(bad.join(' ')).toMatch(/내가 쓴 경험이 없어요/u);
    const good = '인덱스는 B-트리처럼 정렬된 구조라 전체를 훑는 풀 스캔 없이 위치를 찾아서 조회가 빠릅니다. 대신 쓰기 때마다 인덱스도 고쳐야 해서 쓰기가 느려집니다. 카페 주문 프로젝트에서 제가 주문 날짜에 인덱스를 걸어 조회를 3초에서 0.4초로 줄였습니다.';
    expect(reviewCsAnswer(good, t, 'ko')).toEqual([expect.stringMatching(/이어져 있어요/u)]);
  });
});

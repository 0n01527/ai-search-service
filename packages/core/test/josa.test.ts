/** 한국어 조사: 앞말의 받침에 따라 을/를·이/가·은/는·과/와·으로/로를 고른다 (실제 브라우저 점검에서 "경험"와 가 나왔음) */
import { fillKo } from '@dmi/core';

describe('조사 고르기', () => {
  it('한글 받침', () => {
    expect(fillKo('"{r}"[과/와] 관련해', { r: '웹 API를 만들어 본 경험' })).toBe('"웹 API를 만들어 본 경험"과 관련해');
    expect(fillKo('"{r}"[과/와] 관련해', { r: 'Git으로 협업해 본 분' })).toBe('"Git으로 협업해 본 분"과 관련해');
    expect(fillKo('"{r}"[과/와] 관련해', { r: '팀 프로젝트 협업' })).toBe('"팀 프로젝트 협업"과 관련해');
    expect(fillKo('“{r}”[이/가] 필요해요', { r: '데이터 분석 공모전 참여' })).toBe('“데이터 분석 공모전 참여”가 필요해요');
    expect(fillKo('{t}[으로/로] 가요', { t: '서울' })).toBe('서울로 가요');
    expect(fillKo('{t}[으로/로] 가요', { t: '부산' })).toBe('부산으로 가요');
  });
  it('숫자와 영어 약어는 읽는 소리로', () => {
    expect(fillKo('“{n}”[은/는] 어떻게', { n: '0.4초' })).toBe('“0.4초”는 어떻게');
    expect(fillKo('“{n}”[은/는] 어떻게', { n: '410' })).toBe('“410”은 어떻게');
    expect(fillKo('“{n}”[은/는] 어떻게', { n: '25' })).toBe('“25”는 어떻게');
    expect(fillKo('{t}[을/를] 쓴 이유', { t: 'MySQL' })).toBe('MySQL을 쓴 이유');
    expect(fillKo('{t}[을/를] 쓴 이유', { t: 'React' })).toBe('React를 쓴 이유');
  });
  it('자리표시자가 없으면 그대로, 영어 문장은 건드리지 않는다', () => {
    expect(fillKo('Tell me about "{r}".', { r: 'SQL' })).toBe('Tell me about "SQL".');
  });
});

import { byDeadline, chipCounts, filterPostings, initialOf, levelOf, matchesChip } from '../src/features/career/postingsView';
import type { PostingCardDto } from '@dmi/api-contract';

const card = (id: string, p: Partial<PostingCardDto['posting']>, o: { dDay?: number | null; stage?: string; score?: number; at?: number } = {}) => ({
  posting: { itemId: id, title: '', company: '', role: '', employment: '', deadline: null, stages: [], duties: [], updatedAt: o.at ?? 0, ...p },
  application: { postingId: id, stage: o.stage ?? 'interested', dates: {}, memo: '', updatedAt: 0 },
  readiness: { score: o.score ?? 0, must: { total: 0, met: 0, partial: 0 }, pref: { total: 0, met: 0, partial: 0 } },
  dDay: o.dDay ?? null, requirementCount: 3,
}) as PostingCardDto;

const A = card('a', { company: '(주)호서테크', role: '백엔드 개발 (신입)', employment: '정규직', deadline: '2026-12-05', stages: ['서류', '온라인 코딩테스트', '면접'] }, { dDay: 4, score: 0.8, at: 1 });
const B = card('b', { company: '천안스마트팩토리', role: '데이터 분석 인턴', employment: '체험형 인턴', deadline: '2026-12-12' }, { dDay: 11, stage: 'applied', score: 0.9, at: 3 });
const C = card('c', { company: '누리소프트', role: '프론트엔드 개발자', employment: '경력', deadline: null }, { dDay: null, score: 0.5, at: 2 });
const D = card('d', { company: '지난회사', role: '신입/경력 개발', deadline: '2026-11-20' }, { dDay: -11, at: 4 });

describe('공고 목록 보기 (사람인·프리터뷰 참고)', () => {
  it('경력 조건은 공고 글에서', () => {
    expect([A, B, C, D].map(levelOf)).toEqual(['newcomer', 'intern', 'experienced', 'both']);
  });
  it('빠른 필터와 개수', () => {
    expect(matchesChip(A, 'soon')).toBe(true);
    expect(matchesChip(A, 'coding')).toBe(true);
    expect(chipCounts([A, B, C, D])).toEqual({ soon: 1, interested: 3, active: 1, coding: 1, newcomer: 3, intern: 1 });
  });
  it('검색·필터를 함께, 정렬 세 가지 (마감 없음·지난 마감은 마감순에서 뒤로)', () => {
    expect(filterPostings([A, B, C, D], { q: '', chips: [], sort: 'deadline' }).map((c) => c.posting.itemId)).toEqual(['a', 'b', 'd', 'c']);
    expect(filterPostings([A, B, C, D], { q: '', chips: [], sort: 'recent' }).map((c) => c.posting.itemId)).toEqual(['d', 'b', 'c', 'a']);
    expect(filterPostings([A, B, C, D], { q: '', chips: [], sort: 'ready' }).map((c) => c.posting.itemId)[0]).toBe('b');
    expect(filterPostings([A, B, C, D], { q: '데이터', chips: [], sort: 'deadline' }).map((c) => c.posting.itemId)).toEqual(['b']);
    expect(filterPostings([A, B, C, D], { q: '', chips: ['newcomer', 'soon'], sort: 'deadline' }).map((c) => c.posting.itemId)).toEqual(['a']);
  });
  it('마감 일정: 날짜별, 지난 마감·마감 없음은 뒤에', () => {
    expect(byDeadline([C, B, D, A]).map((g) => g.key)).toEqual(['2026-12-05', '2026-12-12', 'past', 'none']);
  });
  it('로고 자리는 회사 첫 글자 (주식회사 표기는 뺀다)', () => {
    expect([initialOf('(주)호서테크'), initialOf('㈜누리'), initialOf('naver corp.'), initialOf('')]).toEqual(['호', '누', 'N', '?']);
  });
});

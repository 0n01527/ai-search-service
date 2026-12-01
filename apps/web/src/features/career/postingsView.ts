/**
 * 공고 목록 보기 (2026-12, 사람인·프리터뷰 채용 공고 화면 참고): 검색, 빠른 필터(개수), 정렬, 마감 일정 묶음.
 * 잡도리의 공고는 내가 넣은 공고라 바깥 채용 사이트를 긁지 않는다. 이 파일은 화면과 떨어진 순수 함수만.
 */
import type { PostingCardDto } from '@dmi/api-contract';
import { hasCodingTest } from '@dmi/core';

export type PostingChip = 'soon' | 'interested' | 'active' | 'coding' | 'newcomer' | 'intern';
export const POSTING_CHIPS: PostingChip[] = ['soon', 'interested', 'active', 'coding', 'newcomer', 'intern'];
export type PostingSort = 'deadline' | 'recent' | 'ready';
export type PostingView = 'card' | 'list' | 'calendar';

const text = (c: PostingCardDto) => [c.posting.title, c.posting.role, c.posting.employment].join(' ');
/** 경력 조건: 공고 이름·직무·고용형태에 적힌 말로 (없으면 빈칸) */
export function levelOf(c: PostingCardDto): 'newcomer' | 'experienced' | 'both' | 'intern' | null {
  const t = text(c);
  const n = /신입|new\s*grad|entry|junior/iu.test(t);
  const e = /경력|experienced|senior/iu.test(t);
  if (/인턴|intern/iu.test(t)) return 'intern';
  return n && e ? 'both' : n ? 'newcomer' : e ? 'experienced' : null;
}

export function matchesChip(c: PostingCardDto, chip: PostingChip): boolean {
  switch (chip) {
    case 'soon': return c.dDay !== null && c.dDay >= 0 && c.dDay <= 7;
    case 'interested': return c.application.stage === 'interested';
    case 'active': return c.application.stage !== 'interested';
    case 'coding': return hasCodingTest(c.posting);
    case 'newcomer': { const l = levelOf(c); return l === 'newcomer' || l === 'both' || l === 'intern'; }
    case 'intern': return levelOf(c) === 'intern';
  }
}

export function filterPostings(cards: PostingCardDto[], a: { q: string; chips: PostingChip[]; sort: PostingSort }): PostingCardDto[] {
  const q = a.q.trim().toLowerCase();
  const hit = (c: PostingCardDto) => !q || [c.posting.company, c.posting.title, c.posting.role, ...c.posting.duties].join(' ').toLowerCase().includes(q);
  const out = cards.filter((c) => hit(c) && a.chips.every((ch) => matchesChip(c, ch)));
  // 마감순: 다가오는 마감 → 지난 마감 → 마감 없음 (마감 일정 묶음과 같은 순서)
  const dl = (c: PostingCardDto) => (c.dDay === null ? 2e9 : c.dDay < 0 ? 1e9 - c.dDay : c.dDay);
  return out.sort((x, y) =>
    a.sort === 'recent' ? y.posting.updatedAt - x.posting.updatedAt
    : a.sort === 'ready' ? y.readiness.score - x.readiness.score || dl(x) - dl(y)
    : dl(x) - dl(y) || x.posting.company.localeCompare(y.posting.company));
}

export const chipCounts = (cards: PostingCardDto[]) => Object.fromEntries(POSTING_CHIPS.map((ch) => [ch, cards.filter((c) => matchesChip(c, ch)).length])) as Record<PostingChip, number>;

/** 마감 일정: 마감일별로 묶는다 (마감 없음·지난 마감은 맨 뒤 한 묶음씩) */
export function byDeadline(cards: PostingCardDto[]): { key: string; date: string | null; past: boolean; cards: PostingCardDto[] }[] {
  const groups = new Map<string, PostingCardDto[]>();
  for (const c of cards) {
    const k = c.posting.deadline && c.dDay !== null && c.dDay >= 0 ? c.posting.deadline : c.dDay !== null && c.dDay < 0 ? 'past' : 'none';
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  const keys = [...groups.keys()].sort((a, b) => (a === 'none' ? 2 : a === 'past' ? 1 : 0) - (b === 'none' ? 2 : b === 'past' ? 1 : 0) || a.localeCompare(b));
  return keys.map((k) => ({ key: k, date: k === 'none' || k === 'past' ? null : k, past: k === 'past', cards: groups.get(k)! }));
}

/** 회사 로고 자리: 첫 글자 (주식회사 표기는 뺀다) */
export function initialOf(company: string): string {
  const name = company.replace(/\(주\)|㈜|주식회사|\(유\)|inc\.?|corp\.?|co\.,?\s*ltd\.?/giu, '').trim();
  return [...name][0]?.toUpperCase() ?? '?';
}

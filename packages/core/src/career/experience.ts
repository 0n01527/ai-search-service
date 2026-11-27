/**
 * 경험 카드 만들기 (규칙): 보고서·결과물·자격증 파일 하나에서 STAR 카드 하나.
 * Claude가 있으면 더 잘게(1~5장) 나누고, 규칙은 대체이자 최소 보장이다. 문장은 모두 원문에서 고른다 (지어내지 않음).
 */
import type { Chunk, ChunkId } from '../domain/types';
import { findSkills, tagCompetencies } from './competencies';
import type { StarStory } from './types';

export interface ParsedExperience { title: string; period: string; role: string; star: StarStory; skills: string[]; competencyKeys: string[]; evidence: ChunkId[] }

interface Sentence { chunkId: ChunkId; text: string }
function sentences(chunks: Pick<Chunk, 'id' | 'text'>[]): Sentence[] {
  const out: Sentence[] = [];
  for (const c of chunks) {
    for (const s of c.text.split(/(?<=[.!?。])\s+|\n+/u)) {
      const text = s.replace(/^\s*(?:[-•·*▪○●]|\d{1,2}[.)])\s*/u, '').replace(/\s+/gu, ' ').trim();
      if (text.length >= 6 && text.length <= 240) out.push({ chunkId: c.id, text });
    }
  }
  return out;
}

const PERIOD = /((?:20\d{2})[.\-/년]\s*\d{1,2}(?:[.\-/월]\s*\d{1,2})?\s*일?\s*(?:~|-|–|부터)\s*(?:(?:20\d{2})[.\-/년]\s*)?\d{1,2}(?:[.\-/월]\s*\d{1,2})?\s*[일월]?|20\d{2}\s*년\s*[12]\s*학기|20\d{2}[.\-/]\d{1,2})/u;
const ACTION = /(구현|개발|설계|작성|분석|구축|만들|제작|도입|개선|자동화|맡|담당|리드|조율|정리|발표|운영|implemented|built|designed|developed|led|analy[sz]ed|wrote)/iu;
const RESULT = /(\d+\s*(?:%|퍼센트|배|명|건|초|분|시간|점|위|개|만|등)|결과|성과|개선|단축|증가|감소|절감|향상|수상|합격|선정|완료|achiev|improv|reduc|increas|won|award)/iu;
const SITUATION = /(배경|상황|문제|과제|목표|필요|불편|요구|기존|당시|team|project|goal|problem)/iu;
const TASK = /(목표|과제|해야|맡은|역할|담당|requirement|task|responsib)/iu;

export function extractExperienceRules(chunks: Pick<Chunk, 'id' | 'text'>[], o: { title: string }): ParsedExperience {
  const ss = sentences(chunks);
  const all = ss.map((s) => s.text).join('\n');
  const pick = (re: RegExp, n: number, avoid: Set<Sentence>) => ss.filter((s) => re.test(s.text) && !avoid.has(s)).slice(0, n);
  const used = new Set<Sentence>();
  const take = (xs: Sentence[]) => { xs.forEach((x) => used.add(x)); return xs; };
  const r = take(pick(RESULT, 2, used));
  const a = take(pick(ACTION, 2, used));
  const s = take(pick(SITUATION, 1, used));
  const t = take(pick(TASK, 1, used));
  const first = ss.find((x) => !used.has(x));
  const star: StarStory = {
    s: (s[0] ?? first)?.text ?? '',
    t: t[0]?.text ?? '',
    a: a.map((x) => x.text).join(' '),
    r: r.map((x) => x.text).join(' '),
  };
  const role = all.match(/(?:역할|담당|맡은\s*일|role)\s*[:：]\s*([^\n]{2,60})/iu)?.[1]?.trim() ?? '';
  const evidence = [...new Set([...s, ...t, ...a, ...r].map((x) => x.chunkId))];
  return {
    title: o.title.slice(0, 80),
    period: all.match(PERIOD)?.[0]?.trim() ?? '',
    role,
    star,
    skills: findSkills(all),
    competencyKeys: tagCompetencies(all),
    evidence: evidence.length ? evidence : ss[0] ? [ss[0].chunkId] : [],
  };
}

/** 카드 한 장을 한 문장으로: 임베딩·프롬프트에 넣을 요약 */
export function experienceText(e: { title: string; role: string; star: StarStory; skills: string[] }): string {
  return [e.title, e.role, e.star.s, e.star.t, e.star.a, e.star.r, e.skills.join(', ')].filter(Boolean).join(' / ');
}

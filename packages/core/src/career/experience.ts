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

/** 문장 하나가 STAR의 어디에 가까운지. 순서가 중요하다: 목표 → 결과 → "저는" → 문제 → 행동 */
const T_CUE = /(목표는|목표였|과제는|해야\s*했|맡은\s*일은|goal was|task was)/iu;
const R_CUE = /(결과적으로|그\s*결과|덕분에|성과|단축|줄었|줄였|늘었|늘렸|증가|감소|절감|향상|수상|상을\s*받|합격|선정|as a result|resulted|achiev|improv|reduc|increas|award)/iu;
const I_CUE = /^(저는|제가|나는|내가|I\s)/u;
const PROBLEM = /(문제|않았|없었|잦았|불편|어려|늦|길었|멈추|섞여|부족|problem|issue)/iu;
const META = /^(#|역할|담당|기간|팀\s*구성|role|period)\s*[:：#]?/iu;

export function extractExperienceRules(chunks: Pick<Chunk, 'id' | 'text'>[], o: { title: string }): ParsedExperience {
  const ss = sentences(chunks);
  const all = ss.map((s) => s.text).join('\n');
  // 제목 줄: 맨 앞 줄이 짧고 기간이 붙어 있거나 마크다운 머리글이면 제목으로 쓰고 STAR에서 뺀다
  const firstRaw = chunks[0]?.text.split(/\r?\n/u).map((x) => x.trim()).find(Boolean) ?? '';
  const isHead = firstRaw.length <= 80 && (/^#/u.test(firstRaw) || PERIOD.test(firstRaw) || !/[.!?다]$/u.test(firstRaw));
  const headTitle = isHead ? firstRaw.replace(/^#+\s*/u, '').replace(/\([^)]*\)/gu, '').replace(PERIOD, '').replace(/\s+/gu, ' ').trim() : '';
  const body = ss.filter((x) => !META.test(x.text) && !(isHead && firstRaw.includes(x.text)));
  const S: Sentence[] = [], T: Sentence[] = [], A: Sentence[] = [], R: Sentence[] = [];
  for (const x of body) {
    if (T_CUE.test(x.text)) T.push(x);
    else if (R_CUE.test(x.text)) R.push(x);
    else if (I_CUE.test(x.text)) A.push(x);
    else if (PROBLEM.test(x.text)) S.push(x);
    else if (ACTION.test(x.text)) A.push(x);
    else if (RESULT.test(x.text) && /\d/u.test(x.text)) R.push(x);
    else S.push(x);
  }
  // "저는"으로 시작하는 행동을 앞에
  A.sort((p, q) => Number(I_CUE.test(q.text)) - Number(I_CUE.test(p.text)));
  const s = S.slice(0, 1), t = T.slice(0, 1), a = A.slice(0, 2), r = R.slice(0, 2);
  const star: StarStory = { s: s[0]?.text ?? '', t: t[0]?.text ?? '', a: a.map((x) => x.text).join(' '), r: r.map((x) => x.text).join(' ') };
  const role = all.match(/(?:역할|담당|맡은\s*일|role)\s*[:：]\s*([^\n]{2,60})/iu)?.[1]?.trim() ?? '';
  const evidence = [...new Set([...s, ...t, ...a, ...r].map((x) => x.chunkId))];
  return {
    title: (headTitle.length >= 2 ? headTitle : o.title).slice(0, 80),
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

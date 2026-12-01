/**
 * 공고 해석 (규칙): Claude가 없거나 한도일 때의 대체이자, Claude 결과를 검증하는 기준.
 * 원칙: 원문에 있는 문장만 요구 항목이 된다 (근거 = 조각 id + 원문 문장).
 */
import type { Chunk, ChunkId } from '../domain/types';
import type { Purpose, ReqKind } from './types';

export interface Line { chunkId: ChunkId; text: string }
export interface ParsedRequirement { text: string; kind: ReqKind; chunkId: ChunkId; quote: string }
export interface ParsedPosting {
  company: string;
  role: string;
  employment: string;
  deadline: string | null;
  stages: string[];
  duties: string[];
  requirements: ParsedRequirement[];
}

const POSTING_WORDS = ['자격요건', '자격 요건', '지원자격', '지원 자격', '우대사항', '우대 사항', '담당업무', '담당 업무', '주요업무', '주요 업무', '모집부문', '모집 부문', '전형절차', '전형 절차', '채용절차', '접수기간', '접수 기간', '채용', 'requirements', 'qualifications', 'responsibilities', 'preferred', 'apply', 'job description'];

/** 공고인지 경험 자료인지: 공고에만 나오는 말이 2개 이상이면 공고 */
export function guessPurpose(text: string): Purpose {
  const t = text.toLowerCase().slice(0, 20_000);
  const hits = POSTING_WORDS.filter((w) => t.includes(w)).length;
  return hits >= 2 ? 'posting' : 'experience';
}

type Section = 'must' | 'pref' | 'duties' | 'stages' | 'other' | null;
const HEADERS: [Section, RegExp][] = [
  ['pref', /(우대\s*사항|우대\s*조건|우대함|^우대$|preferred|nice to have|plus)/iu],
  ['must', /(자격\s*요건|지원\s*자격|필수\s*(요건|사항|역량)?|필요\s*역량|requirements|qualifications|must have|who we are looking for)/iu],
  ['duties', /(주요\s*업무|담당\s*업무|업무\s*내용|하는\s*일|직무\s*내용|responsibilities|what you.ll do|role description)/iu],
  ['stages', /(전형\s*절차|채용\s*절차|전형\s*방법|채용\s*과정|hiring process|selection process)/iu],
  // 원문·출처·기관 홈페이지: 가져온 공고 끝에 붙인 줄 (공공기관 실제 공고)
  ['other', /(원문|출처|기관\s*홈페이지|근무\s*조건|근무\s*환경|근무지|복리\s*후생|혜택|접수\s*(기간|방법)|마감\s*일?|제출\s*서류|문의|benefits|how to apply|deadline)/iu],
];
// 공문서 글머리 ㆍ‧∙ 와 영문 소문자 o 글머리("o 학력 제한 없음")도 지운다
const BULLET = /^\s*(?:[-–•·*▪▫○●◦✓✔■□◆◇▶▷►→ㆍ‧∙]|o(?=\s)|\d{1,2}[.)]|[가-하][.)]|\(\d{1,2}\))\s*/u;

/** 머리글 줄인지: 짧고, 머리글 말이 있고, 끝이 문장이 아니다 */
function headerOf(line: string): Section | undefined {
  // "접수 기간: 2026.11.20 ~ …"처럼 머리글 뒤에 내용이 붙어도 앞부분만 본다
  const head = line.split(/[:：]/u)[0] ?? line;
  const t = head.replace(/[[\]【】<>《》■□◆◇#*()（）]/gu, ' ').trim();
  if (t.length > 30) return undefined;
  for (const [sec, re] of HEADERS) if (re.test(t)) return sec;
  return undefined;
}

export function toLines(chunks: Pick<Chunk, 'id' | 'text'>[]): Line[] {
  const out: Line[] = [];
  for (const c of chunks) for (const raw of c.text.split(/\r?\n/u)) {
    const text = raw.replace(/\s+/gu, ' ').trim();
    if (text) out.push({ chunkId: c.id, text });
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** 날짜 찾기: 2026.12.05 / 2026-12-05 / 2026년 12월 5일 / 12월 5일 / 12/5 (해가 없으면 기준일 이후로) */
export function findDates(text: string, today: string): string[] {
  const y0 = Number(today.slice(0, 4));
  const out: string[] = [];
  for (const m of text.matchAll(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/gu)) out.push(`${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`);
  if (!out.length) {
    for (const m of text.matchAll(/(?<![\d.])(\d{1,2})\s*(?:월\s*(\d{1,2})\s*일|\/(\d{1,2})(?![\d/]))/gu)) {
      const mo = Number(m[1]); const d = Number(m[2] ?? m[3]);
      if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
      let y = y0;
      if (`${y}-${pad(mo)}-${pad(d)}` < today) y += 1;
      out.push(`${y}-${pad(mo)}-${pad(d)}`);
    }
  }
  return out.filter((d) => !Number.isNaN(Date.parse(d)));
}

function clean(line: string): string {
  return line.replace(BULLET, '').replace(/^[:：\-–\s]+/u, '').trim();
}

export function parsePostingRules(chunks: Pick<Chunk, 'id' | 'text'>[], o: { title: string; today: string }): ParsedPosting {
  const lines = toLines(chunks);
  const all = lines.map((l) => l.text).join('\n');
  // 아래 반복이 머리글 줄의 글자를 바꾸므로 먼저 본다
  const deadlineLines = lines.filter((l) => /(마감|접수|지원\s*기간|모집\s*기간|까지|~|deadline|apply by|closing)/iu.test(l.text)).map((l) => l.text).join('\n');
  let sec: Section = null;
  const requirements: ParsedRequirement[] = [];
  const duties: string[] = [];
  const stages: string[] = [];
  for (const l of lines) {
    const h = headerOf(l.text);
    if (h !== undefined) {
      sec = h;
      // "자격요건: SQL 가능자"처럼 머리글 뒤에 내용이 붙은 줄
      const rest = l.text.split(/[:：]/u).slice(1).join(':').trim();
      if (!rest) continue;
      l.text = rest;
    }
    const text = clean(l.text);
    if (text.length < 3 || text.length > 200) continue;
    // 공공기관 공고의 짧은 갈래 머리말 "(공통)" "[사무]", 그리고 "※ 자세한 사항은 …" 안내는 항목이 아니다
    if (/^[([（【][^()[\]（）【】]{1,20}[)\]）】]$/u.test(text) || /^※/u.test(text)) continue;
    if (sec === 'must' || sec === 'pref') {
      // 한 줄에 "SQL, Python 가능자"처럼 여러 개면 그대로 한 항목 (원문 문장 단위)
      requirements.push({ text, kind: sec, chunkId: l.chunkId, quote: l.text });
    } else if (sec === 'duties' && duties.length < 3) duties.push(text);
    // 전형 절차 칸의 "~확인해 주시기 바랍니다." 같은 안내 문장은 단계가 아니다
    else if (sec === 'stages' && !findDates(text, o.today).length && !/(니다|세요|바람)\.?$/u.test(text)) stages.push(...text.split(/\s*(?:→|->|>|›|»|⇒|→)\s*/u).map((s) => s.trim()).filter((s) => s.length > 1));
  }
  // 하는 일 칸이 없는 공고(공공기관 공고 등): 직무 분야·근무지 줄로 "어떤 일을 하게 되는지" 짐작할 단서를 남긴다 (원문에 있는 말만)
  if (!duties.length) duties.push(...briefFromMeta(all));
  // 머리글이 없는 공고: "~가능자", "~우대" 같은 줄을 모은다
  if (!requirements.length) {
    for (const l of lines) {
      const text = clean(l.text);
      if (text.length < 4 || text.length > 160) continue;
      if (/우대/u.test(text)) requirements.push({ text, kind: 'pref', chunkId: l.chunkId, quote: l.text });
      else if (/(가능자|경험자|이상|필수|보유자|능숙|experience with|proficient|required)/iu.test(text)) requirements.push({ text, kind: 'must', chunkId: l.chunkId, quote: l.text });
    }
  }
  const dates = findDates(deadlineLines, o.today).sort();
  // 첫 줄(제목): "누리소프트 프론트엔드 개발자 (신입) 모집"처럼 회사·직무가 같이 있는 경우가 많다
  const head = (lines[0]?.text ?? '').replace(/^#+\s*/u, '').trim();
  const company = all.match(/(?:회사명|기업명|company)\s*[:：]\s*([^\n,]{2,40})/iu)?.[1]?.trim()
    ?? all.match(/([가-힣A-Za-z0-9&]{2,30})\s*(?:\(주\)|㈜)/u)?.[1]?.trim()
    ?? all.match(/(?:\(주\)|㈜|주식회사)\s*([가-힣A-Za-z0-9&]{2,30})/u)?.[1]?.trim()
    ?? (/(채용|모집|공고|recruit|hiring)/iu.test(head) ? head.split(/\s+/u)[0]?.replace(/[^가-힣A-Za-z0-9&]/gu, '') : undefined)
    ?? '';
  const fromHead = head
    .replace(/\(주\)|㈜|주식회사/gu, ' ').replace(company ? new RegExp(company.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u') : /$^/u, ' ')
    .replace(/(?<![0-9])20\d{2}\s*(?:학년도|년도|년)?(?![0-9])/gu, ' ').replace(/\([^)]*\)/gu, ' ').replace(/\[\s*\]/gu, ' ')
    .replace(/(채용\s*공고|채용|모집|공고|상반기|하반기|recruit(ment)?|hiring)/giu, ' ')
    .replace(/\s+/gu, ' ').trim();
  const role = all.match(/(?:모집\s*(?:부문|분야|직무)|채용\s*(?:부문|분야|직무)|직무|포지션|position|role)\s*[:：]\s*([^\n]{2,60})/iu)?.[1]?.trim()
    ?? (fromHead.length >= 2 && fromHead.length <= 40 ? fromHead : o.title.replace(/\.[a-z0-9]{2,5}$/iu, '').slice(0, 60));
  const employment = [...new Set((all.match(/(정규직|계약직|인턴|신입|경력|full[- ]time|intern(?:ship)?|contract)/giu) ?? []).map((s) => s.toLowerCase()))].slice(0, 3).join(' · ');
  return {
    company, role, employment,
    deadline: dates.at(-1) ?? null,
    stages: [...new Set(stages)].slice(0, 8),
    duties,
    requirements: dedupe(requirements).slice(0, 20),
  };
}

/** "직무(NCS): 정보통신 > 정보기술", "근무지: 서울" 같은 줄 → 하는 일 단서 (최대 2줄) */
export function briefFromMeta(all: string): string[] {
  const pick = (re: RegExp) => all.match(re)?.[1]?.replace(/\s+/gu, ' ').trim().slice(0, 120);
  const field = pick(/(?:직무\s*\(NCS\)|직무\s*분야|모집\s*분야|채용\s*분야|NCS\s*분류)\s*[:：]\s*([^\n]{2,160})/iu);
  const place = pick(/(?:근무지|근무\s*지역|근무\s*장소)\s*[:：]\s*([^\n]{2,160})/u);
  return [field && `직무 분야: ${field}`, place && `근무지: ${place}`].filter((x): x is string => !!x);
}

function dedupe(rs: ParsedRequirement[]): ParsedRequirement[] {
  const seen = new Set<string>();
  return rs.filter((r) => { const k = r.text.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

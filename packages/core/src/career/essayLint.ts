/**
 * 자소서 문장 점검 (2026-12, 프리터뷰 '문장 점검' 참고): 쓰는 동안 바로, 규칙만 (AI 0번, 0원).
 * 글자 수(공백 포함·제외, 바이트), 문항 유형, 문체 혼용·긴 문장·반복 단어·상투어·흐린 끝맺음·'저는' 반복,
 * 그리고 공공기관·공기업 블라인드 채용에서 쓰면 안 되는 표현(학교·가족·출신지·나이·성별·외모·종교).
 * 고칠 문장을 짚어 줄 뿐, 글을 대신 쓰지 않고 점수도 매기지 않는다.
 */
import type { Locale } from '../domain/types';
import { AI_TOOL, CLICHES_EN, CLICHES_KO } from './interview';

export type EssayQuestionType = 'motive' | 'growth' | 'job' | 'collab' | 'failure' | 'future' | 'ai' | 'other';
export type EssayIssueKind = 'tone' | 'long' | 'repeat' | 'cliche' | 'vague' | 'self' | 'blind';
export interface EssayIssue { kind: EssayIssueKind; quote: string; detail?: string }
export interface EssayLint {
  counts: { withSpace: number; noSpace: number; bytesUtf8: number; bytesKs: number };
  type: EssayQuestionType;
  sentences: number;
  issues: EssayIssue[];
}

/** 문항 유형: 문항 글에서 (자주 나오는 자소서 문항 7가지) */
export function essayQuestionType(q: string): EssayQuestionType {
  const t = q.toLowerCase();
  if (AI_TOOL.test(q)) return 'ai';
  if (/지원한?\s*(동기|이유)|왜\s*(우리|당사|저희)|why\s+(us|this|our)|motivat/u.test(t)) return 'motive';
  if (/입사\s*후|포부|계획|목표|vision|five years|future/u.test(t)) return 'future';
  if (/실패|어려움|극복|위기|좌절|fail|setback|overcame/u.test(t)) return 'failure';
  if (/협업|갈등|팀|공동|소통|conflict|team|collaborat/u.test(t)) return 'collab';
  if (/성장\s*과정|가치관|성격|장단점|생활신조|growth|values|strength|weakness/u.test(t)) return 'growth';
  if (/직무|역량|전문성|경험|기술|skill|experience|competenc/u.test(t)) return 'job';
  return 'other';
}

/** 문장 나누기: 마침표·물음표·느낌표·줄바꿈 */
export function splitSentences(text: string): string[] {
  return text.replace(/\r/gu, '').split(/(?<=[.!?。])\s+|\n+/u).map((s) => s.trim()).filter((s) => s.length > 1);
}

const POLITE = /(니다|니까|세요|어요|아요|해요|예요|이에요|죠|습니다)[.!?]?$/u;
const PLAIN = /(?<!니)(다|었다|았다|였다|했다|이다|한다|된다|있다|없다)[.!?]?$/u;
const VAGUE_KO = /(것\s*같습니다|것\s*같다|수\s*있을\s*것(입니다|이다)|노력하겠습니다|노력할\s*것입니다|최선을\s*다하겠|열심히\s*하겠|하도록\s*하겠습니다|생각이\s*듭니다)/u;
const VAGUE_EN = /\b(i think|i believe|i will try|hopefully|kind of|sort of|do my best)\b/iu;
const STOP = new Set(['저는', '제가', '저의', '그리고', '하지만', '또한', '그래서', '이를', '통해', '있습니다', '했습니다', '하였습니다', '합니다', '되었습니다', '위해', '대한', '있는', '하는', '했던', '이러한', '그', '이', '수', '것', 'the', 'and', 'to', 'of', 'a', 'in', 'i', 'my', 'for', 'with', 'was', 'that', 'it', 'on', 'as', 'we']);
const JOSA = /(으로서|으로써|에서는|에서|에게|으로|로서|로써|이라는|라는|이며|이고|과의|와의|까지|부터|처럼|보다|은|는|이|가|을|를|에|의|와|과|도|로|만)$/u;
const stem = (w: string) => { const s = w.replace(/[.,!?'"“”‘’()[\]·:;]/gu, '').toLowerCase(); return s.length > 2 ? s.replace(JOSA, '') : s; };

/** 블라인드 채용 (공공기관 표준 이력서·자소서 지침): 출신지, 가족관계, 학력, 외모, 신체조건, 나이, 성별, 종교 */
const BLIND: { key: string; re: RegExp }[] = [
  { key: 'school', re: /([가-힣A-Za-z]{2,}(대학교|대학|고등학교|고교|중학교|과학고|외고))|(\d{2}학번)|(학점\s*\d(\.\d+)?)|(서울대|연세대|고려대|카이스트|KAIST|포항공대|POSTECH|in\s+[A-Z][a-z]+\s+University)/u },
  { key: 'family', re: /(아버지|어머니|부모님|아빠|엄마|할아버지|할머니|외할|형님|누나|오빠|언니|남동생|여동생|가족\s*(모두|중|관계)|집안|가정\s*형편|father|mother|my parents)/iu },
  { key: 'hometown', re: /([가-힣]{2,}(도|시|군)\s*(출신|사람)|고향|태어나|태어난|자라난\s*[가-힣]+|hometown|born in)/iu },
  { key: 'age', re: /(\d{1,2}\s*살|\d{1,2}세\s*(때|의|에)|나이|\d{4}년생|years old)/iu },
  { key: 'gender', re: /(남자로서|여자로서|남성으로서|여성으로서|남자인|여자인|as a (man|woman))/iu },
  { key: 'body', re: /(키가\s*\d|체격|외모|몸무게|\d{3}\s*cm|\d{2,3}\s*kg)/iu },
  { key: 'religion', re: /(교회|성당|사찰|신앙|기도|종교|church)/iu },
];

/** 바이트: UTF-8(한글 3바이트)과 채용 사이트에서 흔한 한글 2바이트(EUC-KR식) 둘 다 */
function bytes(text: string) {
  let u = 0; let k = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    u += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    k += c < 0x80 ? 1 : 2;
  }
  return { bytesUtf8: u, bytesKs: k };
}

export function lintEssay(text: string, o: { locale: Locale; question?: string; blind?: boolean }): EssayLint {
  const en = o.locale === 'en';
  const sents = splitSentences(text);
  const issues: EssayIssue[] = [];
  const cut = (s: string) => (s.length > 60 ? `${s.slice(0, 58)}…` : s);
  // 문체 혼용: 습니다체와 '~다'체가 섞이면 적은 쪽 문장을 짚는다 (한국어만)
  if (!en) {
    const polite = sents.filter((s) => POLITE.test(s));
    const plain = sents.filter((s) => PLAIN.test(s) && !POLITE.test(s));
    if (polite.length && plain.length) for (const s of (polite.length >= plain.length ? plain : polite).slice(0, 2)) issues.push({ kind: 'tone', quote: cut(s) });
  }
  // 긴 문장: 한국어 80자(공백 포함), 영어 35단어 넘게
  for (const s of sents) {
    const long = en ? s.split(/\s+/u).length > 35 : [...s].length > 80;
    if (long) issues.push({ kind: 'long', quote: cut(s), detail: String(en ? s.split(/\s+/u).length : [...s].length) });
  }
  // 반복 단어: 같은 말(조사 뗀 것)이 3번 넘게
  const count = new Map<string, number>();
  for (const w of text.split(/\s+/u)) { const k = stem(w); if (k.length >= 2 && !STOP.has(k) && !STOP.has(w)) count.set(k, (count.get(k) ?? 0) + 1); }
  const reps = [...count].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 3);
  // 한 항목으로 묶는다: "주문(3번), 조회(3번)", detail은 가장 많이 나온 횟수
  if (reps.length) issues.push({ kind: 'repeat', quote: reps.map(([w, n]) => (reps.length > 1 ? `${w}(${n})` : w)).join(', '), detail: String(reps[0]![1]) });
  // 상투어
  const low = text.toLowerCase();
  const cl = (en ? CLICHES_EN : CLICHES_KO).filter((c) => low.includes(c.toLowerCase())).slice(0, 5);
  if (cl.length) issues.push({ kind: 'cliche', quote: cl.join(', ') });
  // 흐린 끝맺음
  for (const s of sents.filter((s) => (en ? VAGUE_EN : VAGUE_KO).test(s)).slice(0, 3)) issues.push({ kind: 'vague', quote: cut(s) });
  // '저는' 반복: 저는·제가로 시작하는 문장이 3개 넘고 절반 가까이
  const self = sents.filter((s) => (en ? /^i\b/iu : /^(저는|제가|저의|저 역시)/u).test(s));
  if (self.length >= 3 && self.length / Math.max(1, sents.length) >= 0.4) issues.push({ kind: 'self', quote: en ? 'I …' : '저는 / 제가', detail: `${self.length}/${sents.length}` });
  // 블라인드 채용
  if (o.blind) for (const b of BLIND) {
    const s = sents.find((x) => b.re.test(x));
    if (s) issues.push({ kind: 'blind', quote: cut(s), detail: b.key });
  }
  return {
    counts: { withSpace: [...text].length, noSpace: [...text.replace(/\s/gu, '')].length, ...bytes(text) },
    type: essayQuestionType(o.question ?? ''),
    sentences: sents.length,
    issues,
  };
}

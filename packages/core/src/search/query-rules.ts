import type { ItemKind, Locale } from '../domain/types';

/** 언어별 검색어 규칙 묶음. 언어를 늘리려면 묶음 하나를 더한다 (11장) */
export type TimeUnit = 'day' | 'week' | 'month' | 'year';
export interface TimeRule {
  re: RegExp;
  /** 일치한 결과로 [시작 오프셋, 끝 오프셋] 단위를 정한다. offset 0 = 이번 단위 */
  resolve(m: RegExpMatchArray): { unit: TimeUnit; from: number; to: number } | { lastDays: number } | { month: number; year?: number } | { year: number };
}
export interface QueryRules {
  time: TimeRule[];
  kinds: { re: RegExp; kinds: ItemKind[] }[];
  stopwords: Set<string>;
  /** 낱말 끝에서 떼어낼 조사 (긴 것부터) */
  particles: string[];
}

const ko: QueryRules = {
  time: [
    { re: /오늘/u, resolve: () => ({ unit: 'day', from: 0, to: 0 }) },
    { re: /그저께|그제/u, resolve: () => ({ unit: 'day', from: -2, to: -2 }) },
    { re: /어제/u, resolve: () => ({ unit: 'day', from: -1, to: -1 }) },
    { re: /이번\s*주|금주/u, resolve: () => ({ unit: 'week', from: 0, to: 0 }) },
    { re: /지난\s*주|저번\s*주/u, resolve: () => ({ unit: 'week', from: -1, to: -1 }) },
    { re: /이번\s*달|이달/u, resolve: () => ({ unit: 'month', from: 0, to: 0 }) },
    { re: /지난\s*달|저번\s*달/u, resolve: () => ({ unit: 'month', from: -1, to: -1 }) },
    { re: /올해|금년/u, resolve: () => ({ unit: 'year', from: 0, to: 0 }) },
    { re: /작년|지난\s*해/u, resolve: () => ({ unit: 'year', from: -1, to: -1 }) },
    { re: /(?:최근|지난)\s*(\d{1,3})\s*일/u, resolve: (m) => ({ lastDays: Number(m[1]) }) },
    { re: /(\d{1,3})\s*일\s*전/u, resolve: (m) => ({ unit: 'day', from: -Number(m[1]), to: -Number(m[1]) }) },
    { re: /(\d{4})\s*년\s*(\d{1,2})\s*월/u, resolve: (m) => ({ month: Number(m[2]), year: Number(m[1]) }) },
    { re: /(\d{4})\s*년/u, resolve: (m) => ({ year: Number(m[1]) }) },
    { re: /(\d{1,2})\s*월/u, resolve: (m) => ({ month: Number(m[1]) }) },
  ],
  // 내용에도 흔히 쓰는 말(표·발표·대화·기사·웹)은 종류로 보지 않는다 (Day 57)
  kinds: [
    { re: /^(pdf|피디에프)$/iu, kinds: ['pdf'] },
    { re: /^(한글|hwp|한글파일)$/iu, kinds: ['hwp'] },
    { re: /^(워드|docx?|문서)$/iu, kinds: ['doc', 'pdf', 'hwp'] },
    { re: /^(발표자료|ppt|pptx|슬라이드|피피티)$/iu, kinds: ['ppt'] },
    { re: /^(엑셀|xlsx?|스프레드시트)$/iu, kinds: ['xls'] },
    { re: /^(이미지|스크린샷|스샷|캡처|캡쳐|사진)$/u, kinds: ['img'] },
    { re: /^(링크|사이트|url)$/iu, kinds: ['url'] },
    { re: /^(카톡|채팅|카카오톡)$/u, kinds: ['chat'] },
    { re: /^(메일|이메일)$/u, kinds: ['mail'] },
    { re: /^(영상|동영상|유튜브)$/u, kinds: ['video'] },
  ],
  stopwords: new Set(['찾아줘', '찾아', '보여줘', '알려줘', '좀', '그', '저', '그거', '그것', '관련', '관련된', '자료', '파일', '내용', '있던', '있었던', '했던', '봤던', '받은', '받았던', '어디', '뭐', '무엇', '거', '것', '나', '내', '제', '때', '에', '쯤', '정도', '같은', '대한', '대해', '찾기', '검색',
    // 질문 모드의 말 (Day 41): 검색어에서는 뺀다
    '요약', '요약해', '요약해줘', '정리해', '정리해줘', '설명', '설명해', '설명해줘', '비교해', '비교해줘', '해줘', '해', '줘', '주세요', '해주세요', '줄래']),
  particles: ['에서는', '으로는', '이랑', '에서', '으로', '에게', '한테', '까지', '부터', '이나', '처럼', '보다', '하고', '을', '를', '이', '가', '은', '는', '에', '의', '로', '과', '와', '랑', '도', '만', '나'],
};

const en: QueryRules = {
  time: [
    { re: /\btoday\b/iu, resolve: () => ({ unit: 'day', from: 0, to: 0 }) },
    { re: /\byesterday\b/iu, resolve: () => ({ unit: 'day', from: -1, to: -1 }) },
    { re: /\bthis\s+week\b/iu, resolve: () => ({ unit: 'week', from: 0, to: 0 }) },
    { re: /\blast\s+week\b/iu, resolve: () => ({ unit: 'week', from: -1, to: -1 }) },
    { re: /\bthis\s+month\b/iu, resolve: () => ({ unit: 'month', from: 0, to: 0 }) },
    { re: /\blast\s+month\b/iu, resolve: () => ({ unit: 'month', from: -1, to: -1 }) },
    { re: /\bthis\s+year\b/iu, resolve: () => ({ unit: 'year', from: 0, to: 0 }) },
    { re: /\blast\s+year\b/iu, resolve: () => ({ unit: 'year', from: -1, to: -1 }) },
    { re: /\b(?:last|past)\s+(\d{1,3})\s+days?\b/iu, resolve: (m) => ({ lastDays: Number(m[1]) }) },
    { re: /\b(\d{1,3})\s+days?\s+ago\b/iu, resolve: (m) => ({ unit: 'day', from: -Number(m[1]), to: -Number(m[1]) }) },
    { re: /\bin\s+(19\d{2}|20\d{2})\b/iu, resolve: (m) => ({ year: Number(m[1]) }) },
    { re: /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/iu, resolve: (m) => ({ month: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'].indexOf((m[1] ?? '').toLowerCase()) + 1 }) },
  ],
  // 내용에도 흔히 쓰는 말(message·page·word·sheet·article·web·document)은 종류로 보지 않는다 (Day 57 E2E:
  // "Does a UDP socket keep message boundaries?"가 대화만 찾아 0건이 됐다)
  kinds: [
    { re: /^pdfs?$/iu, kinds: ['pdf'] },
    { re: /^hwp$/iu, kinds: ['hwp'] },
    { re: /^(docs?|docx)$/iu, kinds: ['doc', 'pdf', 'hwp'] },
    { re: /^(slides?|ppt|pptx|presentations?)$/iu, kinds: ['ppt'] },
    { re: /^(excel|xlsx?|spreadsheets?)$/iu, kinds: ['xls'] },
    { re: /^(images?|screenshots?|photos?|pictures?)$/iu, kinds: ['img'] },
    { re: /^(links?|urls?|bookmarks?)$/iu, kinds: ['url'] },
    { re: /^(chats?|kakao|kakaotalk)$/iu, kinds: ['chat'] },
    { re: /^(emails?|mails?)$/iu, kinds: ['mail'] },
    { re: /^(videos?|youtube)$/iu, kinds: ['video'] },
  ],
  stopwords: new Set(['find', 'show', 'me', 'my', 'the', 'a', 'an', 'about', 'on', 'of', 'for', 'to', 'in', 'from', 'with', 'that', 'this', 'what', 'where', 'which', 'file', 'files', 'stuff', 'thing', 'things', 'i', 'saw', 'had', 'got', 'please', 'search', 'related', 'notes', 'is', 'was', 'were', 'and', 'or',
    'summarize', 'summarise', 'summary', 'explain', 'sum', 'up', 'compare', 'how', 'why', 'are', 'do', 'does', 'did', 'short']),
  particles: [],
};

export const QUERY_RULES: Partial<Record<Locale, QueryRules>> = { ko, en };

/**
 * 질문 모드 (Day 41): "요약해줘·정리해줘·설명해줘", "summarize·explain·sum up"이면
 * 검색 결과와 함께 요약 답변을 바로 만든다. 그냥 찾는 말("찾아줘")은 해당하지 않는다.
 */
const ASK_KO = /(요약|정리|설명|비교)\s*(해\s*줘|해\s*주세요|해\s*줄래|해\s*봐|하면|좀)?\s*[?？.!~]*$/u;
const ASK_EN = /^\s*(summari[sz]e|explain|sum\s+up|compare|what\s+(is|are|was|were)|how\s+(do|does|did|to)|why)\b|\b(summary|summari[sz]e|in\s+short)\s*[?.!]*$/iu;
export function wantsAnswer(raw: string): boolean {
  const q = raw.trim();
  return q.length >= 4 && (ASK_KO.test(q) || ASK_EN.test(q));
}

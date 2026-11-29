/** LLM 출력 검증 (core는 zod를 모르므로 손으로 검사한다). 틀리면 null */
export interface ClassifyOutput {
  title: string;
  summaryShort: string;
  summaryLong: string;
  docType: string;
  category: string;
  tags: string[];
  docDate: string | null;
  entities: string[];
}
export interface AnswerOutput {
  answer: string;
  citations: number[];
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/u);
  const s = fenced?.[1] ?? text;
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(s.slice(start, end + 1)); } catch { return null; }
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\p{Cc}/gu, (c) => (c === '\n' || c === '\t' ? c : '')).trim().slice(0, max) : null);
const strArr = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter((x): x is string => !!x).slice(0, n) : null);

export function parseClassifyOutput(text: string): ClassifyOutput | null {
  const o = extractJson(text) as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  const title = str(o.title, 120);
  const category = str(o.category, 61);
  if (!title || !category) return null;
  const d = o.doc_date;
  const docDate = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(d) ? d : null;
  return {
    title,
    summaryShort: str(o.summary_short, 300) ?? '',
    summaryLong: str(o.summary_long, 1500) ?? '',
    docType: str(o.doc_type, 30) ?? 'other',
    category,
    tags: [...new Set(strArr(o.tags, 8, 30) ?? [])],
    docDate,
    entities: strArr(o.entities, 5, 60) ?? [],
  };
}

export function parseAnswerOutput(text: string, sourceCount: number): AnswerOutput | null {
  const o = extractJson(text) as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  const answer = str(o.answer, 4000);
  if (!answer) return null;
  const fromField = Array.isArray(o.citations) ? o.citations.filter((n): n is number => Number.isInteger(n)) : [];
  const fromText = [...answer.matchAll(/\[(\d{1,2})\]/gu)].map((m) => Number(m[1]));
  const citations = [...new Set([...fromField, ...fromText])].filter((n) => n >= 1 && n <= sourceCount).sort((a, b) => a - b);
  return { answer, citations };
}

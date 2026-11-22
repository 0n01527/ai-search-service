import type { ItemKind, Locale } from '../domain/types';
import type { ClassifyOutput } from './outputs';

const KIND_CATEGORY: Record<Locale, Record<ItemKind, string>> = {
  ko: { pdf: '문서', doc: '문서', hwp: '문서', ppt: '발표자료', xls: '표', text: '메모', img: '이미지', url: '링크', chat: '대화', mail: '메일', video: '영상' },
  en: { pdf: 'Documents', doc: 'Documents', hwp: 'Documents', ppt: 'Slides', xls: 'Sheets', text: 'Notes', img: 'Images', url: 'Links', chat: 'Chats', mail: 'Mail', video: 'Videos' },
};
const STOP = new Set(['그리고', '하지만', '그러나', '이것', '저것', '있다', '없다', '한다', '했다', '된다', 'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'was', 'have']);

/** AI 없이 파일 이름·종류·자주 나온 낱말로 임시 정리 (저하 2단계) */
export function classifyByRules(a: { fileName: string; kind: ItemKind; text: string; locale: Locale }): ClassifyOutput {
  const title = a.fileName.replace(/\.[a-z0-9]{1,5}$/iu, '').replace(/[_]+/gu, ' ').trim().slice(0, 120) || a.text.trim().split('\n')[0]?.slice(0, 60) || 'untitled';
  const freq = new Map<string, number>();
  for (const w of a.text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []) {
    if (STOP.has(w) || /^\d+$/u.test(w)) continue;
    freq.set(w, (freq.get(w) ?? 0) + 1);
  }
  const tags = [...freq.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 5).map(([w]) => w);
  const firstLine = a.text.replace(/\s+/gu, ' ').trim().slice(0, 120);
  const date = a.fileName.match(/(20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])/u);
  return {
    title,
    summaryShort: firstLine,
    summaryLong: '',
    docType: a.locale === 'ko' ? '기타' : 'other',
    category: (KIND_CATEGORY[a.locale] ?? KIND_CATEGORY.en)[a.kind],
    tags,
    docDate: date ? `${date[1]}-${date[2]}-${date[3]}` : null,
    entities: [],
  };
}

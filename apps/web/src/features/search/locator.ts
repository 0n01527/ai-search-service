import type { IntlShape } from 'react-intl';

/** 근거 위치를 사람이 읽는 말로: p.7 · 슬라이드 3 · 「제목」 */
export function formatLocator(intl: IntlShape, l: { page?: number; slide?: number; sheet?: string; row?: number; section?: string; time?: string }): string {
  const parts: string[] = [];
  if (l.page !== undefined) parts.push(intl.formatMessage({ id: 'loc.page' }, { n: l.page }));
  if (l.slide !== undefined) parts.push(intl.formatMessage({ id: 'loc.slide' }, { n: l.slide }));
  if (l.sheet) parts.push(intl.formatMessage({ id: 'loc.sheet' }, { name: l.sheet, row: l.row ?? 0 }));
  if (l.time) parts.push(l.time);
  if (l.section) parts.push(intl.formatMessage({ id: 'loc.section' }, { name: l.section }));
  return parts.join(' · ');
}

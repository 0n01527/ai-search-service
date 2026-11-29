import type { IntlShape } from 'react-intl';

/** 근거 위치를 사람이 읽는 말로: p.7 · 슬라이드 3 · 「제목」 */
export function formatLocator(intl: IntlShape, l: { page?: number; slide?: number; sheet?: string; row?: number; section?: string; time?: string }): string {
  const parts: string[] = [];
  if (l.page !== undefined) parts.push(intl.formatMessage({ id: 'loc.page' }, { n: l.page }));
  if (l.slide !== undefined) parts.push(intl.formatMessage({ id: 'loc.slide' }, { n: l.slide }));
  if (l.sheet) parts.push(intl.formatMessage({ id: 'loc.sheet' }, { name: l.sheet, row: l.row ?? 0 }));
  // 영상 자막은 "자막 03:12", 대화는 날짜까지 붙은 시각 그대로
  if (l.time) parts.push(/^\d{1,2}:\d{2}(:\d{2})?$/u.test(l.time) ? intl.formatMessage({ id: 'loc.caption' }, { time: l.time }) : l.time);
  // 대화·메일은 "언제 · 누가" (따옴표 없이)
  if (l.section) parts.push(l.time ? l.section : intl.formatMessage({ id: 'loc.section' }, { name: l.section }));
  return parts.join(' · ');
}

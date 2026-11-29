import ko from '../locales/ko.json';
import en from '../locales/en.json';

/** 언어를 늘리려면 locales/<언어>.json을 만들고 여기에 더한다 (11장) */
export const SUPPORTED_LOCALES = ['ko', 'en'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: SupportedLocale = 'ko';
export const FALLBACK_LOCALE: SupportedLocale = 'en';

export const CATALOGS: Record<SupportedLocale, Record<string, string>> = { ko, en };

export const isSupported = (l: string | null | undefined): l is SupportedLocale => !!l && (SUPPORTED_LOCALES as readonly string[]).includes(l);

/** 계정 설정 → 이 기기에 저장한 값 → 브라우저 언어 → 한국어 */
export function pickLocale(a: { account?: string | null; stored?: string | null; navigator?: readonly string[] }): SupportedLocale {
  if (isSupported(a.account)) return a.account;
  if (isSupported(a.stored)) return a.stored;
  for (const n of a.navigator ?? []) {
    const base = n.toLowerCase().split('-')[0];
    if (isSupported(base)) return base;
  }
  return DEFAULT_LOCALE;
}

/** 키가 없으면 영어로, 그래도 없으면 키 자체 (빠진 번역이 눈에 띄게) */
export function messagesFor(locale: SupportedLocale): Record<string, string> {
  return { ...CATALOGS[FALLBACK_LOCALE], ...CATALOGS[locale] };
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'react-intl';
import { DEFAULT_LOCALE, messagesFor, pickLocale } from '@dmi/i18n';
import type { SupportedLocale } from '@dmi/i18n';

const STORE_KEY = 'dmi.locale';
const readStored = () => { try { return localStorage.getItem(STORE_KEY); } catch { return null; } };

const Ctx = createContext<{ locale: SupportedLocale; setLocale: (l: SupportedLocale) => void }>({ locale: DEFAULT_LOCALE, setLocale: () => {} });
export const useLocale = () => useContext(Ctx);

export function I18n({ children, account, initial }: { children: ReactNode; account?: string | null; initial?: SupportedLocale }) {
  const [chosen, setChosen] = useState<SupportedLocale>(() => initial ?? pickLocale({ stored: readStored(), navigator: typeof navigator === 'undefined' ? [] : navigator.languages }));
  // 로그인하면 계정 언어가 이긴다
  const locale = account ? pickLocale({ account, stored: chosen }) : chosen;
  const setLocale = useCallback((l: SupportedLocale) => {
    setChosen(l);
    try { localStorage.setItem(STORE_KEY, l); } catch { /* 저장 못 해도 동작 */ }
  }, []);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const messages = useMemo(() => messagesFor(locale), [locale]);
  return (
    <Ctx.Provider value={{ locale, setLocale }}>
      <IntlProvider locale={locale} messages={messages} defaultLocale="en" onError={() => {}}>{children}</IntlProvider>
    </Ctx.Provider>
  );
}

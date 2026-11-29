import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'react-intl';
import { DEFAULT_LOCALE, messagesFor, pickLocale, pseudoCatalog } from '@dmi/i18n';
import type { SupportedLocale } from '@dmi/i18n';

const STORE_KEY = 'dmi.locale';
const readStored = () => { try { return localStorage.getItem(STORE_KEY); } catch { return null; } };

/** 가짜 언어(넘침 점검용, Day 51): 주소에 ?pseudo=1 → 켜짐(이 기기에 기억), ?pseudo=0 → 꺼짐 */
function pseudoOn(): boolean {
  try {
    const q = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('pseudo');
    if (q === '1') localStorage.setItem('dmi.pseudo', '1');
    if (q === '0') localStorage.removeItem('dmi.pseudo');
    return localStorage.getItem('dmi.pseudo') === '1';
  } catch { return false; }
}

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
  const [pseudo] = useState(pseudoOn);
  useEffect(() => { document.documentElement.lang = pseudo ? 'en-XA' : locale; }, [locale, pseudo]);
  const messages = useMemo(() => (pseudo ? pseudoCatalog(messagesFor('en')) : messagesFor(locale)), [locale, pseudo]);
  return (
    <Ctx.Provider value={{ locale, setLocale }}>
      <IntlProvider locale={pseudo ? 'en' : locale} messages={messages} defaultLocale="en" onError={() => {}}>{children}</IntlProvider>
    </Ctx.Provider>
  );
}

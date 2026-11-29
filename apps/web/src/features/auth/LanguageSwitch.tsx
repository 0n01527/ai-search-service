import { FormattedMessage } from 'react-intl';
import { SUPPORTED_LOCALES } from '@dmi/i18n';
import { useLocale } from '../../i18n/I18n';

export function LanguageSwitch() {
  const { locale, setLocale } = useLocale();
  return (
    <div className="lang-switch" role="group" aria-label="Language">
      {SUPPORTED_LOCALES.map((l) => (
        <button key={l} type="button" aria-pressed={l === locale} onClick={() => setLocale(l)} lang={l}>
          <FormattedMessage id={`lang.${l}`} />
        </button>
      ))}
    </div>
  );
}

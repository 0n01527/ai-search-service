import { FormattedMessage } from 'react-intl';
import { Link } from 'react-router';
import { useMe, useAuthActions } from '../auth/session';
import { AdminBox } from './AdminBox';
import { AiBox } from './AiBox';
import { QueueBox } from './QueueBox';
import { ShareBox } from './ShareBox';
import { UsageBox } from './UsageBox';
import { SUPPORTED_LOCALES } from '@dmi/i18n';
import type { SupportedLocale } from '@dmi/i18n';
import { useLocale } from '../../i18n/I18n';

/** 설정 · 사용량. 사용량·대기열·공유 상자는 뒤 Day에서 채운다 */
export function SettingsPage() {
  const me = useMe();
  const { patchMe } = useAuthActions();
  const { setLocale } = useLocale();
  const u = me.data;
  if (!u) return null;
  const change = (l: SupportedLocale) => { setLocale(l); patchMe.mutate({ locale: l }); };
  return (
    <div className="page">
      <h1><FormattedMessage id="nav.settings" /></h1>
      <div className="settings">
        <div className="box">
          <h3><FormattedMessage id="settings.account" /></h3>
          <p style={{ margin: '0 0 10px' }}><b>{u.displayName}</b> <span className="muted">{u.email}</span></p>
          <p style={{ margin: '0 0 10px' }}><Link to="/trash"><FormattedMessage id="trash.title" /></Link></p>
          <div className="field">
            <label htmlFor="locale"><FormattedMessage id="auth.language" /></label>
            <select id="locale" value={u.locale} onChange={(e) => change(e.target.value as SupportedLocale)}>
              {SUPPORTED_LOCALES.map((l) => <option key={l} value={l} lang={l}>{l === 'ko' ? '한국어' : 'English'}</option>)}
            </select>
          </div>
        </div>
        <AiBox />
        <UsageBox />
        <QueueBox />
        <ShareBox />
        {u.role === 'owner' && <AdminBox />}
      </div>
    </div>
  );
}

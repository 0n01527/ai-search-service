import { useState } from 'react';
import type { FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useNavigate, useSearchParams } from 'react-router';
import { useAuthActions } from './session';
import { useErrorText } from '../../i18n/errors';
import { useLocale } from '../../i18n/I18n';
import { LanguageSwitch } from './LanguageSwitch';

/** 로그인·초대 가입 화면 (프로토타입 #auth) */
export function AuthPage() {
  const intl = useIntl();
  const { locale } = useLocale();
  const nav = useNavigate();
  const [params] = useSearchParams();
  // 로그인 뒤 돌아갈 곳 (공유 링크 등). 같은 사이트 안 경로만 받는다 (열린 리디렉션 막기)
  const next = (() => { const n = params.get('next') ?? ''; return /^\/(?![/\\])/u.test(n) ? n : null; })();
  const errText = useErrorText();
  const { login, signup } = useAuthActions();
  const [mode, setMode] = useState<'login' | 'signup'>(() => (new URLSearchParams(location.search).get('invite') ? 'signup' : 'login'));
  const [invite, setInvite] = useState(() => new URLSearchParams(location.search).get('invite') ?? '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const busy = login.isPending || signup.isPending;
  const error = mode === 'login' ? login.error : signup.error;

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      if (mode === 'login') {
        await login.mutateAsync({ email, password });
        nav(next ?? '/', { replace: true });
      } else {
        await signup.mutateAsync({ code: invite, email, password, displayName, locale });
        nav('/welcome', { replace: true });
      }
    } catch { /* 오류는 아래에 그린다 */ }
  }

  const tab = (m: 'login' | 'signup') => (
    <button type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); login.reset(); signup.reset(); }}>
      <FormattedMessage id={`auth.tab.${m}`} />
    </button>
  );

  return (
    <section className="auth view on">
      <div className="auth-art" aria-hidden="true">
        <h2><FormattedMessage id="auth.art.title" /></h2>
        <p><FormattedMessage id="auth.art.body" /></p>
      </div>
      <div className="auth-form">
        <form onSubmit={submit} noValidate>
          <h1><FormattedMessage id="app.name" /></h1>
          <p className="muted" style={{ margin: '0 0 18px' }}><FormattedMessage id="auth.lead" /></p>
          <div className="tabs" role="tablist">{tab('login')}{tab('signup')}</div>
          {mode === 'signup' && (
            <>
              <div className="field">
                <label htmlFor="invite"><FormattedMessage id="auth.invite" /></label>
                <input id="invite" value={invite} onChange={(e) => setInvite(e.target.value)} placeholder={intl.formatMessage({ id: 'auth.invite.placeholder' })} autoComplete="off" required />
              </div>
              <div className="field">
                <label htmlFor="displayName"><FormattedMessage id="auth.displayName" /></label>
                <input id="displayName" value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" maxLength={40} />
              </div>
            </>
          )}
          <div className="field">
            <label htmlFor="email"><FormattedMessage id="auth.email" /></label>
            <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
          </div>
          <div className="field">
            <label htmlFor="pw"><FormattedMessage id="auth.password" /></label>
            <input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={8} />
          </div>
          <p className="err" role="alert">{error ? errText(error) : ''}</p>
          <button className="btn primary" disabled={busy}>
            <FormattedMessage id={busy ? 'auth.working' : `auth.submit.${mode}`} />
          </button>
          <p className="muted" style={{ fontSize: 12.5, marginTop: 14 }}><FormattedMessage id="auth.help" /></p>
          <LanguageSwitch />
        </form>
      </div>
    </section>
  );
}

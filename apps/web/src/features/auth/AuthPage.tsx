import { useState } from 'react';
import type { FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useNavigate, useSearchParams } from 'react-router';
import { useAuthActions } from './session';
import { useErrorText } from '../../i18n/errors';
import { LanguageSwitch } from './LanguageSwitch';
import { Mascot } from '../../ui/Mascot';

/** 로그인 화면: 내 계정 하나 (나만 쓰는 서비스) */
export function AuthPage() {
  const nav = useNavigate();
  const intl = useIntl();
  const [params] = useSearchParams();
  // 로그인 뒤 돌아갈 곳. 같은 사이트 안 경로만 받는다 (열린 리디렉션 막기)
  const next = (() => { const n = params.get('next') ?? ''; return /^\/(?![/\\])/u.test(n) ? n : null; })();
  const errText = useErrorText();
  const { login } = useAuthActions();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const busy = login.isPending;
  const error = login.error;

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await login.mutateAsync({ email, password });
      nav(next ?? '/', { replace: true });
    } catch { /* 오류는 아래에 그린다 */ }
  }

  return (
    <section className="auth view on">
      <div className="auth-art" aria-hidden="true">
        <h2><FormattedMessage id="auth.art.title" /></h2>
        <p><FormattedMessage id="auth.art.body" /></p>
        <Mascot mood="idle" size={150} say={intl.formatMessage({ id: 'dokuri.say.hello' })} />
      </div>
      <div className="auth-form">
        <form onSubmit={submit} noValidate>
          <h1><FormattedMessage id="app.name" /></h1>
          <p className="muted" style={{ margin: '0 0 18px' }}><FormattedMessage id="auth.lead" /></p>
          <div className="field">
            <label htmlFor="email"><FormattedMessage id="auth.email" /></label>
            <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
          </div>
          <div className="field">
            <label htmlFor="pw"><FormattedMessage id="auth.password" /></label>
            <input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required minLength={8} />
          </div>
          <p className="err" role="alert">{error ? errText(error) : ''}</p>
          <button className="btn primary" disabled={busy}>
            <FormattedMessage id={busy ? 'auth.working' : 'auth.submit.login'} />
          </button>
          <p className="muted" style={{ fontSize: 12.5, marginTop: 14 }}><FormattedMessage id="auth.help" /></p>
          <LanguageSwitch />
        </form>
      </div>
    </section>
  );
}

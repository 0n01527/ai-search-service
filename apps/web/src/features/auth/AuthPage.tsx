import { useState } from 'react';
import type { FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useAuthActions } from './session';
import { useErrorText } from '../../i18n/errors';
import { LanguageSwitch } from './LanguageSwitch';
import { Mascot } from '../../ui/Mascot';
import { FolderHop, HOP_MS } from '../landing/FolderHop';
import { reducedMotion } from '../landing/motion';

/** 시연판(서버 없음)의 가상 계정: 로그인 화면부터 보여 주되 칸을 채워 둔다 */
const DEMO = import.meta.env.VITE_DEMO === '1';
const DEMO_LOGIN = { email: 'doyun@hoseo.ac.kr', password: 'password1' };

/** 로그인 화면: 내 계정 하나 (나만 쓰는 서비스) */
export function AuthPage() {
  const nav = useNavigate();
  const intl = useIntl();
  const [params] = useSearchParams();
  // 로그인 뒤 돌아갈 곳. 같은 사이트 안 경로만 받는다 (열린 리디렉션 막기)
  const next = (() => { const n = params.get('next') ?? ''; return /^\/(?![/\\])/u.test(n) ? n : null; })();
  const errText = useErrorText();
  const { login } = useAuthActions();
  const [email, setEmail] = useState(DEMO ? DEMO_LOGIN.email : '');
  const [password, setPassword] = useState(DEMO ? DEMO_LOGIN.password : '');
  const [hop, setHop] = useState(false);
  const busy = login.isPending || hop;
  const error = login.error;

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await login.mutateAsync({ email, password });
      const to = next ?? '/';
      // 도큐리가 자료 폴더로 폴짝 뛰어든 뒤 들어간다 (움직임 줄이기면 바로)
      if (reducedMotion()) { nav(to, { replace: true }); return; }
      setHop(true);
      window.setTimeout(() => nav(to, { replace: true }), HOP_MS);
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
          <p className="muted" style={{ fontSize: 12.5, marginTop: 14 }}><FormattedMessage id={DEMO ? 'auth.demo' : 'auth.help'} /></p>
          <LanguageSwitch />
          <p style={{ marginTop: 18 }}><Link to="/welcome" className="muted"><FormattedMessage id="landing.back" /></Link></p>
        </form>
      </div>
      {hop && <FolderHop />}
    </section>
  );
}

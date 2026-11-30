import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link } from 'react-router';
import { SUPPORTED_LOCALES } from '@dmi/i18n';
import type { SupportedLocale } from '@dmi/i18n';
import { useContainer } from '../../providers';
import { useLocale } from '../../i18n/I18n';
import { useErrorText } from '../../i18n/errors';
import { useToast } from '../../ui/Toast';
import { useAuthActions, useMe } from '../auth/session';

/** 계정: 이름·언어, 비밀번호 바꾸기 (계정은 하나라 탈퇴는 없다) */
export function AccountBox() {
  const me = useMe();
  const { patchMe } = useAuthActions();
  const { setLocale } = useLocale();
  const u = me.data;
  if (!u) return null;
  const change = (l: SupportedLocale) => { setLocale(l); patchMe.mutate({ locale: l }); };
  return (
    <div className="box account">
      <h3><FormattedMessage id="settings.account" /></h3>
      <p style={{ margin: '0 0 10px' }}><b>{u.displayName}</b> <span className="muted">{u.email}</span></p>
      <p style={{ margin: '0 0 10px' }}><Link to="/trash"><FormattedMessage id="trash.title" /></Link></p>
      <div className="field">
        <label htmlFor="locale"><FormattedMessage id="auth.language" /></label>
        <select id="locale" value={u.locale} onChange={(e) => change(e.target.value as SupportedLocale)}>
          {SUPPORTED_LOCALES.map((l) => <option key={l} value={l} lang={l}>{l === 'ko' ? '한국어' : 'English'}</option>)}
        </select>
      </div>
      <PasswordForm />
    </div>
  );
}

function PasswordForm() {
  const { api } = useContainer();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const save = useMutation({
    mutationFn: () => api.changePassword(cur, next),
    onSuccess: () => { setCur(''); setNext(''); setAgain(''); setOpen(false); toast(intl.formatMessage({ id: 'account.password.saved' }), 'done'); },
  });
  const mismatch = again.length > 0 && next !== again;
  const submit = (e: FormEvent) => { e.preventDefault(); if (cur && next.length >= 8 && next === again && !save.isPending) save.mutate(); };
  if (!open) return <p style={{ margin: '12px 0 0' }}><button type="button" className="btn" onClick={() => setOpen(true)}><FormattedMessage id="account.password.change" /></button></p>;
  return (
    <form className="account-form" onSubmit={submit} aria-labelledby="pw-title">
      <h4 id="pw-title"><FormattedMessage id="account.password.change" /></h4>
      <div className="field">
        <label htmlFor="pw-cur"><FormattedMessage id="account.password.current" /></label>
        <input id="pw-cur" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="pw-next"><FormattedMessage id="account.password.next" /></label>
        <input id="pw-next" type="password" autoComplete="new-password" minLength={8} maxLength={200} value={next} onChange={(e) => setNext(e.target.value)} aria-describedby="pw-hint" />
        <small id="pw-hint" className="muted"><FormattedMessage id="account.password.hint" /></small>
      </div>
      <div className="field">
        <label htmlFor="pw-again"><FormattedMessage id="account.password.again" /></label>
        <input id="pw-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} aria-invalid={mismatch || undefined} aria-describedby={mismatch ? 'pw-mismatch' : undefined} />
        {mismatch && <small id="pw-mismatch" className="err"><FormattedMessage id="account.password.mismatch" /></small>}
      </div>
      {save.isError && <p className="err" role="alert">{errText(save.error)}</p>}
      <div className="row" style={{ gap: 8 }}>
        <button className="btn primary" disabled={!cur || next.length < 8 || next !== again || save.isPending}><FormattedMessage id="account.password.save" /></button>
        <button type="button" className="btn ghost" onClick={() => { setOpen(false); save.reset(); }}><FormattedMessage id="common.cancel" /></button>
      </div>
    </form>
  );
}

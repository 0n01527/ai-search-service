import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useNavigate } from 'react-router';
import { SUPPORTED_LOCALES } from '@dmi/i18n';
import type { SupportedLocale } from '@dmi/i18n';
import { useContainer } from '../../providers';
import { useLocale } from '../../i18n/I18n';
import { useErrorText } from '../../i18n/errors';
import { useToast } from '../../ui/Toast';
import { Modal } from '../../ui/Modal';
import { useAuthActions, useMe } from '../auth/session';

/** 계정: 이름·언어, 비밀번호 바꾸기, 탈퇴 (FR-37) */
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
      {u.role === 'owner'
        ? <p className="muted small"><FormattedMessage id="account.ownerCannotLeave" /></p>
        : <LeaveButton email={u.email} />}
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
    onSuccess: () => { setCur(''); setNext(''); setAgain(''); setOpen(false); toast(intl.formatMessage({ id: 'account.password.saved' })); },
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

function LeaveButton({ email }: { email: string }) {
  const { api } = useContainer();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [pw, setPw] = useState('');
  const leave = useMutation({
    mutationFn: () => api.deleteAccount({ password: pw, email: typed }),
    onSuccess: () => {
      setOpen(false);
      qc.clear();
      qc.setQueryData(['me'], null);
      toast(intl.formatMessage({ id: 'account.leave.done' }));
      void nav('/login', { replace: true });
    },
  });
  const matches = typed.trim().toLowerCase() === email.toLowerCase();
  const submit = (e: FormEvent) => { e.preventDefault(); if (matches && pw && !leave.isPending) leave.mutate(); };
  const close = () => { setOpen(false); setTyped(''); setPw(''); leave.reset(); };
  return (
    <>
      <p style={{ margin: '12px 0 0' }}><button type="button" className="btn danger" onClick={() => setOpen(true)}><FormattedMessage id="account.leave" /></button></p>
      <Modal open={open} title={intl.formatMessage({ id: 'account.leave.title' })} onClose={close}>
        <form onSubmit={submit} className="account-form">
          <p style={{ margin: '0 0 6px' }}><FormattedMessage id="account.leave.what" /></p>
          <ul className="leave-list">
            <li><FormattedMessage id="account.leave.items" /></li>
            <li><FormattedMessage id="account.leave.shares" /></li>
            <li><FormattedMessage id="account.leave.comments" /></li>
          </ul>
          <p className="err" style={{ margin: '0 0 10px' }}><b><FormattedMessage id="account.leave.undo" /></b></p>
          <div className="field">
            <label htmlFor="leave-email"><FormattedMessage id="account.leave.typeEmail" values={{ email }} /></label>
            <input id="leave-email" type="email" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="leave-pw"><FormattedMessage id="auth.password" /></label>
            <input id="leave-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </div>
          {leave.isError && <p className="err" role="alert">{errText(leave.error)}</p>}
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn ghost" onClick={close}><FormattedMessage id="common.cancel" /></button>
            <button className="btn danger-fill" disabled={!matches || !pw || leave.isPending}><FormattedMessage id="account.leave.confirm" /></button>
          </div>
        </form>
      </Modal>
    </>
  );
}

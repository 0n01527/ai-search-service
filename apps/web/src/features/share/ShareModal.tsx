import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import type { CreateShareBody, ShareDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { Modal } from '../../ui/Modal';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';

/** 사이트 주소를 붙인 공유 링크 */
export const shareUrl = (s: Pick<ShareDto, 'path'>) => `${location.origin}${s.path}`;

/** 링크 복사: 클립보드가 막혀 있으면 입력칸을 골라 둬서 직접 복사하게 */
export async function copyShare(url: string, fallback?: HTMLInputElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    fallback?.focus();
    fallback?.select();
    return false;
  }
}

/**
 * 공유 링크 만들기 (FR-26): 받는 사람(지정한 회원 / 링크가 있는 누구나 읽기), 만료(7일·30일·없음).
 * 만든 뒤에는 같은 창에서 링크를 복사한다.
 */
export function ShareModal({ open, onClose, scope, targetId, label }: { open: boolean; onClose: () => void; scope: CreateShareBody['scope']; targetId: string; label: string }) {
  const { api } = useContainer();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const qc = useQueryClient();
  const [access, setAccess] = useState<CreateShareBody['access']>('link');
  const [emails, setEmails] = useState('');
  const [expires, setExpires] = useState<CreateShareBody['expires']>('7d');
  const [canUpload, setCanUpload] = useState(false);
  const [made, setMade] = useState<ShareDto | null>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const t = (id: string, v?: Record<string, string | number>) => intl.formatMessage({ id }, v);

  // 다시 열면 새로 시작
  useEffect(() => { if (open) { setMade(null); setAccess('link'); setEmails(''); setExpires('7d'); setCanUpload(false); create.reset(); } }, [open]); // 열릴 때만

  const create = useMutation({
    mutationFn: () => api.shares.create({ scope, targetId, access, expires, ...(scope === 'category' && canUpload ? { canUpload: true } : {}), ...(access === 'members' ? { emails: emails.split(/[\s,;]+/u).filter(Boolean) } : {}) }),
    onSuccess: (s) => { setMade(s); void qc.invalidateQueries({ queryKey: ['shares'] }); },
  });
  useEffect(() => { if (made) linkRef.current?.select(); }, [made]);

  const submit = (e: FormEvent) => { e.preventDefault(); if (!create.isPending) create.mutate(); };
  const copy = async () => { if (made && (await copyShare(shareUrl(made), linkRef.current))) toast(t('share.copied')); };

  return (
    <Modal open={open} title={t('share.title')} onClose={onClose}>
      <p className="muted" style={{ margin: 0 }}><FormattedMessage id={scope === 'category' ? 'share.what.category' : 'share.what.item'} values={{ name: label }} /></p>
      {!made ? (
        <form onSubmit={submit} style={{ marginTop: 14 }} noValidate>
          <div className="field">
            <label htmlFor="share-who"><FormattedMessage id="share.who" /></label>
            <select id="share-who" value={access} onChange={(e) => setAccess(e.target.value as CreateShareBody['access'])}>
              <option value="link">{t('share.who.link')}</option>
              <option value="members">{t('share.who.members')}</option>
            </select>
          </div>
          {access === 'members' && (
            <div className="field">
              <label htmlFor="share-emails"><FormattedMessage id="share.emails" /></label>
              <input id="share-emails" type="text" inputMode="email" autoComplete="off" value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="mina@hoseo.ac.kr, jun@hoseo.ac.kr" aria-describedby="share-emails-hint" />
              <small id="share-emails-hint" className="muted"><FormattedMessage id="share.emails.hint" /></small>
            </div>
          )}
          <div className="field">
            <label htmlFor="share-exp"><FormattedMessage id="share.expires" /></label>
            <select id="share-exp" value={expires} onChange={(e) => setExpires(e.target.value as CreateShareBody['expires'])}>
              <option value="7d">{t('share.expires.7d')}</option>
              <option value="30d">{t('share.expires.30d')}</option>
              <option value="never">{t('share.expires.never')}</option>
            </select>
          </div>
          {scope === 'category' && (
            <label className="check-row">
              <input type="checkbox" checked={canUpload} onChange={(e) => setCanUpload(e.target.checked)} />
              <span><FormattedMessage id="share.canUpload" /><small className="muted"><FormattedMessage id="share.canUpload.hint" /></small></span>
            </label>
          )}
          <p className="err" role="alert">{create.isError ? errText(create.error) : ''}</p>
          <p className="ai-note"><FormattedMessage id={access === 'link' ? 'share.note.link' : 'share.note.members'} /></p>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
            <button type="button" className="btn" onClick={onClose}><FormattedMessage id="common.close" /></button>
            <button type="submit" className="btn primary" disabled={create.isPending}><FormattedMessage id="share.create" /></button>
          </div>
        </form>
      ) : (
        <>
          <div className="linkbox">
            <label htmlFor="share-link" className="sr"><FormattedMessage id="share.link" /></label>
            <input id="share-link" ref={linkRef} readOnly value={shareUrl(made)} onFocus={(e) => e.currentTarget.select()} />
            <button className="btn primary" type="button" onClick={() => void copy()}><FormattedMessage id="share.copy" /></button>
          </div>
          <p className="muted" style={{ fontSize: 13.5, margin: 0 }}>
            {made.access === 'link' ? <FormattedMessage id="share.made.link" /> : <FormattedMessage id="share.made.members" values={{ names: made.recipients.map((r) => r.displayName).join(', ') }} />}
            {' · '}
            {made.expiresAt ? <FormattedMessage id="share.until" values={{ date: <FormattedDate value={made.expiresAt} month="short" day="numeric" /> }} /> : <FormattedMessage id="share.expires.never" />}
          </p>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
            <button type="button" className="btn" onClick={onClose}><FormattedMessage id="common.close" /></button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** 공유 버튼 + 모달 묶음 (결과 카드·상세·라이브러리에서 같이 쓴다) */
export function ShareButton({ scope, targetId, label, className = 'btn', stop }: { scope: CreateShareBody['scope']; targetId: string; label: string; className?: string; stop?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={(e) => { if (stop) e.stopPropagation(); setOpen(true); }}><FormattedMessage id="share.button" /></button>
      {open && (
        // 결과 카드 안에서 열려도 카드의 클릭·Enter로 번지지 않게 (Esc는 모달이 받아야 하므로 둔다)
        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }} role="presentation">
          <ShareModal open={open} onClose={() => setOpen(false)} scope={scope} targetId={targetId} label={label} />
        </div>
      )}
    </>
  );
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import type { ShareDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { copyShare, shareUrl } from '../share/ShareModal';

/** 설정의 공유 링크 표 (FR-26): 범위·받는 사람·만료·상태, 링크 복사·회수 */
export function ShareBox() {
  const { api } = useContainer();
  const qc = useQueryClient();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const shares = useQuery({ queryKey: ['shares'], queryFn: () => api.shares.list() });
  const revoke = useMutation({
    mutationFn: (id: string) => api.shares.revoke(id),
    onSuccess: () => { toast(intl.formatMessage({ id: 'share.revoked' })); void qc.invalidateQueries({ queryKey: ['shares'] }); },
    onError: (e) => toast(errText(e)),
  });
  // 회수·만료된 것은 아래로, 최근 것부터
  const rows = [...(shares.data ?? [])].sort((a, b) => Number(a.state !== 'active') - Number(b.state !== 'active') || b.createdAt - a.createdAt);
  const who = (s: ShareDto) => (s.access === 'link' ? intl.formatMessage({ id: 'share.who.linkShort' }) : s.recipients.length <= 2 ? s.recipients.map((r) => r.displayName).join(', ') : intl.formatMessage({ id: 'share.who.people' }, { first: s.recipients[0]!.displayName, n: s.recipients.length - 1 }));
  return (
    <div className="box share-box">
      <h3><FormattedMessage id="share.box.title" /></h3>
      {!rows.length ? (
        <p className="muted" style={{ margin: 0 }}><FormattedMessage id="share.box.empty" /></p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th><FormattedMessage id="share.col.scope" /></th><th><FormattedMessage id="share.col.who" /></th><th><FormattedMessage id="share.col.expires" /></th><th><span className="sr"><FormattedMessage id="share.col.actions" /></span></th></tr></thead>
            <tbody>
              {rows.slice(0, 30).map((s) => (
                <tr key={s.id} className={s.state === 'active' ? undefined : 'off'}>
                  <td style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={s.targetName ?? ''}>
                    <FormattedMessage id={`share.scope.${s.scope}`} />: {s.targetName ?? <FormattedMessage id="share.targetGone" />}
                  </td>
                  <td>{who(s)}</td>
                  <td>
                    {s.state === 'revoked' ? <FormattedMessage id="share.state.revoked" />
                      : s.state === 'expired' ? <FormattedMessage id="share.state.expired" />
                      : s.expiresAt ? <FormattedDate value={s.expiresAt} month="numeric" day="numeric" /> : <FormattedMessage id="share.expires.never" />}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {s.state === 'active' && (
                      <>
                        <button className="btn ghost sm" type="button" onClick={async () => { if (await copyShare(shareUrl(s))) toast(intl.formatMessage({ id: 'share.copied' })); }} aria-label={intl.formatMessage({ id: 'share.copyFor' }, { name: s.targetName ?? '' })}><FormattedMessage id="share.copy" /></button>
                        <button className="btn ghost sm danger" type="button" disabled={revoke.isPending} onClick={() => revoke.mutate(s.id)} aria-label={intl.formatMessage({ id: 'share.revokeFor' }, { name: s.targetName ?? '' })}><FormattedMessage id="share.revoke" /></button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import type { InviteDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { Modal } from '../../ui/Modal';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';

/** 회원·초대 코드 (관리자만, FR-34·36) */
export function AdminBox() {
  const { api } = useContainer();
  const qc = useQueryClient();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const t = (id: string, v?: Record<string, string | number>) => intl.formatMessage({ id }, v);
  const members = useQuery({ queryKey: ['admin', 'members'], queryFn: () => api.admin.members() });
  const invites = useQuery({ queryKey: ['admin', 'invites'], queryFn: () => api.admin.invites() });
  const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api.admin.settings() });
  const [fresh, setFresh] = useState<InviteDto | null>(null);
  const onError = (e: unknown) => toast(errText(e));

  const create = useMutation({ mutationFn: () => api.admin.createInvite(), onSuccess: (i) => { setFresh(i); void qc.invalidateQueries({ queryKey: ['admin', 'invites'] }); }, onError });
  const setStatus = useMutation({
    mutationFn: (a: { id: string; status: 'active' | 'suspended' }) => api.admin.setMemberStatus(a.id, a.status),
    onSuccess: (m) => { toast(t(m.status === 'suspended' ? 'admin.suspended' : 'admin.restored', { name: m.displayName })); void qc.invalidateQueries({ queryKey: ['admin', 'members'] }); },
    onError,
  });
  const patch = useMutation({ mutationFn: api.admin.patchSettings, onSuccess: (s) => qc.setQueryData(['admin', 'settings'], s), onError });

  const link = fresh ? `${location.origin}/login?invite=${fresh.code}` : '';
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); toast(t('admin.copied')); } catch { /* 복사 못 하면 직접 선택 */ } };

  return (
    <div className="box wide" id="adminBox">
      <h3><FormattedMessage id="admin.title" /> <span className="muted" style={{ fontWeight: 500 }}><FormattedMessage id="admin.onlyOwner" /></span></h3>
      <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={() => create.mutate()} disabled={create.isPending}><FormattedMessage id="admin.newInvite" /></button>
        <span className="muted" style={{ fontSize: 13 }}><FormattedMessage id="admin.limits" /></span>
        <span style={{ marginLeft: 'auto' }} />
        {settings.data && (
          <>
            <label className="row" style={{ fontSize: 14, gap: 6 }}>
              <input type="checkbox" role="switch" checked={settings.data.signupOpen} onChange={(e) => patch.mutate({ signupOpen: e.target.checked })} />
              <FormattedMessage id="admin.signupOpen" />
            </label>
            <label className="row" style={{ fontSize: 14, gap: 6 }}>
              <input type="checkbox" role="switch" checked={settings.data.aiEnabled} onChange={(e) => patch.mutate({ aiEnabled: e.target.checked })} />
              <FormattedMessage id="admin.aiEnabled" />
            </label>
          </>
        )}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th><FormattedMessage id="admin.col.member" /></th><th><FormattedMessage id="admin.col.joined" /></th><th><FormattedMessage id="admin.col.status" /></th><th className="num"><FormattedMessage id="admin.col.items" /></th><th className="num"><FormattedMessage id="admin.col.storage" /></th><th className="num"><FormattedMessage id="admin.col.aiToday" /></th><th /></tr></thead>
          <tbody>
            {members.data?.map((m) => (
              <tr key={m.id}>
                <td><b>{m.displayName}</b><br /><small className="muted">{m.email}</small></td>
                <td><FormattedDate value={m.createdAt} /></td>
                <td><FormattedMessage id={m.role === 'owner' ? 'shell.role.owner' : `admin.status.${m.status}`} /></td>
                <td className="num">{m.usage ? intl.formatNumber(m.usage.items) : '—'}</td>
                <td className="num">{m.usage ? `${intl.formatNumber(m.usage.bytes / 1048576, { maximumFractionDigits: 1 })} / ${intl.formatNumber(m.usage.storageCap / 1048576)}MB` : '—'}</td>
                <td className="num">{m.usage ? (m.usage.aiCallsCap === null ? intl.formatNumber(m.usage.aiCallsToday) : intl.formatMessage({ id: 'admin.aiToday' }, { n: m.usage.aiCallsToday, cap: m.usage.aiCallsCap })) : '—'}</td>
                <td style={{ textAlign: 'right' }}>
                  {m.role !== 'owner' && (
                    <button className="btn" onClick={() => setStatus.mutate({ id: m.id, status: m.status === 'active' ? 'suspended' : 'active' })}>
                      <FormattedMessage id={m.status === 'active' ? 'admin.suspend' : 'admin.restore'} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 style={{ marginTop: 18 }}><FormattedMessage id="admin.invites" /></h3>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th><FormattedMessage id="admin.col.code" /></th><th><FormattedMessage id="admin.col.expires" /></th><th><FormattedMessage id="admin.col.status" /></th></tr></thead>
          <tbody>
            {invites.data?.map((i) => (
              <tr key={i.code}>
                <td><span className="code">{i.code}</span></td>
                <td><FormattedDate value={i.expiresAt} month="short" day="numeric" hour="numeric" minute="2-digit" /></td>
                <td>{i.state === 'used' ? (i.usedByEmail ? t('admin.invite.usedBy', { email: i.usedByEmail }) : t('admin.invite.usedByGone')) : t(`admin.invite.${i.state}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal open={!!fresh} title={t('admin.inviteMade')} onClose={() => setFresh(null)}>
        <p className="muted" style={{ margin: '4px 0 0' }}><FormattedMessage id="admin.inviteHelp" /></p>
        <div className="linkbox"><input readOnly value={fresh?.code ?? ''} aria-label={t('admin.col.code')} onFocus={(e) => e.target.select()} /><button className="btn" onClick={() => void copy(fresh?.code ?? '')}><FormattedMessage id="admin.copyCode" /></button></div>
        <div className="linkbox"><input readOnly value={link} aria-label={t('admin.inviteLink')} onFocus={(e) => e.target.select()} /><button className="btn primary" onClick={() => void copy(link)}><FormattedMessage id="admin.copyLink" /></button></div>
      </Modal>
    </div>
  );
}

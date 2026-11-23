import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import { Link } from 'react-router';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { Thumb } from '../ingest/ItemRow';

/** 받은 자료함 (FR-27): 공유 링크로 받은 자료. 승인하면 처리 시작, 거절하면 지운다 */
export function InboxPage() {
  const { api } = useContainer();
  const qc = useQueryClient();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const list = useQuery({ queryKey: ['inbox'], queryFn: () => api.inbox.list() });
  const act = useMutation({
    mutationFn: ({ id, ok }: { id: string; ok: boolean }) => (ok ? api.inbox.approve(id) : api.inbox.reject(id)),
    onSuccess: (_r, v) => {
      toast(intl.formatMessage({ id: v.ok ? 'inbox.approved' : 'inbox.rejected' }));
      void qc.invalidateQueries({ queryKey: ['inbox'] });
      void qc.invalidateQueries({ queryKey: ['items'] });
    },
    onError: (e) => toast(errText(e)),
  });
  const rows = list.data ?? [];
  return (
    <div className="page">
      <a href="/library" className="back" onClick={(e) => { e.preventDefault(); history.back(); }}>← <FormattedMessage id="nav.library" /></a>
      <h1><FormattedMessage id="inbox.title" /></h1>
      <p className="muted" style={{ marginTop: 4 }}><FormattedMessage id="inbox.lead" /></p>
      {list.isError && <p className="err" role="alert">{errText(list.error)}</p>}
      {list.isSuccess && !rows.length && <div className="empty"><FormattedMessage id="inbox.empty" /></div>}
      <ul className="inbox-list">
        {rows.map((r) => (
          <li key={r.item.id}>
            <article className="item-row inbox-row" aria-labelledby={`ib-${r.item.id}`}>
              <Thumb kind={r.item.kind} name={r.item.fileName} />
              <div style={{ minWidth: 0 }}>
                <h3 id={`ib-${r.item.id}`}><Link to={`/items/${encodeURIComponent(r.item.id)}`}>{r.item.title}</Link></h3>
                <p className="muted">
                  <FormattedMessage id="inbox.from" values={{ name: r.guestName, share: r.shareTitle ?? '—' }} /> · <FormattedDate value={r.createdAt} month="short" day="numeric" hour="numeric" minute="2-digit" />
                </p>
                {r.note && <p className="inbox-note">“{r.note}”</p>}
                {r.filePending && <p className="muted" style={{ fontSize: 12.5 }}><FormattedMessage id="inbox.filePending" /></p>}
              </div>
              <div className="row">
                <button className="btn primary" disabled={act.isPending} onClick={() => act.mutate({ id: r.item.id, ok: true })} aria-label={intl.formatMessage({ id: 'inbox.approveFor' }, { title: r.item.title })}><FormattedMessage id="inbox.approve" /></button>
                <button className="btn ghost danger" disabled={act.isPending} onClick={() => act.mutate({ id: r.item.id, ok: false })} aria-label={intl.formatMessage({ id: 'inbox.rejectFor' }, { title: r.item.title })}><FormattedMessage id="inbox.reject" /></button>
              </div>
            </article>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 라이브러리 머리의 받은 자료함 링크 (와 있는 개수) */
export function InboxLink() {
  const { api } = useContainer();
  const list = useQuery({ queryKey: ['inbox'], queryFn: () => api.inbox.list(), staleTime: 30_000 });
  const n = list.data?.length ?? 0;
  return (
    <Link className="btn ghost" to="/inbox">
      <FormattedMessage id="inbox.title" />{n > 0 && <span className="badge" aria-label={`(${n})`}>{n}</span>}
    </Link>
  );
}

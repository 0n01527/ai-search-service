import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, FormattedRelativeTime, useIntl } from 'react-intl';
import { useContainer } from '../../providers';

/** 처리 대기열: 단계·상태·다시 시도 */
export function QueueBox() {
  const { api } = useContainer();
  const qc = useQueryClient();
  const intl = useIntl();
  const jobs = useQuery({ queryKey: ['jobs'], queryFn: () => api.jobs(), refetchInterval: (q) => (q.state.data?.some((j) => j.status === 'queued' || j.status === 'leased') ? 5000 : 60_000) });
  const retry = useMutation({ mutationFn: (id: string) => api.retryJob(id), onSuccess: () => void qc.invalidateQueries({ queryKey: ['jobs'] }) });
  return (
    <div className="box">
      <h3><FormattedMessage id="queue.title" /></h3>
      {!jobs.data?.length ? (
        <p className="muted" style={{ margin: 0 }}><FormattedMessage id="queue.empty" /></p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th><FormattedMessage id="queue.col.file" /></th><th><FormattedMessage id="queue.col.step" /></th><th><FormattedMessage id="queue.col.status" /></th></tr></thead>
            <tbody>
              {jobs.data.slice(0, 12).map((j) => (
                <tr key={j.id}>
                  <td style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={j.itemTitle ?? ''}>{j.itemTitle ?? '—'}</td>
                  <td>{intl.formatMessage({ id: `queue.kind.${j.kind}` })}</td>
                  <td>
                    {intl.formatMessage({ id: `queue.status.${j.status}` })}
                    {j.status === 'deferred' && j.runAfter > Date.now() && <> · <FormattedRelativeTime value={Math.round((j.runAfter - Date.now()) / 60_000)} unit="minute" /></>}
                    {j.status === 'failed' && <> <button className="btn ghost" style={{ minHeight: 32, padding: '2px 8px' }} onClick={() => retry.mutate(j.id)} title={j.error ?? ''}><FormattedMessage id="queue.retry" /></button></>}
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

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import { useContainer } from '../../providers';
import { Thumb } from '../ingest/ItemRow';
import { useToast } from '../../ui/Toast';
import { Mascot } from '../../ui/Mascot';

const DAY = 86_400_000;

/** 휴지통: 30일 뒤 영구 삭제, 되살리기·바로 지우기 */
export function TrashPage() {
  const { api } = useContainer();
  const qc = useQueryClient();
  const intl = useIntl();
  const toast = useToast();
  const list = useQuery({ queryKey: ['items', 'trash'], queryFn: () => api.items.listTrash() });
  const done = (id: string) => () => { void qc.invalidateQueries({ queryKey: ['items'] }); toast(intl.formatMessage({ id })); };
  const restore = useMutation({ mutationFn: (id: string) => api.items.restore(id), onSuccess: done('trash.restored') });
  const purge = useMutation({ mutationFn: (id: string) => api.items.purge(id), onSuccess: done('trash.purged') });
  return (
    <div className="page">
      <h1><FormattedMessage id="trash.title" /></h1>
      <p className="muted"><FormattedMessage id="trash.lead" /></p>
      <div className="list">
        {list.data?.length === 0 && <div className="empty"><Mascot mood="idle" size={84} /><FormattedMessage id="trash.empty" /></div>}
        {list.data?.map((it) => (
          <div className="item-row" key={it.id}>
            <Thumb kind={it.kind} name={it.fileName} />
            <div style={{ minWidth: 0 }}>
              <h3>{it.title}</h3>
              <p><FormattedMessage id="trash.until" values={{ date: <FormattedDate value={(it.trashedAt ?? 0) + 30 * DAY} month="short" day="numeric" /> }} /></p>
            </div>
            <div className="meta row">
              <button className="btn" onClick={() => restore.mutate(it.id)}><FormattedMessage id="trash.restore" /></button>
              <button className="btn ghost danger" onClick={() => { if (window.confirm(intl.formatMessage({ id: 'trash.confirm' }, { title: it.title }))) purge.mutate(it.id); }}><FormattedMessage id="trash.purge" /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

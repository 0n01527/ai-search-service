import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { careerKey } from './common';

/**
 * 떠오른 생각 메모: 연습하다 생각난 것을 바로 적어 둔다. 질문·답 기록은 남기지 않지만 메모는 서버에 남는다.
 * 두 탭이 같은 메모를 본다. context = 어디서 떠올렸는지 (꼬리질문 단계·카드, 모의 대화 단계)
 */
export function PracticeNotes({ mode, context }: { mode: 'drill' | 'mock'; context: string | null }) {
  const { api } = useContainer();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const qc = useQueryClient();
  const key = careerKey('practice-notes');
  const notes = useQuery({ queryKey: key, queryFn: () => api.career.notes() });
  const [text, setText] = useState('');
  const add = useMutation({
    mutationFn: () => api.career.addNote({ text: text.trim(), mode, context }),
    onSuccess: (n) => { qc.setQueryData(key, (old: typeof notes.data) => [n, ...(old ?? [])]); setText(''); },
    onError: (e) => toast(errText(e), 'error'),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.career.deleteNote(id),
    onSuccess: (_v, id) => qc.setQueryData(key, (old: typeof notes.data) => (old ?? []).filter((n) => n.id !== id)),
    onError: (e) => toast(errText(e), 'error'),
  });
  const save = () => { if (text.trim() && !add.isPending) add.mutate(); };
  const list = notes.data ?? [];
  return (
    <section className="map-panel practice-notes" aria-labelledby="pn-title">
      <h3 id="pn-title"><FormattedMessage id="career.notes.title" /></h3>
      <p className="muted pn-lead"><FormattedMessage id="career.notes.lead" /></p>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="sr" htmlFor="pn-text"><FormattedMessage id="career.notes.label" /></label>
        <textarea
          id="pn-text" rows={3} maxLength={1000} value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } }}
          placeholder={intl.formatMessage({ id: 'career.notes.hint' })}
        />
        <div className="row pn-actions">
          <span className="muted pn-key"><FormattedMessage id="career.notes.key" /></span>
          <button className="btn primary" disabled={!text.trim() || add.isPending}><FormattedMessage id="career.notes.add" /></button>
        </div>
      </form>
      {notes.isSuccess && list.length === 0 && <p className="muted pn-empty"><FormattedMessage id="career.notes.empty" /></p>}
      {list.length > 0 && (
        <ul className="pn-list" aria-label={intl.formatMessage({ id: 'career.notes.count' }, { n: list.length })}>
          {list.map((n) => (
            <li key={n.id}>
              <p className="pn-text">{n.text}</p>
              <p className="pn-meta muted">
                {n.context && <span className="pn-ctx">{n.context}</span>}
                <FormattedDate value={n.createdAt} month="short" day="numeric" hour="2-digit" minute="2-digit" />
                <button type="button" className="pn-del" disabled={del.isPending}
                  aria-label={intl.formatMessage({ id: 'career.notes.delete' }, { text: n.text.slice(0, 40) })}
                  onClick={() => del.mutate(n.id)}>
                  <FormattedMessage id="career.notes.deleteShort" />
                </button>
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

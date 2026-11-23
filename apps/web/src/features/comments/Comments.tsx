import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, FormattedRelativeTime, useIntl } from 'react-intl';
import type { CommentDto } from '@dmi/api-contract';
import { useErrorText } from '../../i18n/errors';

export interface CommentSource {
  key: readonly unknown[];
  list: () => Promise<CommentDto[]>;
  add: (b: { body: string; name?: string }) => Promise<CommentDto>;
  /** 주인 화면에만 있다 */
  remove?: (id: string) => Promise<void>;
  /** 게스트라면 이름 칸을 보인다 */
  askName: boolean;
}

/**
 * 댓글 (FR-28). 내용은 React 텍스트로만 그린다(dangerouslySetInnerHTML 없음): 스크립트가 든 글도 글자 그대로 보인다.
 * 줄바꿈은 CSS(white-space: pre-wrap)로만 살린다.
 */
export function Comments({ source }: { source: CommentSource }) {
  const intl = useIntl();
  const qc = useQueryClient();
  const errText = useErrorText();
  const [body, setBody] = useState('');
  const [name, setName] = useState(() => { try { return localStorage.getItem('dmi.guestName') ?? ''; } catch { return ''; } });
  const list = useQuery({ queryKey: source.key, queryFn: source.list });
  const add = useMutation({
    mutationFn: () => source.add({ body: body.trim(), ...(source.askName ? { name: name.trim() } : {}) }),
    onSuccess: () => {
      setBody('');
      if (source.askName) try { localStorage.setItem('dmi.guestName', name.trim()); } catch { /* 저장 못 해도 된다 */ }
      void qc.invalidateQueries({ queryKey: source.key });
    },
  });
  const del = useMutation({ mutationFn: (id: string) => source.remove!(id), onSuccess: () => void qc.invalidateQueries({ queryKey: source.key }) });
  const submit = (e: FormEvent) => { e.preventDefault(); if (body.trim() && (!source.askName || name.trim()) && !add.isPending) add.mutate(); };
  const rows = list.data ?? [];
  const now = Date.now();

  return (
    <section className="comments" aria-labelledby="comments-title">
      <h2 id="comments-title"><FormattedMessage id="comments.title" values={{ n: rows.length }} /></h2>
      {list.isError && <p className="err" role="alert">{errText(list.error)}</p>}
      {list.isSuccess && !rows.length && <p className="muted"><FormattedMessage id="comments.empty" /></p>}
      <ol className="comment-list">
        {rows.map((c) => (
          <li key={c.id} className={`comment ${c.authorKind}`}>
            <div className="who">
              <b>{c.authorName}</b>
              {c.authorKind !== 'member' && <span className="chip"><FormattedMessage id={`comments.kind.${c.authorKind}`} /></span>}
              <span className="muted"><FormattedRelativeTime value={Math.round((c.createdAt - now) / 60000)} unit="minute" updateIntervalInSeconds={60} numeric="auto" /></span>
              {source.remove && <button type="button" className="btn ghost sm" onClick={() => del.mutate(c.id)} disabled={del.isPending} aria-label={intl.formatMessage({ id: 'comments.deleteFor' }, { name: c.authorName })}><FormattedMessage id="comments.delete" /></button>}
            </div>
            <p className="body">{c.body}</p>
          </li>
        ))}
      </ol>
      <form className="comment-form" onSubmit={submit}>
        {source.askName && (
          <div className="field">
            <label htmlFor="cm-name"><FormattedMessage id="comments.name" /></label>
            <input id="cm-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </div>
        )}
        <div className="field">
          <label htmlFor="cm-body"><FormattedMessage id="comments.write" /></label>
          <textarea id="cm-body" rows={3} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        {add.isError && <p className="err" role="alert">{errText(add.error)}</p>}
        <button className="btn primary" disabled={!body.trim() || (source.askName && !name.trim()) || add.isPending}><FormattedMessage id="comments.post" /></button>
      </form>
    </section>
  );
}

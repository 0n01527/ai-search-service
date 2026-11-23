import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useContainer } from '../../providers';
import { useErrorText } from '../../i18n/errors';
import { prepareFile } from '../ingest/queue';

type Row = { name: string; state: 'reading' | 'sending' | 'sent' | 'already' | 'error'; error?: unknown };

/**
 * 받은 자료함으로 보내기 (FR-27): 게스트도 브라우저에서 읽고(추출·조각) 보낸다 (P12: 서버 CPU를 쓰지 않음).
 * 보낸 자료는 주인이 승인해야 검색·우주에 들어간다.
 */
export function GuestSend({ token, ownerName }: { token: string; ownerName: string }) {
  const { api, extractors, ocr } = useContainer();
  const intl = useIntl();
  const errText = useErrorText();
  const [name, setName] = useState(() => { try { return localStorage.getItem('dmi.guestName') ?? ''; } catch { return ''; } });
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [pickedCount, setPickedCount] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = rows.some((r) => r.state === 'reading' || r.state === 'sending');

  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));
  async function send(e: FormEvent) {
    e.preventDefault();
    const files = Array.from(fileRef.current?.files ?? []);
    if (!files.length || !name.trim()) return;
    try { localStorage.setItem('dmi.guestName', name.trim()); } catch { /* 저장 못 해도 된다 */ }
    const base = rows.length;
    setRows((rs) => [...rs, ...files.map((f) => ({ name: f.name, state: 'reading' as const }))]);
    for (const [k, f] of files.entries()) {
      const i = base + k;
      try {
        const p = await prepareFile(extractors, ocr ?? null, f);
        patch(i, { state: 'sending' });
        const r = await api.shares.inbox(token, { meta: p.meta, chunks: p.chunks.slice(0, 200), storeOriginal: true, guestName: name.trim(), note: note.trim() || undefined });
        if (r.itemId && r.needsFile) await api.shares.inboxFile(token, r.itemId, f);
        patch(i, { state: r.itemId ? 'sent' : 'already' });
      } catch (err) {
        patch(i, { state: 'error', error: err });
      }
    }
    if (fileRef.current) fileRef.current.value = '';
    setPickedCount(0);
  }

  return (
    <section className="box guest-send" aria-labelledby="guest-send-title">
      <h2 id="guest-send-title"><FormattedMessage id="inbox.send.title" values={{ name: ownerName }} /></h2>
      <p className="muted" style={{ marginTop: 0 }}><FormattedMessage id="inbox.send.lead" /></p>
      <form onSubmit={send}>
        <div className="field">
          <label htmlFor="gs-name"><FormattedMessage id="inbox.send.name" /></label>
          <input id="gs-name" value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </div>
        <div className="field">
          <label htmlFor="gs-note"><FormattedMessage id="inbox.send.note" /></label>
          <input id="gs-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={intl.formatMessage({ id: 'inbox.send.notePlaceholder' })} />
        </div>
        <div className="field">
          <label htmlFor="gs-file"><FormattedMessage id="inbox.send.file" /></label>
          <input id="gs-file" ref={fileRef} type="file" multiple onChange={(e) => setPickedCount(e.target.files?.length ?? 0)} />
          <small className="muted"><FormattedMessage id="inbox.send.limits" /></small>
        </div>
        <button className="btn primary" disabled={busy || !pickedCount || !name.trim()}><FormattedMessage id="inbox.send.submit" /></button>
      </form>
      {!!rows.length && (
        <ul className="gs-rows" aria-live="polite">
          {rows.map((r, i) => (
            <li key={i}>
              <span className="nm">{r.name}</span>
              <span className={r.state === 'error' ? 'err' : 'muted'}>{r.state === 'error' ? errText(r.error) : intl.formatMessage({ id: `inbox.send.state.${r.state}` })}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

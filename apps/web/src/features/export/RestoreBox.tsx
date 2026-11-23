import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { useContainer } from '../../providers';
import { useErrorText } from '../../i18n/errors';
import { RestoreError, restoreZip } from './restore';
import type { RestoreProgress, RestoreReport } from './restore';

/** 복원 (FR-31): 내보내기 zip을 넣으면 없는 것만 다시 들어온다 */
export function RestoreBox() {
  const { api, extractors, ocr } = useContainer();
  const intl = useIntl();
  const qc = useQueryClient();
  const errText = useErrorText();
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [p, setP] = useState<RestoreProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<RestoreReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (file: File) => {
    abort.current = new AbortController();
    setBusy(true); setReport(null); setError(null); setP(null);
    try {
      setReport(await restoreZip({ api, extractors, ocr }, file, setP, abort.current.signal));
      void qc.invalidateQueries();
    } catch (e) {
      setError(e instanceof RestoreError ? intl.formatMessage({ id: `restore.err.${e.message}` })
        : e instanceof DOMException && e.name === 'AbortError' ? intl.formatMessage({ id: 'restore.stopped' }) : errText(e));
      void qc.invalidateQueries();
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const pct = p && p.total ? Math.round((p.done / p.total) * 100) : 0;

  return (
    <section className="box export" aria-labelledby="restore-title">
      <h3 id="restore-title"><FormattedMessage id="restore.title" /></h3>
      <p className="muted" style={{ margin: '0 0 10px' }}><FormattedMessage id="restore.body" /></p>
      <input ref={input} id="restore-file" type="file" accept=".zip,application/zip" className="sr" disabled={busy} tabIndex={-1} aria-label={intl.formatMessage({ id: 'restore.file' })}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void run(f); }} />
      {busy && p && (
        <div className="export-progress">
          <progress max={100} value={pct} aria-label={intl.formatMessage({ id: 'restore.title' })} />
          <p className="muted" aria-live="polite"><FormattedMessage id="export.progress" values={{ done: p.done, total: p.total }} />{p.current ? ` · ${p.current}` : ''}</p>
        </div>
      )}
      {report && (
        <div role="status">
          <p style={{ margin: '0 0 6px' }}><FormattedMessage id="restore.done" values={{ restored: report.restored, skipped: report.skipped }} /></p>
          {report.failed.length > 0 && (
            <div className="err">
              <p style={{ margin: '0 0 4px' }}><FormattedMessage id="restore.failed" values={{ n: report.failed.length }} /></p>
              <ul className="export-failed">{report.failed.slice(0, 5).map((f, k) => <li key={k}>{f.title} — {intl.messages[`errors.${f.reason}`] ? intl.formatMessage({ id: `errors.${f.reason}` }) : intl.formatMessage({ id: 'restore.reason.other' })}</li>)}</ul>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" className="err">{error}</p>}
      {busy
        ? <button type="button" className="btn" onClick={() => abort.current?.abort()}><FormattedMessage id="export.stop" /></button>
        : <button type="button" className="btn" onClick={() => input.current?.click()}><FormattedMessage id="restore.pick" /></button>}
    </section>
  );
}

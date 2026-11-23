import { useRef, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useContainer } from '../../providers';
import { useErrorText } from '../../i18n/errors';
import { ExportSession } from './exporter';
import type { ExportProgress, ExportResult } from './exporter';

/** 내보내기 (FR-31): 모든 자료를 zip 하나로. 끊기면 남은 것만 이어 받는다 */
export function ExportBox() {
  const { api } = useContainer();
  const intl = useIntl();
  const errText = useErrorText();
  const session = useRef<ExportSession | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [p, setP] = useState<ExportProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    session.current ??= new ExportSession(api);
    abort.current = new AbortController();
    setBusy(true); setError(null); setResult(null);
    try {
      const r = await session.current.run(setP, abort.current.signal);
      setResult(r);
      if (!r.failed.length) {
        save(r);
        session.current = null; // 다 받았으면 다음에는 새로
      }
    } catch (e) {
      setError(e instanceof DOMException && e.name === 'AbortError' ? intl.formatMessage({ id: 'export.stopped' }) : errText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = (r: ExportResult) => {
    const url = URL.createObjectURL(r.zip);
    const a = document.createElement('a');
    a.href = url; a.download = r.fileName; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const pct = p && p.total ? Math.round((p.done / p.total) * 100) : 0;
  const resumable = !busy && session.current && (error || (result && result.failed.length));

  return (
    <section className="box export" aria-labelledby="export-title">
      <h3 id="export-title"><FormattedMessage id="export.title" /></h3>
      <p className="muted" style={{ margin: '0 0 10px' }}><FormattedMessage id="export.body" /></p>
      {(busy || p) && (
        <div className="export-progress">
          <progress max={100} value={pct} aria-label={intl.formatMessage({ id: 'export.title' })} aria-valuetext={p ? intl.formatMessage({ id: 'export.progress' }, { done: p.done, total: p.total }) : undefined} />
          {p && (
            <p className="muted" aria-live="polite">
              <FormattedMessage id="export.progress" values={{ done: p.done, total: p.total }} /> · {intl.formatNumber(p.bytes / 1048576, { maximumFractionDigits: 1 })}MB
            </p>
          )}
        </div>
      )}
      {result && !result.failed.length && <p role="status"><FormattedMessage id="export.done" values={{ n: Object.keys(result.manifest.files).length, name: result.fileName }} /></p>}
      {result && result.failed.length > 0 && (
        <div role="alert" className="err">
          <p style={{ margin: '0 0 4px' }}><FormattedMessage id="export.partial" values={{ n: result.failed.length }} /></p>
          <ul className="export-failed">{result.failed.slice(0, 5).map((f) => <li key={f.id}>{f.title}</li>)}</ul>
        </div>
      )}
      {error && <p role="alert" className="err">{error}</p>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {busy
          ? <button type="button" className="btn" onClick={() => abort.current?.abort()}><FormattedMessage id="export.stop" /></button>
          : resumable
            ? <>
                <button type="button" className="btn primary" onClick={() => void start()}><FormattedMessage id="export.resume" /></button>
                {result && <button type="button" className="btn" onClick={() => save(result)}><FormattedMessage id="export.saveAnyway" /></button>}
              </>
            : <button type="button" className="btn primary" onClick={() => void start()}><FormattedMessage id="export.start" /></button>}
      </div>
    </section>
  );
}

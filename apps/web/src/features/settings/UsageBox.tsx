import { useQuery } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, FormattedNumber, useIntl } from 'react-intl';
import type { UsageReportDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import './usage.css';

const dayMs = (day: string) => Date.parse(`${day}T12:00:00Z`);
const PROVIDER: Record<string, string> = { runner: 'usage.provider.runner', 'workers-ai': 'usage.provider.workersAi', rules: 'usage.provider.rules' };
const PURPOSES = new Set(['classify', 'embed', 'answer', 'career', 'query']);

/**
 * 사용량 화면 (FR-29). 숫자는 서버의 `ai_usage`·`usage_daily` 합계 그대로다.
 * 사람이 먼저 읽는 순서로 놓는다: 한 줄 요약 → 누가 했나(카드 셋) → 무엇에 썼나 → 날마다 → (접힌) 토큰 같은 자세한 숫자.
 * 'workers-ai' 자리는 Docker에서 내 PC 안의 e5 임베딩과 규칙 대체라서 "내 PC"로 부른다.
 */
export function UsageBox() {
  const { api } = useContainer();
  const q = useQuery({ queryKey: ['usage', 'report', 7], queryFn: () => api.usageReport(7), refetchInterval: 60_000 });
  const r = q.data;
  return (
    <section className="box wide usage" aria-labelledby="usage-title">
      <h3 id="usage-title"><FormattedMessage id="usage.title" /></h3>
      {!r ? <p className="muted"><FormattedMessage id="usage.loading" /></p> : <Report r={r} />}
    </section>
  );
}

function Report({ r }: { r: UsageReportDto }) {
  const intl = useIntl();
  const claude = r.providers.filter((p) => p.provider === 'runner').reduce((s, p) => s + p.calls, 0);
  const local = r.totals.calls - claude;
  const free = r.totals.searches + r.totals.dupSaves + r.totals.cacheHits;
  const maxUse = Math.max(1, ...r.purposes.map((p) => p.calls));
  const times = (n: number) => intl.formatMessage({ id: 'usage.times' }, { n });
  return (
    <div className="usage-body">
      <p className="usage-lead">{r.totals.calls === 0 ? <FormattedMessage id="usage.lead.none" /> : <FormattedMessage id="usage.lead" values={{ calls: r.totals.calls }} />}</p>

      <div className="usage-tiles">
        <Tile id="claude" value={times(claude)} sub={intl.formatMessage({ id: 'usage.tile.claude.sub' })} />
        <Tile id="local" value={times(local)} sub={intl.formatMessage({ id: 'usage.tile.local.sub' })} />
        <Tile id="free" value={times(free)} sub={intl.formatMessage({ id: 'usage.tile.free.sub' }, { s: r.totals.searches, d: r.totals.dupSaves, c: r.totals.cacheHits })} />
      </div>

      <div className="usage-grid">
        <div className="usage-uses">
          <h4 id="usage-uses-title"><FormattedMessage id="usage.purposes" /></h4>
          {r.purposes.length === 0 ? <p className="muted"><FormattedMessage id="usage.purposes.empty" /></p> : (
            <ul aria-labelledby="usage-uses-title">
              {r.purposes.map((p) => {
                const k = PURPOSES.has(p.purpose) ? p.purpose : 'other';
                return (
                  <li key={p.purpose}>
                    <span className="uu-text">
                      <span className="uu-name"><FormattedMessage id={`usage.purpose.${k}`} /></span>
                      <span className="uu-desc muted"><FormattedMessage id={`usage.purpose.${k}.desc`} /></span>
                    </span>
                    <span className="uu-n">{times(p.calls)}</span>
                    <span className="uu-meter" aria-hidden="true"><span style={{ width: `${(p.calls / maxUse) * 100}%` }} /></span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <Bars r={r} label={intl.formatMessage({ id: 'usage.chart' })} />
      </div>

      {r.corrections.classified > 0 && (
        <p className="usage-edited muted">
          <FormattedMessage id="usage.edited" values={{ edited: r.corrections.edited, total: r.corrections.classified, pct: Math.round((r.corrections.edited / r.corrections.classified) * 100) }} />
        </p>
      )}

      <details className="usage-more">
        <summary><FormattedMessage id="usage.more" /></summary>
        <p className="muted"><FormattedMessage id="usage.tokenHelp" /></p>
        <table className="usage-stats">
          <tbody>
            <tr><th scope="row"><FormattedMessage id="usage.d.perSave" /></th>
              <td>{r.perSave ? <FormattedMessage id="usage.d.perSave.value" values={{ calls: r.perSave.calls, tokens: intl.formatNumber(r.perSave.tokens) }} /> : '—'}</td></tr>
            <tr><th scope="row"><FormattedMessage id="usage.d.perSearch" /></th>
              <td>{r.perSearchLlmCalls === null ? '—' : times(r.perSearchLlmCalls)}</td></tr>
            <tr><th scope="row"><FormattedMessage id="usage.d.totals" /></th>
              <td><FormattedMessage id="usage.d.totals.value" values={{ calls: r.totals.calls, input: intl.formatNumber(r.totals.inputTokens), output: intl.formatNumber(r.totals.outputTokens) }} /></td></tr>
          </tbody>
        </table>
        {r.providers.length > 0 && (
          <table className="usage-providers">
            <caption><FormattedMessage id="usage.byProvider" /></caption>
            <thead><tr><th scope="col"><FormattedMessage id="usage.col.provider" /></th><th scope="col"><FormattedMessage id="usage.col.calls" /></th><th scope="col"><FormattedMessage id="usage.col.tokens" /></th></tr></thead>
            <tbody>
              {r.providers.map((p) => (
                <tr key={p.provider}>
                  <th scope="row">{PROVIDER[p.provider] ? intl.formatMessage({ id: PROVIDER[p.provider] }) : p.provider}</th>
                  <td><FormattedNumber value={p.calls} /></td>
                  <td><FormattedNumber value={p.inputTokens} /> / <FormattedNumber value={p.outputTokens} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </details>
    </div>
  );
}

function Tile({ id, value, sub }: { id: 'claude' | 'local' | 'free'; value: string; sub: string }) {
  const tid = `usage-tile-${id}`;
  return (
    <div className={`usage-tile ut-${id}`} role="group" aria-labelledby={tid}>
      <span id={tid} className="ut-label"><FormattedMessage id={`usage.tile.${id}`} /></span>
      <b className="ut-value">{value}</b>
      <span className="ut-sub">{sub}</span>
    </div>
  );
}

function Bars({ r, label }: { r: UsageReportDto; label: string }) {
  const intl = useIntl();
  const max = Math.max(1, ...r.days.map((d) => d.calls));
  return (
    <figure className="usage-chart">
      <figcaption>{label}</figcaption>
      <ol className="uc-bars" style={{ ['--max' as string]: max }}>
        {r.days.map((d) => {
          const date = intl.formatDate(dayMs(d.day), { month: 'short', day: 'numeric', weekday: 'short', timeZone: 'UTC' });
          const text = intl.formatMessage({ id: 'usage.bar' }, { date, calls: d.calls, saves: d.saves, searches: d.searches });
          return (
            <li key={d.day} className="uc-bar" tabIndex={0} aria-label={text}>
              <span className="uc-fill" style={{ height: `${(d.calls / max) * 100}%` }} data-zero={d.calls === 0 || undefined} />
              <span className="uc-tip" aria-hidden="true">{text}</span>
              <span className="uc-x" aria-hidden="true"><FormattedDate value={dayMs(d.day)} weekday="short" timeZone="UTC" /></span>
            </li>
          );
        })}
      </ol>
      <p className="uc-axis muted" aria-hidden="true"><FormattedMessage id="usage.max" values={{ n: max }} /></p>
    </figure>
  );
}

import { useQuery } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, FormattedNumber, useIntl } from 'react-intl';
import type { UsageReportDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import './usage.css';

const dayMs = (day: string) => Date.parse(`${day}T12:00:00Z`);
const PROVIDER: Record<string, string> = { runner: 'usage.provider.runner', 'workers-ai': 'usage.provider.workersAi', rules: 'usage.provider.rules' };

/**
 * 사용량 대시보드 (FR-29). 숫자는 서버의 `ai_usage`·`usage_daily` 합계 그대로다.
 * 막대는 한 계열(하루 AI 호출)이라 범례 없이 제목이 이름이 되고, 막대마다 키보드로 닿는 설명이 있다.
 */
export function UsageBox() {
  const { api } = useContainer();
  const intl = useIntl();
  const q = useQuery({ queryKey: ['usage', 'report', 7], queryFn: () => api.usageReport(7), refetchInterval: 60_000 });
  const r = q.data;
  return (
    <section className="box wide usage" aria-labelledby="usage-title">
      <h3 id="usage-title"><FormattedMessage id="usage.title" /></h3>
      {!r ? <p className="muted"><FormattedMessage id="usage.loading" /></p> : (
        <div className="usage-grid">
          <Bars r={r} label={intl.formatMessage({ id: 'usage.chart' })} />
          <table className="usage-stats">
            <tbody>
              <tr><th scope="row"><FormattedMessage id="usage.perSave" /></th>
                <td>{r.perSave ? <FormattedMessage id="usage.perSave.value" values={{ calls: r.perSave.calls, tokens: intl.formatNumber(r.perSave.tokens) }} /> : '—'}</td></tr>
              <tr><th scope="row"><FormattedMessage id="usage.perSearch" /></th>
                <td>{r.perSearchLlmCalls === null ? '—' : <FormattedMessage id="usage.times" values={{ n: r.perSearchLlmCalls }} />}</td></tr>
              <tr><th scope="row"><FormattedMessage id="usage.dupSaves" /></th><td><FormattedMessage id="usage.times" values={{ n: r.totals.dupSaves }} /></td></tr>
              <tr><th scope="row"><FormattedMessage id="usage.cacheHits" /></th><td><FormattedMessage id="usage.times" values={{ n: r.totals.cacheHits }} /></td></tr>
              <tr><th scope="row"><FormattedMessage id="usage.corrections" /></th>
                <td>{r.corrections.classified ? <FormattedMessage id="usage.corrections.value" values={{ edited: r.corrections.edited, total: r.corrections.classified, pct: Math.round((r.corrections.edited / r.corrections.classified) * 100) }} /> : '—'}</td></tr>
              <tr><th scope="row"><FormattedMessage id="usage.totals" /></th>
                <td><FormattedMessage id="usage.totals.value" values={{ calls: r.totals.calls, input: intl.formatNumber(r.totals.inputTokens), output: intl.formatNumber(r.totals.outputTokens) }} /></td></tr>
              <tr><th scope="row"><FormattedMessage id="usage.neurons" /></th><td><FormattedNumber value={r.totals.neurons} maximumFractionDigits={1} /></td></tr>
              <tr><th scope="row"><FormattedMessage id="usage.cost" /></th><td><b><FormattedMessage id="ai.zero" /></b></td></tr>
            </tbody>
          </table>
          {r.providers.length > 0 && (
            <table className="usage-providers">
              <caption><FormattedMessage id="usage.byProvider" /></caption>
              <thead><tr><th scope="col"><FormattedMessage id="usage.col.provider" /></th><th scope="col"><FormattedMessage id="usage.col.calls" /></th><th scope="col"><FormattedMessage id="usage.col.tokens" /></th><th scope="col"><FormattedMessage id="usage.col.neurons" /></th></tr></thead>
              <tbody>
                {r.providers.map((p) => (
                  <tr key={p.provider}>
                    <th scope="row">{PROVIDER[p.provider] ? intl.formatMessage({ id: PROVIDER[p.provider] }) : p.provider}</th>
                    <td><FormattedNumber value={p.calls} /></td>
                    <td><FormattedNumber value={p.inputTokens} /> / <FormattedNumber value={p.outputTokens} /></td>
                    <td><FormattedNumber value={p.neurons} maximumFractionDigits={1} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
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
          const text = intl.formatMessage({ id: 'usage.bar' }, { date, calls: d.calls, tokens: intl.formatNumber(d.inputTokens + d.outputTokens), saves: d.saves, searches: d.searches });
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

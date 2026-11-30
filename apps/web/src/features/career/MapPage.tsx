import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useSearchParams } from 'react-router';
import type { MapNodeDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { careerKey } from './common';
import { compName } from './ExperiencesPage';

const W = 640, H = 560, CX = W / 2, CY = H / 2;

/** 원 위에 고르게: 직업기초능력은 안쪽 원, 직무 역량은 바깥 원 */
function place(nodes: MapNodeDto[]) {
  const inner = nodes.filter((n) => n.competency.kind === 'common');
  const outer = nodes.filter((n) => n.competency.kind !== 'common');
  const ring = (xs: MapNodeDto[], r: number, turn: number) => xs.map((n, i) => {
    const a = turn + (i / Math.max(1, xs.length)) * Math.PI * 2;
    return { n, x: CX + r * Math.cos(a), y: CY + r * Math.sin(a) };
  });
  return [...ring(inner, 120, -Math.PI / 2), ...ring(outer, 228, -Math.PI / 2 + 0.2)];
}

/** 역량 지도: 역량마다 내 경험이 있는지(채움), 고른 공고가 요구하는지(테두리), 공고들에서 얼마나 자주 나오는지(크기) */
export function MapPage() {
  const { api } = useContainer();
  const intl = useIntl();
  const [params, setParams] = useSearchParams();
  const posting = params.get('posting') ?? '';
  const postings = useQuery({ queryKey: careerKey('postings'), queryFn: () => api.career.postings() });
  const map = useQuery({ queryKey: careerKey('map', posting), queryFn: () => api.career.map(posting || undefined) });
  const role = postings.data?.find((c) => c.posting.itemId === posting)?.posting.role ?? '';
  const trends = useQuery({ queryKey: careerKey('trends', role), queryFn: () => api.career.trends(role || undefined) });
  const [picked, setPicked] = useState<string | null>(null);
  const [into, setInto] = useState('');
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const merge = useMutation({
    mutationFn: (a: { from: string; into: string }) => api.career.mergeCompetency(a.from, a.into),
    onSuccess: (_r, a) => { void qc.invalidateQueries({ queryKey: ['career'] }); setPicked(a.into); setInto(''); toast(intl.formatMessage({ id: 'career.map.merged' }), 'done'); },
    onError: (e) => toast(errText(e), 'error'),
  });
  const nodes = map.data ?? [];
  const placed = place(nodes);
  const sel = nodes.find((n) => n.competency.id === picked) ?? null;
  const name = (n: MapNodeDto) => compName(n.competency, intl.locale, n.competency.id);
  const holes = nodes.filter((n) => n.required === 'must' && !n.experiences.length);
  const top = (trends.data ?? []).slice(0, 8);
  const maxCount = Math.max(1, ...top.map((t) => t.count));

  return (
    <div className="page career wide">
      <header className="career-head">
        <div>
          <h1><FormattedMessage id="career.map.title" /></h1>
          <p className="lead"><FormattedMessage id="career.map.lead" /></p>
        </div>
        <div className="field map-pick">
          <label htmlFor="map-posting"><FormattedMessage id="career.map.posting" /></label>
          <select id="map-posting" value={posting} onChange={(e) => { setPicked(null); setParams(e.target.value ? { posting: e.target.value } : {}); }}>
            <option value="">{intl.formatMessage({ id: 'career.map.none' })}</option>
            {(postings.data ?? []).map((c) => <option key={c.posting.itemId} value={c.posting.itemId}>{[c.posting.company || c.posting.title, c.posting.role].filter(Boolean).join(' · ')}</option>)}
          </select>
        </div>
      </header>

      <div className="map-layout">
        <figure className="map-figure">
          <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={intl.formatMessage({ id: 'career.map.title' })}>
            <circle cx={CX} cy={CY} r={120} className="orbit" />
            <circle cx={CX} cy={CY} r={228} className="orbit" />
            {placed.map(({ n, x, y }) => {
              const r = 9 + Math.min(n.demand, 8) * 2.2;
              const cls = ['node', n.experiences.length ? 'have' : 'none', n.required ? `req-${n.required}` : '', picked === n.competency.id ? 'on' : ''].join(' ');
              return (
                <g key={n.competency.id} className={cls} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} role="button" tabIndex={0} aria-label={name(n)} aria-pressed={picked === n.competency.id}
                  onClick={() => setPicked(n.competency.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(n.competency.id); } }}>
                  {/* 보이는 점보다 넓게 누를 수 있게 */}
                  <circle r={Math.max(r, 22)} className="hit" />
                  {n.required && <circle r={r + 5} className="ring" />}
                  <circle r={r} className="dot" />
                  <text y={r + 15} textAnchor="middle">{name(n)}</text>
                </g>
              );
            })}
          </svg>
          <figcaption className="map-legend">
            <span><i className="lg lg-have" /><FormattedMessage id="career.map.lg.have" /></span>
            <span><i className="lg lg-none" /><FormattedMessage id="career.map.lg.empty" /></span>
            {posting && <span><i className="lg lg-must" /><FormattedMessage id="career.map.lg.must" /></span>}
            {posting && <span><i className="lg lg-pref" /><FormattedMessage id="career.map.lg.pref" /></span>}
            <span className="muted"><FormattedMessage id="career.map.lg.size" /></span>
          </figcaption>
        </figure>

        <aside className="map-side">
          {sel ? (
            <div className="map-panel" aria-live="polite">
              <h2>{name(sel)}</h2>
              <p className="muted">
                <FormattedMessage id={sel.competency.kind === 'common' ? 'career.map.common' : 'career.map.job'} />
                {' · '}<FormattedMessage id="career.map.demand" values={{ n: sel.demand }} />
              </p>
              {sel.required && <p className={`kind kind-${sel.required}`}><FormattedMessage id={`career.map.required.${sel.required}`} /></p>}
              {sel.experiences.length
                ? <ul className="plain">{sel.experiences.map((e) => <li key={e.id}><Link to={`/experiences/${encodeURIComponent(e.id)}`}>{e.title}</Link></li>)}</ul>
                : <p><FormattedMessage id="career.map.noExp" /> <Link to="/experiences"><FormattedMessage id="career.gap.addExp" /></Link></p>}
              {sel.competency.kind !== 'common' && (
                <form className="merge-row" onSubmit={(e) => { e.preventDefault(); if (into) merge.mutate({ from: sel.competency.id, into }); }}>
                  <label htmlFor="merge-into"><FormattedMessage id="career.map.mergeLabel" /></label>
                  <div className="row">
                    <select id="merge-into" value={into} onChange={(e) => setInto(e.target.value)}>
                      <option value="">{intl.formatMessage({ id: 'career.map.mergePick' })}</option>
                      {nodes.filter((n) => n.competency.id !== sel.competency.id).map((n) => <option key={n.competency.id} value={n.competency.id}>{name(n)}</option>)}
                    </select>
                    <button className="btn sm" disabled={!into || merge.isPending}><FormattedMessage id="career.map.merge" /></button>
                  </div>
                </form>
              )}
            </div>
          ) : <p className="muted map-panel"><FormattedMessage id="career.map.pickHint" /></p>}

          {posting && (
            <div className="map-panel">
              <h3><FormattedMessage id="career.map.holes" /></h3>
              {holes.length ? <ul className="plain">{holes.map((n) => <li key={n.competency.id}><button className="linkish" onClick={() => setPicked(n.competency.id)}>{name(n)}</button></li>)}</ul> : <p className="muted"><FormattedMessage id="career.map.noHoles" /></p>}
            </div>
          )}

          <div className="map-panel">
            <h3>{role ? <FormattedMessage id="career.trends.role" values={{ role }} /> : <FormattedMessage id="career.trends.all" />}</h3>
            {top.length ? (
              <ul className="trend-bars">
                {top.map((t) => (
                  <li key={t.competencyId}>
                    <span className="t-name">{t.name}</span>
                    <span className="t-bar"><i style={{ width: `${(t.count / maxCount) * 100}%` }} /></span>
                    <span className="t-n"><FormattedMessage id="career.trends.count" values={{ n: t.count, total: t.postings }} /></span>
                  </li>
                ))}
              </ul>
            ) : <p className="muted"><FormattedMessage id="career.trends.empty" /></p>}
          </div>
        </aside>
      </div>
    </div>
  );
}

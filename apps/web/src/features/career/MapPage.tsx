import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useSearchParams } from 'react-router';
import type { MapNodeDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { COMPETENCY_GROUPS, competencyGroup, groupScores } from '@dmi/core';
import { careerKey } from './common';
import { compName } from './ExperiencesPage';

const RW = 460, RH = 450, RX = RW / 2, RY = RH / 2, RR = 100;
/** 육각형 꼭짓점: 위에서 시작해 시계 방향 */
const vertex = (i: number, r: number) => {
  const a = -Math.PI / 2 + (i / COMPETENCY_GROUPS.length) * Math.PI * 2;
  return [RX + r * Math.cos(a), RY + r * Math.sin(a)] as const;
};
const poly = (rs: number[]) => rs.map((r, i) => vertex(i, r).map((v) => v.toFixed(1)).join(',')).join(' ');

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
  // 따질 역량: 공고를 고르면 그 공고의 요구, 아니면 넣은 공고들이 한 번이라도 요구한 역량 (공고가 없으면 전부)
  const anyDemand = nodes.some((n) => n.demand > 0);
  const counted = (n: MapNodeDto) => (posting ? n.required !== null : anyDemand ? n.demand > 0 : true);
  const scores = groupScores(nodes.map((n) => ({ id: n.competency.id, kind: n.competency.kind, have: n.experiences.length > 0, counted: counted(n) })));
  const gName = (g: (typeof COMPETENCY_GROUPS)[number]) => (intl.locale.startsWith('ko') ? g.name : g.nameEn);
  const summary = COMPETENCY_GROUPS.map((g) => `${gName(g)} ${scores[g.key].pct ?? '-'}${scores[g.key].pct === null ? '' : '%'}`).join(', ');
  const sel = nodes.find((n) => n.competency.id === picked) ?? null;
  const selGroup = sel ? competencyGroup(sel.competency.id, sel.competency.kind) : null;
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
        <div className="map-left">
        <figure className="map-figure">
          <svg className="radar" viewBox={`0 0 ${RW} ${RH}`} role="img" aria-label={intl.formatMessage({ id: 'career.map.radar' }, { s: summary })}>
            {[0.25, 0.5, 0.75, 1].map((k) => <polygon key={k} points={poly(COMPETENCY_GROUPS.map(() => RR * k))} className={`grid${k === 1 ? ' outer' : ''}`} />)}
            {COMPETENCY_GROUPS.map((g, i) => { const [x, y] = vertex(i, RR); return <line key={g.key} x1={RX} y1={RY} x2={x} y2={y} className="axis" />; })}
            <polygon points={poly(COMPETENCY_GROUPS.map((g) => (RR * (scores[g.key].pct ?? 0)) / 100))} className="mine" />
            {COMPETENCY_GROUPS.map((g, i) => { const [x, y] = vertex(i, (RR * (scores[g.key].pct ?? 0)) / 100); return <circle key={g.key} cx={x} cy={y} r={selGroup === g.key ? 8 : 5} className={`pt g-${g.key}${selGroup === g.key ? ' sel' : ''}`} />; })}
            {COMPETENCY_GROUPS.map((g, i) => {
              const [x, y] = vertex(i, RR + 34);
              const sc = scores[g.key];
              const nm = gName(g);
              const cut = nm.length > 6 ? nm.indexOf('·') : -1;
              const lines = cut > 0 ? [nm.slice(0, cut + 1), nm.slice(cut + 1)] : [nm];
              const total = lines.length + 1;
              const first = y < RY - 20 ? -(total - 1) * 1.15 : y > RY + 20 ? 0.9 : -((total - 1) * 1.15) / 2 + 0.35;
              return (
                <text key={g.key} x={x} y={y} textAnchor={Math.abs(x - RX) < 4 ? 'middle' : x > RX ? 'start' : 'end'} className={`lab${sc.pct === null ? ' off' : ''}${selGroup === g.key ? ' sel' : ''}`}>
                  {/* 긴 이름은 첫 '·'에서 두 줄로. 위쪽 꼭짓점은 글을 위로, 아래쪽은 아래로 쌓아 꼭짓점을 가리지 않는다 */}
                  {lines.map((part, k) => <tspan key={k} x={x} dy={k === 0 ? `${first}em` : '1.15em'}>{part}</tspan>)}
                  <tspan x={x} dy="1.15em" className="lab-n">{sc.pct === null ? '–' : `${sc.pct}%`}</tspan>
                </text>
              );
            })}
          </svg>
          <figcaption className="map-legend"><FormattedMessage id={posting ? 'career.map.basis.posting' : 'career.map.basis.all'} /></figcaption>
        </figure>
        {/* 고른 역량은 육각형 바로 아래에 (멀리 떨어져 있지 않게) */}
        <div className="map-sel">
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
        </div>
        </div>

        <section className="grp-bars" aria-label={intl.formatMessage({ id: 'career.map.groups' })}>
          {COMPETENCY_GROUPS.map((g) => {
            const sc = scores[g.key];
            const mine = nodes.filter((n) => competencyGroup(n.competency.id, n.competency.kind) === g.key);
            return (
              <div key={g.key} className={`grp g-${g.key}`}>
                <div className="grp-head">
                  <b>{gName(g)}</b>
                  <span className="grp-bar" aria-hidden="true"><i style={{ width: `${sc.pct ?? 0}%` }} /></span>
                  <span className="grp-n">{sc.pct === null ? <FormattedMessage id="career.map.groupNone" /> : <><b>{sc.pct}%</b> <FormattedMessage id="career.map.groupCount" values={{ have: sc.have, total: sc.total }} /></>}</span>
                </div>
                <div className="grp-comps">
                  {mine.map((n) => {
                    const cls = ['comp', n.experiences.length ? 'have' : 'none', n.required ? `req-${n.required}` : '', picked === n.competency.id ? 'on' : ''].join(' ');
                    return (
                      <button key={n.competency.id} type="button" className={cls} aria-pressed={picked === n.competency.id} onClick={() => setPicked(n.competency.id)}
                        title={intl.formatMessage({ id: n.experiences.length ? 'career.map.lg.have' : 'career.map.lg.empty' })}>
                        {name(n)}{n.required && <small><FormattedMessage id={`career.map.req.${n.required}`} /></small>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <p className="map-key muted">
            <span><i className="lg lg-have" /><FormattedMessage id="career.map.lg.have" /></span>
            <span><i className="lg lg-none" /><FormattedMessage id="career.map.lg.empty" /></span>
          </p>
        </section>
      </div>

      <div className="map-under">
        <aside className="map-side">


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

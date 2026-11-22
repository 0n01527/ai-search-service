import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useNavigate } from 'react-router';
import type { ClusterDto, StarDto, UniverseDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import type { SceneData, SceneRenderer } from './scene/types';
import { hasWebGL } from './scene/types';
import { inlineLayoutRunner, relayoutUniverse } from './relayout';
import { StarPanel } from './StarPanel';
import './universe.css';

type Stars = Extract<UniverseDto, { stars: StarDto[] }>;
type Overview = Extract<UniverseDto, { level: 'universe' }>;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const touchFirst = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/** 범례는 데스크톱에서만 펼쳐 둔다 (태블릿·모바일은 별을 가리지 않게 접음) */
const wide = () => typeof matchMedia !== 'function' || matchMedia('(min-width: 1024px)').matches;

/** 기본 그리기: WebGL이 있으면 Three.js(따로 내려받는 조각), 없으면 null (Day 32에서 2D 캔버스) */
async function defaultScene(): Promise<SceneRenderer | null> {
  if (!hasWebGL()) return null;
  const { threeSceneRenderer } = await import('./scene/three');
  return threeSceneRenderer();
}

export function toSceneData(stars: StarDto[], clusters: ClusterDto[], links: Stars['links'], noneName: string, countLabel: (n: number) => string): SceneData {
  return {
    stars: stars.map((s) => ({ id: s.id, title: s.title, clusterId: s.clusterId, color: s.color, pos: [s.pos.x, s.pos.y, s.pos.z], pos2: [s.pos2.x, s.pos2.y], size: s.size, brightness: s.brightness })),
    clusters: clusters.map((c) => ({ id: c.id, name: c.name ?? noneName, sub: countLabel(c.count), color: c.color, center: [c.center.x, c.center.y, c.center.z], center2: [c.center2.x, c.center2.y], radius: c.radius, count: c.count })),
    links,
  };
}

/** 지식 우주 (FR-23, Day 31): 별을 누르면 오른쪽 패널, 성단을 더블클릭하면 들어간다 */
export function UniversePage() {
  const { api, scene: makeScene, layout } = useContainer();
  const intl = useIntl();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const t = (id: string, v?: Record<string, string | number>) => intl.formatMessage({ id }, v);

  const overview = useQuery({ queryKey: ['universe', 'overview'], queryFn: () => api.universe({ level: 'universe' }) as Promise<Overview> });
  const stars = useQuery({ queryKey: ['universe', 'stars'], queryFn: () => api.universe({ level: 'stars' }) as Promise<Stars>, enabled: (overview.data?.total ?? 0) > 0 });

  const hostRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SceneRenderer | null>(null);
  const [sceneState, setSceneState] = useState<'loading' | 'ready' | 'none'>('loading');
  const [autoRotate, setAutoRotate] = useState(() => !reducedMotion());
  const [links, setLinks] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [hover, setHover] = useState<StarDto | null>(null);
  const [relayout, setRelayout] = useState<number | null>(null);
  const autoRelayoutTried = useRef(false);

  const byId = useMemo(() => new Map((stars.data?.stars ?? []).map((s) => [s.id, s])), [stars.data]);
  const clusters = overview.data?.clusters ?? stars.data?.clusters ?? [];
  const clusterName = useCallback((id: string) => clusters.find((c) => c.id === id)?.name ?? t('universe.none'), [clusters]);

  // 이벤트 처리기가 최신 별 목록을 보게
  const byIdRef = useRef(byId);
  byIdRef.current = byId;

  // 장면 만들기 (한 번)
  useEffect(() => {
    let alive = true;
    let made: SceneRenderer | null = null;
    void (async () => {
      made = makeScene ? makeScene() : await defaultScene().catch(() => null);
      if (!alive) { made?.dispose(); return; }
      if (!made || !hostRef.current || !labelsRef.current) { setSceneState('none'); return; }
      made.mount(hostRef.current, labelsRef.current, {
        hover: (id, at) => {
          const tip = tipRef.current;
          if (tip) { tip.style.transform = `translate(${at.x + 14}px, ${at.y + 14}px)`; }
          setHover((h) => (h?.id === id ? h : id ? (byIdRef.current.get(id) ?? null) : null));
        },
        select: (id) => { setHover(null); setSelected(id); },
        enter: (cid) => setFocus(cid),
      });
      made.setOptions({ autoRotate: !reducedMotion(), links: true, reducedMotion: reducedMotion() });
      sceneRef.current = made;
      // 가짜 API 빌드에서만: E2E가 프레임 속도·별 위치를 읽게
      const w = window as unknown as { __dmiMock?: unknown; __dmiScene?: SceneRenderer };
      if (w.__dmiMock) w.__dmiScene = made;
      setSceneState('ready');
    })();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => sceneRef.current?.resize()) : null;
    if (hostRef.current) ro?.observe(hostRef.current);
    return () => { alive = false; ro?.disconnect(); sceneRef.current?.dispose(); sceneRef.current = null; made = null; };
  }, [makeScene]);

  // 데이터 → 장면
  useEffect(() => {
    if (sceneState !== 'ready' || !stars.data) return;
    sceneRef.current?.setData(toSceneData(stars.data.stars, stars.data.clusters, stars.data.links, t('universe.none'), (n) => t('universe.count', { n })));
    sceneRef.current?.highlight(focus ? new Set(stars.data.stars.filter((s) => s.clusterId === focus).map((s) => s.id)) : null);
  }, [sceneState, stars.data]);

  useEffect(() => { sceneRef.current?.setOptions({ autoRotate }); }, [autoRotate, sceneState]);
  useEffect(() => { sceneRef.current?.setOptions({ links }); }, [links, sceneState]);
  useEffect(() => {
    const s = sceneRef.current;
    if (!s || !stars.data) return;
    s.highlight(focus ? new Set(stars.data.stars.filter((x) => x.clusterId === focus).map((x) => x.id)) : null);
    s.focus(focus ? { cluster: focus } : null);
  }, [focus]);
  const wasSelected = useRef(false);
  useEffect(() => {
    if (selected) sceneRef.current?.focus({ star: selected });
    // 패널을 닫으면 고른 별 표시를 지우고 원래 보던 곳(성단·전체)으로
    else if (wasSelected.current) sceneRef.current?.focus(focus ? { cluster: focus } : null);
    wasSelected.current = !!selected;
  }, [selected]);

  // Esc: 패널 닫기 → 성단에서 나오기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.modal-bg.on, [role="dialog"][aria-modal="true"]')) return;
      if (selected) setSelected(null); else if (focus) setFocus(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, focus]);

  const runRelayout = useCallback(async (auto: boolean) => {
    if (relayout !== null) return;
    setRelayout(0);
    try {
      const r = await relayoutUniverse(api, layout ?? inlineLayoutRunner(), (p) => { if (p.phase === 'compute') setRelayout(Math.round(p.ratio * 90)); if (p.phase === 'save') setRelayout(90 + Math.round((p.done / p.total) * 10)); });
      await qc.invalidateQueries({ queryKey: ['universe'] });
      if (!auto || r.saved) toast(t('universe.relayoutDone'));
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) toast(errText(e));
    } finally {
      setRelayout(null);
    }
  }, [api, layout, qc, relayout]);

  // 항목이 20% 늘었으면 들어올 때 한 번 알아서 다시 배치 (P12: 계산은 이 브라우저에서)
  useEffect(() => {
    if (!overview.data?.relayout.suggested || autoRelayoutTried.current || sceneState === 'loading') return;
    autoRelayoutTried.current = true;
    void runRelayout(true);
  }, [overview.data, sceneState, runRelayout]);

  const total = overview.data?.total ?? 0;
  const focusCluster = focus ? clusters.find((c) => c.id === focus) : null;
  const sel = selected ? byId.get(selected) ?? null : null;
  const empty = overview.isSuccess && total === 0;

  return (
    <section className="universe" aria-labelledby="u-title">
      <div className="u-canvas" ref={hostRef} />
      <div className="u-labels" ref={labelsRef} aria-hidden="true" />
      <div className="u-top">
        <div className="u-title">
          <h1 id="u-title"><FormattedMessage id="universe.title" /></h1>
          <p><FormattedMessage id="universe.sub" /></p>
        </div>
      </div>
      <nav className="u-crumb" aria-label={t('universe.path')}>
        {focusCluster ? (
          <>
            <button type="button" onClick={() => setFocus(null)}><FormattedMessage id="universe.all" /></button>
            <span aria-hidden="true">›</span>
            <b aria-current="location">{focusCluster.name ?? t('universe.none')}</b>
            <span>· <FormattedMessage id="universe.count" values={{ n: focusCluster.count }} /></span>
          </>
        ) : (
          <span><FormattedMessage id="universe.all" />{total > 0 && <> · <FormattedMessage id={touchFirst() ? 'universe.enterHintTouch' : 'universe.enterHint'} /></>}</span>
        )}
      </nav>

      {overview.isPending && <p className="u-status" role="status"><FormattedMessage id="universe.loading" /></p>}
      {overview.isError && <p className="u-status" role="alert">{errText(overview.error)}</p>}
      {empty && (
        <div className="u-empty">
          <h2><FormattedMessage id="universe.empty.title" /></h2>
          <p><FormattedMessage id="universe.empty.body" /></p>
          <Link className="btn primary" to="/"><FormattedMessage id="universe.empty.cta" /></Link>
        </div>
      )}
      {sceneState === 'none' && !empty && (
        <div className="u-empty" role="alert"><h2><FormattedMessage id="universe.noWebgl" /></h2></div>
      )}
      {stars.data?.truncated && <p className="u-note"><FormattedMessage id="universe.truncated" values={{ n: stars.data.stars.length }} /></p>}

      {total > 0 && (
        <div className="u-controls" role="toolbar" aria-label={t('universe.controls')}>
          <button className="u-btn" type="button" aria-pressed={autoRotate} onClick={() => setAutoRotate((v) => !v)}><FormattedMessage id="universe.rotate" /></button>
          <button className="u-btn" type="button" aria-pressed={links} onClick={() => setLinks((v) => !v)}><FormattedMessage id="universe.links" /></button>
          <button className="u-btn" type="button" onClick={() => { setSelected(null); setFocus(null); sceneRef.current?.focus(null); }}><FormattedMessage id="universe.reset" /></button>
          <button className="u-btn" type="button" disabled={relayout !== null} onClick={() => void runRelayout(false)}>
            {relayout === null ? <FormattedMessage id="universe.relayout" /> : <FormattedMessage id="universe.relayouting" values={{ pct: relayout }} />}
          </button>
        </div>
      )}
      <p className="u-live sr" aria-live="polite">{relayout !== null ? t('universe.relayouting', { pct: relayout }) : ''}</p>

      {total > 0 && clusters.length > 0 && !sel && (
        <details className="u-legend" open={wide() && !touchFirst()}>
          <summary><b><FormattedMessage id="universe.legend.count" values={{ stars: total, clusters: clusters.length }} /></b></summary>
          <ul>
            {clusters.slice(0, 12).map((c) => (
              <li key={c.id}>
                <button type="button" className="row" onClick={() => setFocus(c.id)} aria-pressed={focus === c.id}>
                  <span className="dot" style={{ background: c.color }} />{c.name ?? t('universe.none')}<span className="n">{c.count}</span>
                </button>
              </li>
            ))}
          </ul>
          <span className="hint"><FormattedMessage id="universe.legend.hint" /></span>
        </details>
      )}
      {total > 0 && <p className="u-help"><FormattedMessage id={touchFirst() ? 'universe.helpTouch' : 'universe.help'} /></p>}

      <div className="u-tip" ref={tipRef} style={{ display: hover ? 'block' : 'none' }} aria-hidden="true">
        {hover && <>{hover.title}<small>{clusterName(hover.clusterId)}</small></>}
      </div>

      {sel && (
        <StarPanel
          star={sel}
          clusterName={clusterName(sel.clusterId)}
          onClose={() => setSelected(null)}
          onEnter={() => { setFocus(sel.clusterId); }}
          onOpen={() => nav(`/items/${encodeURIComponent(sel.id)}`)}
        />
      )}
    </section>
  );
}

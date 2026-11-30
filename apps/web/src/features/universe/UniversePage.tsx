import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useNavigate } from 'react-router';
import type { ClusterDto, StarDto, UniverseDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import type { SceneData, ScenePlanet, SceneRenderer } from './scene/types';
import { canvas2dSceneRenderer } from './scene/canvas2d';
import { formatLocator } from '../search/locator';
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

/** 저사양 기기(메모리 2GB 이하, 또는 코어 2개 이하인 터치 기기)는 2D 지도로 시작한다 (설계서 10장) */
function lowEnd(): boolean {
  const n = navigator as Navigator & { deviceMemory?: number };
  return (n.deviceMemory !== undefined && n.deviceMemory <= 2) || (n.hardwareConcurrency !== undefined && n.hardwareConcurrency <= 2 && touchFirst());
}

/** 기본 그리기: WebGL이 있으면 Three.js(따로 내려받는 조각), 없거나 저사양이면 2D 캔버스 */
async function defaultScene(): Promise<SceneRenderer | null> {
  if (!hasWebGL() || lowEnd()) return canvas2dSceneRenderer();
  try {
    const { threeSceneRenderer } = await import('./scene/three');
    return threeSceneRenderer();
  } catch {
    return canvas2dSceneRenderer();
  }
}

export function toSceneData(stars: StarDto[], clusters: ClusterDto[], links: Stars['links'], noneName: string, countLabel: (n: number) => string): SceneData {
  return {
    stars: stars.map((s) => ({ id: s.id, title: s.title, clusterId: s.clusterId, color: s.color, pos: [s.pos.x, s.pos.y, s.pos.z], pos2: [s.pos2.x, s.pos2.y], size: s.size, brightness: s.brightness })),
    clusters: clusters.map((c) => ({ id: c.id, name: c.name ?? noneName, sub: countLabel(c.count), color: c.color, center: [c.center.x, c.center.y, c.center.z], center2: [c.center2.x, c.center2.y], radius: c.radius, count: c.count })),
    links,
  };
}

/** 지식 우주 (FR-23): 우주 → 성단 → 별 → 행성(조각) 네 단계. 별을 누르면 패널, 두 번 누르면 한 단계 들어가고 Esc로 한 단계 나온다 */
export function UniversePage() {
  const { api, scene: makeScene, layout } = useContainer();
  const intl = useIntl();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const t = (id: string, v?: Record<string, string | number>) => intl.formatMessage({ id }, v);

  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  /** 행성(조각)을 띄운 별 */
  const [starLevel, setStarLevel] = useState<string | null>(null);
  const [listView, setListView] = useState(false);

  const overview = useQuery({ queryKey: ['universe', 'overview'], queryFn: () => api.universe({ level: 'universe' }) as Promise<Overview> });
  const stars = useQuery({ queryKey: ['universe', 'stars'], queryFn: () => api.universe({ level: 'stars' }) as Promise<Stars>, enabled: (overview.data?.total ?? 0) > 0 });
  // 별이 많아 잘렸으면 성단에 들어갈 때 그 성단의 별을 모두 받는다
  const clusterStars = useQuery({ queryKey: ['universe', 'cluster', focus], queryFn: () => api.universe({ level: 'cluster', id: focus! }) as Promise<Stars>, enabled: !!focus && !!stars.data?.truncated });
  const view = clusterStars.data ?? stars.data;
  const chunks = useQuery({ queryKey: ['item', starLevel, 'chunks'], queryFn: () => api.items.chunks(starLevel!), enabled: !!starLevel });
  const planets = useMemo<(ScenePlanet & { text: string })[]>(() => (chunks.data ?? []).map((c) => ({ id: c.id, label: formatLocator(intl, c.locator) || t('universe.planet', { n: c.ord + 1 }), text: c.text.slice(0, 90) })), [chunks.data]); // 조각 → 행성

  const hostRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SceneRenderer | null>(null);
  const [sceneKind, setSceneKind] = useState<SceneRenderer['kind'] | 'loading' | 'none'>('loading');
  const sceneReady = sceneKind !== 'loading' && sceneKind !== 'none';
  const [autoRotate, setAutoRotate] = useState(() => !reducedMotion());
  const [links, setLinks] = useState(true);
  const [hover, setHover] = useState<{ title: string; sub: string } | null>(null);
  const [relayout, setRelayout] = useState<number | null>(null);
  // 3D ↔ 2D 지도 (FR-24)
  const [flat, setFlat] = useState(false);
  // 우주 검색: 맞는 별만 또렷하게, 1위로 카메라
  const [uq, setUq] = useState('');
  const [found, setFound] = useState<{ q: string; ids: string[] } | null>(null);
  // 타임라인: 저장한 순서대로 별이 생긴다 (null이면 모두)
  const [time, setTime] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const autoRelayoutTried = useRef(false);
  // 1인칭 비행 (FR-25): 키보드·마우스가 있는 3D 화면에서만
  const [flight, setFlight] = useState<{ on: boolean; level: number; locked: boolean }>({ on: false, level: 0, locked: false });
  const canFly = typeof matchMedia === 'function' && matchMedia('(pointer: fine) and (hover: hover) and (min-width: 900px)').matches;

  const byId = useMemo(() => new Map((view?.stars ?? []).map((s) => [s.id, s])), [view]);
  const clusters = overview.data?.clusters ?? view?.clusters ?? [];
  const clusterName = (id: string) => clusters.find((c) => c.id === id)?.name ?? t('universe.none');

  // 장면 처리기는 한 번 만들어 두므로 최신 값은 ref로 본다
  const live = useRef({ byId, planets, clusterName, starLevel, focus });
  live.current = { byId, planets, clusterName, starLevel, focus };

  // 장면 만들기 (한 번)
  useEffect(() => {
    let alive = true;
    void (async () => {
      const made = makeScene ? makeScene() : await defaultScene().catch(() => null);
      if (!alive) { made?.dispose(); return; }
      if (!made || !hostRef.current || !labelsRef.current) { setSceneKind('none'); return; }
      made.mount(hostRef.current, labelsRef.current, {
        hover: (id, at) => {
          const tip = tipRef.current;
          if (tip) tip.style.transform = `translate(${at.x + 14}px, ${at.y + 14}px)`;
          const L = live.current;
          if (!id) { setHover(null); return; }
          if (id.startsWith('chunk:')) {
            const pl = L.planets.find((x) => `chunk:${x.id}` === id);
            setHover(pl ? { title: pl.label, sub: pl.text } : null);
            return;
          }
          const st = L.byId.get(id);
          setHover((h) => (st ? (h?.title === st.title ? h : { title: st.title, sub: L.clusterName(st.clusterId) }) : null));
        },
        select: (id) => { setHover(null); setSelected(id); if (!id) setStarLevel(null); },
        enter: (cid) => { setStarLevel(null); setSelected(null); setFocus(cid); },
        enterStar: (id) => enterStar(id),
        planet: (chunkId) => { const L = live.current; if (L.starLevel) nav(`/items/${encodeURIComponent(L.starLevel)}?chunk=${encodeURIComponent(chunkId)}`); },
        flight: (s) => setFlight(s),
      });
      made.setOptions({ autoRotate: !reducedMotion(), links: true, reducedMotion: reducedMotion() });
      sceneRef.current = made;
      // 가짜 API 빌드에서만: E2E가 프레임 속도·별 위치를 읽게
      const w = window as unknown as { __dmiMock?: unknown; __dmiScene?: SceneRenderer };
      if (w.__dmiMock) w.__dmiScene = made;
      setSceneKind(made.kind);
    })();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => sceneRef.current?.resize()) : null;
    if (hostRef.current) ro?.observe(hostRef.current);
    return () => { alive = false; ro?.disconnect(); sceneRef.current?.dispose(); sceneRef.current = null; };
  }, [makeScene]); // 장면은 한 번만 만든다

  function enterStar(id: string) {
    const st = live.current.byId.get(id);
    if (!st) return;
    setFocus(st.clusterId);
    setSelected(id);
    setStarLevel(id);
  }

  const highlightFor = (cid: string | null) => (cid && view ? new Set(view.stars.filter((x) => x.clusterId === cid).map((x) => x.id)) : null);

  /** 우주 검색 (FR-23): 하이브리드 검색 결과 중 우주에 있는 별을 반짝이고 1위로 카메라를 옮긴다 */
  const searchUniverse = useMutation({
    mutationFn: (q: string) => api.search({ q }),
    onSuccess: (r, q) => {
      const ids = r.results.map((h) => h.item.id).filter((id) => byId.has(id));
      setFound({ q, ids });
      setStarLevel(null);
      setTime(null);
      if (!ids.length) { sceneRef.current?.highlight(highlightFor(focus)); return; }
      setFocus(null);
      sceneRef.current?.highlight(new Set(ids));
      setSelected(ids[0]!);
    },
    onError: (e) => toast(errText(e), 'error'),
  });
  const clearSearch = () => { setFound(null); setUq(''); setSelected(null); sceneRef.current?.highlight(highlightFor(focus)); };

  // 데이터 → 장면
  useEffect(() => {
    const s = sceneRef.current;
    if (!sceneReady || !s || !view) return;
    s.setData(toSceneData(view.stars, view.clusters, view.links, t('universe.none'), (n) => t('universe.count', { n })));
    s.highlight(highlightFor(focus));
    if (starLevel && planets.length) s.showPlanets(starLevel, planets);
  }, [sceneReady, view]); // 데이터가 바뀔 때만

  useEffect(() => { sceneRef.current?.setOptions({ autoRotate }); }, [autoRotate, sceneReady]);
  useEffect(() => { sceneRef.current?.setOptions({ links }); }, [links, sceneReady]);
  useEffect(() => { sceneRef.current?.setOptions({ flat }); }, [flat, sceneReady]);
  useEffect(() => { sceneRef.current?.reveal(time); }, [time, sceneReady, view]);
  // 재생: 약 6초에 걸쳐 처음부터 끝까지 (움직임 줄이기면 바로 끝으로)
  useEffect(() => {
    if (!playing || !view) return;
    const n = view.stars.length;
    if (reducedMotion()) { setTime(null); setPlaying(false); return; }
    const t0 = performance.now(), from = time !== null && time < n ? time : 0;
    let raf = 0;
    const step = () => {
      const k = Math.min(n, Math.round(from + ((performance.now() - t0) / 6000) * n));
      setTime(k);
      if (k < n) raf = requestAnimationFrame(step); else { setPlaying(false); }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]); // 재생을 누를 때만
  useEffect(() => {
    const s = sceneRef.current;
    if (!s || !view) return;
    if (focus) setFound(null);
    s.highlight(found && !focus ? new Set(found.ids) : highlightFor(focus));
    s.focus(focus ? { cluster: focus } : null);
    if (selected) s.focus({ star: selected });
  }, [focus]); // 성단이 바뀔 때만
  const wasSelected = useRef(false);
  useEffect(() => {
    if (selected) sceneRef.current?.focus({ star: selected });
    // 패널을 닫으면 고른 별 표시를 지우고 원래 보던 곳(성단·전체)으로
    else if (wasSelected.current) sceneRef.current?.focus(focus ? { cluster: focus } : null);
    wasSelected.current = !!selected;
  }, [selected]); // 고른 별이 바뀔 때만
  useEffect(() => { sceneRef.current?.showPlanets(starLevel, starLevel ? planets : null); }, [starLevel, planets]);

  /** Esc·경로: 한 단계 나가기 (행성 → 별 패널 → 성단 → 우주) */
  const up = useCallback(() => {
    if (starLevel) setStarLevel(null);
    else if (selected) setSelected(null);
    else if (found) clearSearch();
    else if (focus) setFocus(null);
  }, [starLevel, selected, focus, found]); // clearSearch는 매번 새로 만들어진다
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 비행 중 Esc는 비행만 끝낸다 (패널은 그대로)
      if (e.key !== 'Escape' || document.querySelector('.modal-bg.on, [role="dialog"][aria-modal="true"], .u-flight')) return;
      up();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [up]);

  const runRelayout = useCallback(async (auto: boolean) => {
    if (relayout !== null) return;
    setRelayout(0);
    try {
      const r = await relayoutUniverse(api, layout ?? inlineLayoutRunner(), (p) => { if (p.phase === 'compute') setRelayout(Math.round(p.ratio * 90)); if (p.phase === 'save') setRelayout(90 + Math.round((p.done / p.total) * 10)); });
      await qc.invalidateQueries({ queryKey: ['universe'] });
      if (!auto || r.saved) toast(t('universe.relayoutDone'), 'done');
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) toast(errText(e), 'error');
    } finally {
      setRelayout(null);
    }
  }, [api, layout, qc, relayout]); // toast·t는 매번 새로 만들어진다

  // 항목이 20% 늘었으면 들어올 때 한 번 알아서 다시 배치 (P12: 계산은 이 브라우저에서)
  useEffect(() => {
    if (!overview.data?.relayout.suggested || autoRelayoutTried.current || sceneKind === 'loading') return;
    autoRelayoutTried.current = true;
    void runRelayout(true);
  }, [overview.data, sceneKind, runRelayout]);

  const total = overview.data?.total ?? 0;
  const focusCluster = focus ? clusters.find((c) => c.id === focus) : null;
  const sel = selected ? byId.get(selected) ?? null : null;
  const starOpen = starLevel ? byId.get(starLevel) ?? null : null;
  const empty = overview.isSuccess && total === 0;

  return (
    <section className="universe" aria-labelledby="u-title" data-renderer={sceneKind}>
      <div className="u-canvas" ref={hostRef} hidden={listView} />
      <div className="u-labels" ref={labelsRef} aria-hidden="true" hidden={listView} />
      <div className="u-top">
        <div className="u-title">
          <h1 id="u-title"><FormattedMessage id="universe.title" /></h1>
          <p><FormattedMessage id={sceneKind === 'canvas2d' || flat ? 'universe.sub2d' : 'universe.sub'} /></p>
        </div>
        {total > 0 && !listView && (
          <form className="u-search" role="search" onSubmit={(e) => { e.preventDefault(); const v = uq.trim(); if (v) searchUniverse.mutate(v); else clearSearch(); }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            <label htmlFor="u-q" className="sr"><FormattedMessage id="universe.search" /></label>
            <input id="u-q" type="search" value={uq} onChange={(e) => { setUq(e.target.value); if (!e.target.value) clearSearch(); }} placeholder={t('universe.searchPlaceholder')} enterKeyHint="search" />
          </form>
        )}
      </div>
      {found && (
        <p className="u-found" role="status">
          {found.ids.length ? <FormattedMessage id="universe.found" values={{ n: found.ids.length, q: found.q }} /> : <FormattedMessage id="universe.notFound" values={{ q: found.q }} />}
          {' '}<button type="button" onClick={clearSearch}><FormattedMessage id="universe.clearSearch" /></button>
        </p>
      )}
      <nav className="u-crumb" aria-label={t('universe.path')}>
        {focusCluster ? (
          <>
            <button type="button" onClick={() => { setStarLevel(null); setSelected(null); setFocus(null); }}><FormattedMessage id="universe.all" /></button>
            <span aria-hidden="true">›</span>
            {starOpen ? (
              <>
                <button type="button" onClick={() => { setStarLevel(null); setSelected(null); }}>{focusCluster.name ?? t('universe.none')}</button>
                <span aria-hidden="true">›</span>
                <b aria-current="location">{starOpen.title}</b>
                <span>· <FormattedMessage id="universe.planets" values={{ n: planets.length }} /></span>
              </>
            ) : (
              <>
                <b aria-current="location">{focusCluster.name ?? t('universe.none')}</b>
                <span>· <FormattedMessage id="universe.count" values={{ n: focusCluster.count }} /></span>
              </>
            )}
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
      {sceneKind === 'none' && !empty && !listView && (
        <div className="u-empty" role="alert"><h2><FormattedMessage id="universe.noWebgl" /></h2></div>
      )}
      {stars.data?.truncated && !clusterStars.data && !listView && <p className="u-note"><FormattedMessage id="universe.truncated" values={{ n: stars.data.stars.length }} /></p>}

      {listView && view && <UniverseList stars={view.stars} clusters={clusters} noneName={t('universe.none')} />}

      {flight.on && (
        <div className="u-flight" role="status" aria-live="polite">
          <span className="u-cross" aria-hidden="true" />
          <p className="u-flight-help">
            <FormattedMessage id={flight.locked ? 'universe.fly.help' : 'universe.fly.helpDrag'} />
            {' · '}<FormattedMessage id="universe.fly.speed" values={{ n: flight.level + 1 }} />
          </p>
          <button type="button" className="u-btn" onClick={() => sceneRef.current?.fly?.(false)}><FormattedMessage id="universe.fly.exit" /></button>
        </div>
      )}
      {total > 0 && (
        <div className="u-controls" role="toolbar" aria-label={t('universe.controls')}>
          {sceneKind !== 'canvas2d' && !listView && <button className="u-btn" type="button" aria-pressed={autoRotate} onClick={() => setAutoRotate((v) => !v)}><FormattedMessage id="universe.rotate" /></button>}
          {sceneKind !== 'canvas2d' && !listView && <button className="u-btn" type="button" aria-pressed={flat} onClick={() => setFlat((v) => !v)}><FormattedMessage id="universe.flat" /></button>}
          {!listView && <button className="u-btn" type="button" aria-pressed={links} onClick={() => setLinks((v) => !v)}><FormattedMessage id="universe.links" /></button>}
          {canFly && sceneKind === 'webgl' && !listView && !flat && sceneRef.current?.fly && (
            <button className="u-btn" type="button" aria-pressed={flight.on} onClick={() => sceneRef.current?.fly?.(!flight.on)}><FormattedMessage id="universe.fly" /></button>
          )}
          {!listView && <button className="u-btn" type="button" onClick={() => { setStarLevel(null); setSelected(null); setFocus(null); sceneRef.current?.focus(null); }}><FormattedMessage id="universe.reset" /></button>}
          <button className="u-btn" type="button" aria-pressed={listView} onClick={() => setListView((v) => !v)}><FormattedMessage id="universe.listView" /></button>
          {!listView && (
            <button className="u-btn" type="button" disabled={relayout !== null} onClick={() => void runRelayout(false)}>
              {relayout === null ? <FormattedMessage id="universe.relayout" /> : <FormattedMessage id="universe.relayouting" values={{ pct: relayout }} />}
            </button>
          )}
        </div>
      )}
      {total > 1 && !listView && view && view.stars.length > 1 && (
        <div className="u-time">
          <button type="button" className="u-btn" onClick={() => { if (playing) setPlaying(false); else { if (time === null || time >= view.stars.length) setTime(0); setPlaying(true); } }} aria-pressed={playing}>
            <FormattedMessage id={playing ? 'universe.time.pause' : 'universe.time.play'} />
          </button>
          <label htmlFor="u-time" className="sr"><FormattedMessage id="universe.time" /></label>
          <input id="u-time" type="range" min={1} max={view.stars.length} value={time ?? view.stars.length} onChange={(e) => { setPlaying(false); const k = Number(e.target.value); setTime(k >= view.stars.length ? null : k); }}
            aria-valuetext={t('universe.time.value', { n: time ?? view.stars.length, date: intl.formatDate(view.stars[Math.max(0, (time ?? view.stars.length) - 1)]!.createdAt, { year: 'numeric', month: 'short', day: 'numeric' }) })} />
          <span className="u-time-date" aria-hidden="true">{intl.formatDate(view.stars[Math.max(0, (time ?? view.stars.length) - 1)]!.createdAt, { year: 'numeric', month: 'short', day: 'numeric' })}</span>
        </div>
      )}
      <p className="u-live sr" aria-live="polite">{relayout !== null ? t('universe.relayouting', { pct: relayout }) : ''}</p>

      {total > 0 && clusters.length > 0 && !sel && !listView && (
        <details className="u-legend" open={wide() && !touchFirst()}>
          <summary><b><FormattedMessage id="universe.legend.count" values={{ stars: total, clusters: clusters.length }} /></b></summary>
          <ul>
            {clusters.slice(0, 12).map((c) => (
              <li key={c.id}>
                <button type="button" className="row" onClick={() => { setStarLevel(null); setSelected(null); setFocus(c.id); }} aria-pressed={focus === c.id}>
                  <span className="dot" style={{ background: c.color }} />{c.name ?? t('universe.none')}<span className="n">{c.count}</span>
                </button>
              </li>
            ))}
          </ul>
          <span className="hint"><FormattedMessage id="universe.legend.hint" /></span>
        </details>
      )}
      {total > 0 && !listView && <p className="u-help"><FormattedMessage id={touchFirst() ? 'universe.helpTouch' : 'universe.help'} /></p>}

      <div className="u-tip" ref={tipRef} style={{ display: hover && !listView ? 'block' : 'none' }} aria-hidden="true">
        {hover && <>{hover.title}<small>{hover.sub}</small></>}
      </div>

      {sel && !listView && (
        <StarPanel
          star={sel}
          clusterName={clusterName(sel.clusterId)}
          planets={starLevel === sel.id ? planets : null}
          onClose={() => { setStarLevel(null); setSelected(null); }}
          onEnter={() => { setStarLevel(null); setFocus(sel.clusterId); }}
          onEnterStar={() => enterStar(sel.id)}
          onOpen={() => nav(`/items/${encodeURIComponent(sel.id)}`)}
          chunkHref={(chunkId) => `/items/${encodeURIComponent(sel.id)}?chunk=${encodeURIComponent(chunkId)}`}
        />
      )}
    </section>
  );
}

/** 화면 낭독기·키보드용 목록 보기 (설계서 10장 접근성): 성단별로 자료 링크 */
function UniverseList({ stars, clusters, noneName }: { stars: StarDto[]; clusters: ClusterDto[]; noneName: string }) {
  const groups = clusters.map((c) => ({ c, items: stars.filter((s) => s.clusterId === c.id) })).filter((g) => g.items.length);
  return (
    <div className="u-list" role="region" aria-labelledby="u-list-title">
      <h2 id="u-list-title" className="sr"><FormattedMessage id="universe.listView" /></h2>
      {groups.map(({ c, items }) => (
        <section key={c.id} aria-labelledby={`u-list-${c.id}`}>
          <h3 id={`u-list-${c.id}`}><span className="dot" style={{ background: c.color }} aria-hidden="true" />{c.name ?? noneName} <small><FormattedMessage id="universe.count" values={{ n: c.count }} /></small></h3>
          <ul>
            {items.map((s) => <li key={s.id}><Link to={`/items/${encodeURIComponent(s.id)}`}>{s.title}</Link></li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}

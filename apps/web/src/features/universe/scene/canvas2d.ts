import type { ScenePlanet, SceneData, SceneHandlers, SceneOptions, SceneRenderer } from './types';

/**
 * 2D 캔버스 지식 우주 (Day 32): WebGL이 없거나 꺼진 브라우저, 저사양 기기용.
 * 위에서 내려다본 지도(pos2)를 그린다. 끌어서 옮기기, 휠·두 손가락 확대, 누르기·두 번 누르기는 3D와 같은 약속.
 * 바뀐 것이 있을 때만 다시 그린다 (배터리).
 */
export function canvas2dSceneRenderer(): SceneRenderer {
  let host: HTMLElement | null = null;
  let labelsEl: HTMLElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let on: SceneHandlers = {};
  let data: SceneData = { stars: [], clusters: [], links: [] };
  let opts: SceneOptions = { autoRotate: false, links: true, flat: true, reducedMotion: false };
  let index = new Map<string, number>();
  let dim = new Uint8Array(0);
  let planets: { star: number; list: ScenePlanet[] } | null = null;
  let selected = -1;
  let focusCluster: string | null = null;
  let hoverId: string | null = null;
  /** 타임라인: 앞에서 몇 개만 그릴지 */
  let shownCount: number | null = null;
  const labelEls: HTMLDivElement[] = [];
  // 화면 변환: 화면 = (월드 - c) × s + 화면 중앙
  let view = { cx: 0, cy: 0, s: 3 };
  let home = { cx: 0, cy: 0, s: 3 };
  let anim: { from: typeof view; to: typeof view; t0: number } | null = null;
  let raf = 0;
  let dpr = 1;

  const W = () => host?.clientWidth ?? 1, H = () => host?.clientHeight ?? 1;
  const toScreen = (x: number, y: number) => ({ x: (x - view.cx) * view.s + W() / 2, y: (y - view.cy) * view.s + H() / 2 });
  const toWorld = (x: number, y: number) => ({ x: (x - W() / 2) / view.s + view.cx, y: (y - H() / 2) / view.s + view.cy });
  const starR = (size: number) => Math.max(1.6, Math.min(9, (0.5 + size * 0.55) * Math.sqrt(view.s)));
  const planetPos = (k: number, n: number) => {
    const s = data.stars[planets!.star]!;
    const ring = 1 + Math.floor(k / 12), per = Math.min(12, n - (ring - 1) * 12);
    const a = ((k % 12) / per) * Math.PI * 2 + ring * 0.4;
    const r = (14 + ring * 12) / view.s;
    return { x: s.pos2[0] + Math.cos(a) * r, y: s.pos2[1] + Math.sin(a) * r };
  };

  function fit() {
    if (!data.stars.length) { home = { cx: 0, cy: 0, s: Math.min(W(), H()) / 220 }; return; }
    const xs = data.stars.map((s) => s.pos2[0]).sort((a, b) => a - b), ys = data.stars.map((s) => s.pos2[1]).sort((a, b) => a - b);
    const q = (a: number[], p: number) => a[Math.min(a.length - 1, Math.max(0, Math.floor(a.length * p)))]!;
    const x0 = q(xs, 0.02), x1 = q(xs, 0.98), y0 = q(ys, 0.02), y1 = q(ys, 0.98);
    home = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, s: Math.min((W() * 0.8) / Math.max(20, x1 - x0), (H() * 0.72) / Math.max(20, y1 - y0)) };
  }
  function goTo(to: typeof view) {
    if (opts.reducedMotion) { view = { ...to }; anim = null; } else anim = { from: { ...view }, to, t0: performance.now() };
    invalidate();
  }
  function invalidate() { if (!raf && canvas) raf = requestAnimationFrame(draw); }

  function draw(now: number) {
    raf = 0;
    if (!ctx || !canvas) return;
    if (anim) {
      const t = Math.min(1, (now - anim.t0) / 650), e = 1 - (1 - t) ** 3;
      view = { cx: anim.from.cx + (anim.to.cx - anim.from.cx) * e, cy: anim.from.cy + (anim.to.cy - anim.from.cy) * e, s: anim.from.s * (anim.to.s / anim.from.s) ** e };
      if (t < 1) invalidate(); else anim = null;
    }
    const w = W(), h = H();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // 성단 안개
    for (const c of data.clusters) {
      const p = toScreen(c.center2[0], c.center2[1]);
      const r = Math.max(24, c.radius * view.s * 1.3);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, hexA(c.color, focusCluster && focusCluster !== c.id ? 0.03 : 0.13));
      g.addColorStop(1, hexA(c.color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }
    // 연결선
    if (opts.links && data.links.length && shownCount === null) {
      ctx.lineWidth = 1;
      ctx.globalAlpha = dim.some(Boolean) ? 0.1 : 0.22;
      ctx.strokeStyle = '#8FB0D4';
      ctx.beginPath();
      for (const l of data.links) {
        const a = index.get(l.a), b = index.get(l.b);
        if (a === undefined || b === undefined) continue;
        const pa = toScreen(...data.stars[a]!.pos2), pb = toScreen(...data.stars[b]!.pos2);
        ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // 별: 흐린 것 먼저, 밝은 것 나중
    for (const pass of [1, 0]) {
      data.stars.forEach((s, i) => {
        if (dim[i] !== pass || (shownCount !== null && i >= shownCount)) return;
        const p = toScreen(s.pos2[0], s.pos2[1]);
        if (p.x < -10 || p.y < -10 || p.x > w + 10 || p.y > h + 10) return;
        const r = starR(s.size);
        ctx!.globalAlpha = dim[i] ? 0.22 : 0.55 + 0.45 * s.brightness;
        if (!dim[i] && s.brightness > 0.6) {
          const g = ctx!.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
          g.addColorStop(0, hexA(s.color, 0.45)); g.addColorStop(1, hexA(s.color, 0));
          ctx!.fillStyle = g; ctx!.fillRect(p.x - r * 3.2, p.y - r * 3.2, r * 6.4, r * 6.4);
        }
        ctx!.fillStyle = s.color;
        ctx!.beginPath(); ctx!.arc(p.x, p.y, r, 0, Math.PI * 2); ctx!.fill();
      });
    }
    ctx.globalAlpha = 1;
    // 고른 별 고리와 행성(조각)
    if (selected >= 0) {
      const s = data.stars[selected]!, p = toScreen(...s.pos2);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, starR(s.size) + 5, 0, Math.PI * 2); ctx.stroke();
    }
    if (planets) {
      const n = planets.list.length;
      ctx.strokeStyle = 'rgba(255,255,255,.14)';
      const s = data.stars[planets.star]!, c = toScreen(...s.pos2);
      for (let ring = 1; ring <= Math.ceil(n / 12); ring++) { ctx.beginPath(); ctx.arc(c.x, c.y, 14 + ring * 12, 0, Math.PI * 2); ctx.stroke(); }
      planets.list.forEach((pl, k) => {
        const q = planetPos(k, n), p = toScreen(q.x, q.y);
        ctx!.fillStyle = hoverId === `chunk:${pl.id}` ? '#fff' : '#CFE0F2';
        ctx!.beginPath(); ctx!.arc(p.x, p.y, 3.2, 0, Math.PI * 2); ctx!.fill();
      });
    }
    placeLabels();
  }

  function placeLabels() {
    const shown: { x: number; y: number }[] = [];
    const order = data.clusters.map((c, i) => ({ c, i })).sort((a, b) => (b.c.id === focusCluster ? 1 : 0) - (a.c.id === focusCluster ? 1 : 0) || b.c.count - a.c.count);
    for (const { c, i } of order) {
      const el = labelEls[i];
      if (!el) continue;
      const p = toScreen(c.center2[0], c.center2[1]);
      const y = p.y - Math.max(16, c.radius * view.s * 0.9);
      const ok = p.x > 0 && p.x < W() && y > 60 && y < H() - 40 && (!focusCluster || c.id === focusCluster) && shown.length < 10 && shown.every((s) => Math.abs(s.x - p.x) > 90 || Math.abs(s.y - y) > 28);
      el.style.display = ok ? 'block' : 'none';
      if (ok) { shown.push({ x: p.x, y }); el.style.transform = `translate(${p.x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`; }
    }
  }

  function pick(px: number, py: number): { kind: 'star'; i: number } | { kind: 'planet'; id: string } | null {
    if (planets) {
      const n = planets.list.length;
      for (let k = 0; k < n; k++) {
        const q = planetPos(k, n), p = toScreen(q.x, q.y);
        if (Math.hypot(p.x - px, p.y - py) < 10) return { kind: 'planet', id: planets.list[k]!.id };
      }
    }
    let best = -1, bd = Infinity;
    data.stars.forEach((s, i) => {
      if (dim[i] && focusCluster) return;
      const p = toScreen(...s.pos2);
      const d = Math.hypot(p.x - px, p.y - py) - starR(s.size);
      if (d < bd) { bd = d; best = i; }
    });
    return best >= 0 && bd < 12 ? { kind: 'star', i: best } : null;
  }
  function nearestCluster(px: number, py: number): string | null {
    let best: string | null = null, bd = Infinity;
    for (const c of data.clusters) { const p = toScreen(...c.center2); const d = Math.hypot(p.x - px, p.y - py); if (d < bd) { bd = d; best = c.id; } }
    return bd < 160 ? best : null;
  }

  // ── 입력: 끌기(옮기기), 두 손가락(확대), 휠(확대), 누르기, 두 번 누르기 ──
  const pointers = new Map<number, { x: number; y: number }>();
  let down: { x: number; y: number } | null = null;
  let pinch: { d: number; s: number; mid: { x: number; y: number } } | null = null;
  let lastTap = { x: 0, y: 0, t: 0 };
  const local = (e: { clientX: number; clientY: number }) => { const r = host!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const onDown = (e: PointerEvent) => {
    canvas!.setPointerCapture?.(e.pointerId);
    const p = local(e); pointers.set(e.pointerId, p); down = p; anim = null;
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), s: view.s, mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 } }; }
  };
  const onMove = (e: PointerEvent) => {
    const p = local(e);
    const prev = pointers.get(e.pointerId);
    if (prev) {
      pointers.set(e.pointerId, p);
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        zoomAt(pinch.mid.x, pinch.mid.y, (pinch.s * Math.hypot(a!.x - b!.x, a!.y - b!.y)) / pinch.d);
      } else if (pointers.size === 1) {
        view = { ...view, cx: view.cx - (p.x - prev.x) / view.s, cy: view.cy - (p.y - prev.y) / view.s };
        canvas!.style.cursor = 'grabbing';
      }
      invalidate();
      return;
    }
    if (e.pointerType === 'touch') return;
    const hit = pick(p.x, p.y);
    const id = !hit ? null : hit.kind === 'star' ? data.stars[hit.i]!.id : `chunk:${hit.id}`;
    canvas!.style.cursor = id ? 'pointer' : 'grab';
    if (id !== hoverId) { hoverId = id; invalidate(); }
    on.hover?.(id, p);
  };
  const onUp = (e: PointerEvent) => {
    const p = local(e);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    canvas!.style.cursor = 'grab';
    if (down && Math.hypot(p.x - down.x, p.y - down.y) < 6 && pointers.size === 0) {
      const now = performance.now();
      const hit = pick(p.x, p.y);
      if (e.pointerType === 'touch' && now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) {
        enterAt(p, hit); lastTap = { x: 0, y: 0, t: 0 };
      } else {
        lastTap = { ...p, t: now };
        if (hit?.kind === 'planet') on.planet?.(hit.id);
        else on.select?.(hit ? data.stars[hit.i]!.id : null);
      }
    }
    down = null;
  };
  const enterAt = (p: { x: number; y: number }, hit: ReturnType<typeof pick>) => {
    if (hit?.kind === 'star' && focusCluster === data.stars[hit.i]!.clusterId) { on.enterStar?.(data.stars[hit.i]!.id); return; }
    const cid = hit?.kind === 'star' ? data.stars[hit.i]!.clusterId : nearestCluster(p.x, p.y);
    if (cid) on.enter?.(cid);
  };
  const onDbl = (e: MouseEvent) => { const p = local(e); enterAt(p, pick(p.x, p.y)); };
  function zoomAt(x: number, y: number, s: number) {
    const ns = Math.min(80, Math.max(0.4, s));
    const wpt = toWorld(x, y);
    view = { s: ns, cx: wpt.x - (x - W() / 2) / ns, cy: wpt.y - (y - H() / 2) / ns };
  }
  const onWheel = (e: WheelEvent) => { e.preventDefault(); const p = local(e); anim = null; zoomAt(p.x, p.y, view.s * Math.exp(-e.deltaY * 0.0015)); invalidate(); };
  const onLeave = () => { hoverId = null; on.hover?.(null, { x: 0, y: 0 }); invalidate(); };

  function buildLabels() {
    if (!labelsEl) return;
    labelEls.splice(0).forEach((l) => l.remove());
    for (const c of data.clusters) {
      const d = document.createElement('div');
      d.className = 'u-label';
      d.textContent = c.name;
      if (c.sub) { const s = document.createElement('small'); s.textContent = c.sub; d.append(s); }
      d.style.display = 'none';
      labelsEl.append(d);
      labelEls.push(d);
    }
  }

  return {
    kind: 'canvas2d',
    mount(h, labels, handlers) {
      host = h; labelsEl = labels; on = handlers;
      canvas = document.createElement('canvas');
      canvas.style.touchAction = 'none';
      canvas.style.cursor = 'grab';
      canvas.setAttribute('aria-hidden', 'true');
      h.append(canvas);
      ctx = canvas.getContext('2d');
      canvas.addEventListener('pointerdown', onDown);
      canvas.addEventListener('pointermove', onMove);
      canvas.addEventListener('pointerup', onUp);
      canvas.addEventListener('pointercancel', onUp);
      canvas.addEventListener('pointerleave', onLeave);
      canvas.addEventListener('dblclick', onDbl);
      canvas.addEventListener('wheel', onWheel, { passive: false });
      this.resize();
    },
    setData(d) {
      const sel = selected >= 0 ? data.stars[selected]?.id : undefined;
      const first = !data.stars.length;
      data = d;
      index = new Map(d.stars.map((s, i) => [s.id, i]));
      dim = new Uint8Array(d.stars.length);
      selected = sel ? index.get(sel) ?? -1 : -1;
      planets = null;
      buildLabels();
      fit();
      if (first || !focusCluster) view = { ...home };
      invalidate();
    },
    setOptions(o) { opts = { ...opts, ...o }; invalidate(); },
    focus(t) {
      if (!t || 'cluster' in t) { selected = -1; planets = null; }
      if (!t) { focusCluster = null; goTo(home); return; }
      if ('cluster' in t) {
        const c = data.clusters.find((x) => x.id === t.cluster);
        if (!c) return;
        focusCluster = c.id;
        goTo({ cx: c.center2[0], cy: c.center2[1], s: Math.min(40, (Math.min(W(), H()) * 0.34) / Math.max(6, c.radius)) });
        return;
      }
      const i = index.get(t.star);
      if (i === undefined) return;
      if (planets && planets.star !== i) planets = null;
      selected = i;
      const s = data.stars[i]!;
      goTo({ cx: s.pos2[0], cy: s.pos2[1], s: Math.max(view.s, planets ? 14 : 8) });
    },
    reveal(n) { shownCount = n; invalidate(); },
    highlight(ids) { dim = Uint8Array.from(data.stars, (s) => (ids && !ids.has(s.id) ? 1 : 0)); invalidate(); },
    showPlanets(starId, list) {
      const i = starId ? index.get(starId) : undefined;
      planets = i === undefined || !list ? null : { star: i, list: list.slice(0, 36) };
      if (planets) { selected = i!; const s = data.stars[i!]!; goTo({ cx: s.pos2[0], cy: s.pos2[1], s: Math.max(view.s, 14) }); } else invalidate();
    },
    resize() {
      if (!canvas || !host) return;
      dpr = Math.min(devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(W() * dpr); canvas.height = Math.round(H() * dpr);
      canvas.style.width = `${W()}px`; canvas.style.height = `${H()}px`;
      const wasHome = view.cx === home.cx && view.cy === home.cy && view.s === home.s;
      fit();
      if (wasHome && !focusCluster) view = { ...home };
      invalidate();
    },
    dispose() {
      cancelAnimationFrame(raf); raf = 0;
      labelEls.splice(0).forEach((l) => l.remove());
      canvas?.remove(); canvas = null; ctx = null; host = null;
    },
    fps: () => 60,
    screenOf(id) {
      const i = index.get(id);
      if (i === undefined) return null;
      const p = toScreen(...data.stars[i]!.pos2);
      return p.x >= 0 && p.y >= 0 && p.x <= W() && p.y <= H() ? p : null;
    },
  };
}

/** '#RRGGBB' 또는 'hsl(...)' → 투명도 붙인 색 */
function hexA(c: string, a: number): string {
  if (c.startsWith('#') && c.length === 7) {
    const n = parseInt(c.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  if (c.startsWith('hsl(')) return c.replace('hsl(', 'hsla(').replace(')', `, ${a})`);
  return c;
}

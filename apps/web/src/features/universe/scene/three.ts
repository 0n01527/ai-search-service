import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Flight } from './flight';
import type { SceneCluster, SceneData, SceneHandlers, SceneOptions, ScenePlanet, SceneRenderer, SceneStar } from './types';

/**
 * Three.js 지식 우주 (Day 31). 별 5,000개에서 50fps를 목표로:
 * - 별 몸통은 InstancedMesh 하나(그리기 호출 1번), 빛은 Points + 작은 셰이더 하나
 * - 연결선은 LineSegments 하나, 성단 안개는 스프라이트
 * - 고르기는 화면 좌표에서 가장 가까운 별(작은 별도 누르기 쉽게), 라벨은 HTML로 가까운 성단 몇 개만
 */

const NIGHT = 0x0c1522;
const HOME = new THREE.Vector3(0, 70, 215);
const EASE = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const GLOW_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / -mv.z, 1.5, 96.0);
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float core = smoothstep(0.32, 0.0, r);
  float halo = pow(1.0 - r, 2.4) * 0.6;
  gl_FragColor = vec4(vColor * (core + halo) + vec3(core * 0.55), (core + halo) * vAlpha);
}`;

function glowTexture(): THREE.Texture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, 'rgba(255,255,255,.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function threeSceneRenderer(): SceneRenderer {
  let host: HTMLElement | null = null;
  let labelsEl: HTMLElement | null = null;
  let on: SceneHandlers = {};
  let renderer: THREE.WebGLRenderer | null = null;
  let controls: OrbitControls | null = null;
  let raf = 0;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(NIGHT, 0.0022);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 4000);
  camera.position.copy(HOME);
  const world = new THREE.Group();
  scene.add(world);

  let data: SceneData = { stars: [], clusters: [], links: [] };
  let opts: SceneOptions = { autoRotate: true, links: true, flat: false, reducedMotion: false };
  let index = new Map<string, number>();
  let clusterIndex = new Map<string, number>();
  let dim: Uint8Array = new Uint8Array(0);
  /** 지금 그려진 좌표 (3D ↔ 2D 사이를 오갈 때 보간) */
  let cur = new Float32Array(0);
  let morph: { from: Float32Array; to: Float32Array; t0: number } | null = null;
  let tween: { fromPos: THREE.Vector3; toPos: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3; t0: number } | null = null;
  let focusCluster: string | null = null;
  /** 처음 자리: 별들의 가운데를 보고, 별 95%가 화면에 들어오는 거리 */
  let homeDist = HOME.length();
  const homeTarget = new THREE.Vector3();
  let framed = false;
  let hoverId: string | null = null;

  let body: THREE.InstancedMesh | null = null;
  let glow: THREE.Points | null = null;
  let lines: THREE.LineSegments | null = null;
  const halos: THREE.Sprite[] = [];
  const labelEls: HTMLDivElement[] = [];
  const tex = glowTexture();
  // 고른 별 표시: 고리 스프라이트 하나
  const ring = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d')!;
    g.strokeStyle = '#ffffff'; g.lineWidth = 3;
    g.beginPath(); g.arc(32, 32, 27, 0, Math.PI * 2); g.stroke();
    const t = new THREE.CanvasTexture(cv);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, opacity: 0.9 }));
    s.visible = false;
    s.renderOrder = 10;
    return s;
  })();
  scene.add(ring);
  let selectedIdx = -1;
  // 행성(조각): 고른 별 둘레를 천천히 돈다
  const planetGroup = new THREE.Group();
  scene.add(planetGroup);
  let planetList: ScenePlanet[] = [];
  let planetStar = -1;
  const planetMat = new THREE.MeshBasicMaterial({ color: 0xcfe0f2 });
  const planetHot = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const planetGeo = new THREE.IcosahedronGeometry(1, 1);
  const PLANETS_MAX = 36;
  function planetLocal(k: number, n: number, t: number): [number, number, number] {
    const ring = 1 + Math.floor(k / 12), per = Math.min(12, n - (ring - 1) * 12);
    const a = ((k % 12) / per) * Math.PI * 2 + t * (0.25 / ring) + ring * 0.4;
    const r = 2.6 + ring * 1.6, tilt = 0.35 * ring;
    return [Math.cos(a) * r, Math.sin(a) * r * Math.sin(tilt), Math.sin(a) * r * Math.cos(tilt)];
  }
  function clearPlanets() { planetGroup.clear(); planetList = []; planetStar = -1; }
  const glowMat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 300 } },
    vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });

  // 배경 별 (먼 곳, 한 번만)
  {
    const n = 1400, arr = new Float32Array(n * 3);
    let s = 1234567;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      const r = 700 + rnd() * 900, a = rnd() * Math.PI * 2, b = Math.acos(2 * rnd() - 1);
      arr.set([r * Math.sin(b) * Math.cos(a), r * Math.cos(b), r * Math.sin(b) * Math.sin(a)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const m = new THREE.PointsMaterial({ color: 0x9fb4cc, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.5, fog: false, depthWrite: false });
    scene.add(new THREE.Points(g, m));
  }

  // ── 프레임 속도 ──
  let last = 0, fpsEma = 0;

  const target3 = (s: SceneStar): [number, number, number] => (opts.flat ? [s.pos2[0], 0, s.pos2[1]] : s.pos);
  const center3 = (c: SceneCluster): [number, number, number] => (opts.flat ? [c.center2[0], 0, c.center2[1]] : c.center);

  function writePositions(p: Float32Array) {
    if (!body || !glow) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), v = new THREE.Vector3();
    const gp = glow.geometry.getAttribute('position') as THREE.BufferAttribute;
    data.stars.forEach((s, i) => {
      v.set(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!);
      const k = (0.3 + s.size * 0.32) * (dim[i] ? 0.7 : 1);
      m.compose(v, q, sc.set(k, k, k));
      body!.setMatrixAt(i, m);
      gp.setXYZ(i, v.x, v.y, v.z);
    });
    body.instanceMatrix.needsUpdate = true;
    gp.needsUpdate = true;
    moveLines(p);
  }

  function writeColors() {
    if (!body || !glow) return;
    const c = new THREE.Color();
    const ga = glow.geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    const gc = glow.geometry.getAttribute('aColor') as THREE.BufferAttribute;
    data.stars.forEach((s, i) => {
      c.set(s.color);
      const d = dim[i] ? 0.22 : 1;
      body!.setColorAt(i, c.clone().multiplyScalar(d * (0.75 + 0.25 * s.brightness)));
      gc.setXYZ(i, c.r, c.g, c.b);
      ga.setX(i, dim[i] ? 0.05 : 0.22 + 0.6 * s.brightness);
    });
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    ga.needsUpdate = true;
    gc.needsUpdate = true;
    if (lines) (lines.material as THREE.LineBasicMaterial).opacity = dim.some(Boolean) ? 0.12 : 0.24;
    halos.forEach((h, i) => { const cl = data.clusters[i]!; (h.material as THREE.SpriteMaterial).opacity = focusCluster && focusCluster !== cl.id ? 0.04 : 0.14; });
  }

  /** 선 개수가 같으면 좌표만 바꾼다 (2D 전환·재배치 애니메이션 중 매 프레임) */
  let lineIdx: Uint32Array = new Uint32Array(0);
  function moveLines(p: Float32Array) {
    if (!lines) { rebuildLines(p); return; }
    const a = lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < lineIdx.length; k++) { const i = lineIdx[k]!; a.setXYZ(k, p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!); }
    a.needsUpdate = true;
  }
  function rebuildLines(p: Float32Array) {
    if (lines) { world.remove(lines); lines.geometry.dispose(); (lines.material as THREE.Material).dispose(); lines = null; }
    if (!data.links.length) return;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const c = new THREE.Color();
    for (const l of data.links) {
      const a = index.get(l.a), b = index.get(l.b);
      if (a === undefined || b === undefined) continue;
      idx.push(a, b);
      pos.push(p[a * 3]!, p[a * 3 + 1]!, p[a * 3 + 2]!, p[b * 3]!, p[b * 3 + 1]!, p[b * 3 + 2]!);
      c.set(data.stars[a]!.color); col.push(c.r, c.g, c.b);
      c.set(data.stars[b]!.color); col.push(c.r, c.g, c.b);
    }
    lineIdx = Uint32Array.from(idx);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.24, depthWrite: false, blending: THREE.AdditiveBlending }));
    lines.visible = opts.links;
    world.add(lines);
  }

  function rebuild(old?: Map<string, [number, number, number]>) {
    for (const o of [body, glow]) if (o) { world.remove(o); o.geometry.dispose(); }
    if (lines) { world.remove(lines); lines.geometry.dispose(); (lines.material as THREE.Material).dispose(); lines = null; }
    body?.dispose();
    halos.splice(0).forEach((h) => { world.remove(h); h.material.dispose(); });
    const n = data.stars.length;
    index = new Map(data.stars.map((s, i) => [s.id, i]));
    clusterIndex = new Map(data.clusters.map((c, i) => [c.id, i]));
    dim = new Uint8Array(n);
    cur = new Float32Array(n * 3);
    data.stars.forEach((s, i) => cur.set(target3(s), i * 3));
    body = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, n));
    body.count = n;
    body.frustumCulled = false;
    world.add(body);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(Float32Array.from(data.stars, (s) => (1.2 + s.size) * (2.4 + 2.6 * s.brightness)), 1));
    glow = new THREE.Points(g, glowMat);
    glow.frustumCulled = false;
    world.add(glow);
    for (const c of data.clusters) {
      const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: c.color, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending, fog: true }));
      h.position.set(...center3(c));
      h.scale.setScalar(Math.max(18, c.radius * 2.6));
      halos.push(h);
      world.add(h);
    }
    // 별 95%가 들어오도록 처음 거리를 맞춘다
    if (n) {
      const c = new THREE.Vector3();
      data.stars.forEach((s) => c.add(new THREE.Vector3(...target3(s))));
      c.divideScalar(n);
      const ds = data.stars.map((s) => c.distanceTo(new THREE.Vector3(...target3(s)))).sort((x, y) => x - y);
      const r = Math.max(15, ds[Math.floor(ds.length * 0.95)] ?? 15);
      const prevTarget = homeTarget.clone();
      homeTarget.copy(c);
      homeDist = Math.min(420, Math.max(45, (r / Math.tan((camera.fov * Math.PI) / 360)) * 1.08));
      // 처음이거나, 성단에 들어가 있지 않은데 크기·가운데가 크게 달라졌으면 다시 맞춘다
      const far = camera.position.distanceTo(controls?.target ?? new THREE.Vector3());
      if (controls && (!framed || (!focusCluster && (Math.abs(far - homeDist) / homeDist > 0.35 || prevTarget.distanceTo(c) > r * 0.5)))) {
        if (!framed) { camera.position.copy(HOME).setLength(homeDist).add(c); controls.target.copy(c); } else flyTo([c.x, c.y, c.z], homeDist);
        framed = true;
      }
    }
    // 다시 배치한 뒤라면 예전 자리에서 새 자리로 움직인다 (새 별은 제자리에서)
    if (old && old.size && !opts.reducedMotion) {
      const to = cur.slice();
      data.stars.forEach((s, i) => { const o = old.get(s.id); if (o) cur.set(o, i * 3); });
      morph = { from: cur.slice(), to, t0: performance.now() };
    }
    writePositions(cur);
    writeColors();
    buildLabels();
  }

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

  const v = new THREE.Vector3();
  function project(x: number, y: number, z: number, w: number, h: number): { x: number; y: number; z: number } {
    v.set(x, y, z).project(camera);
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, z: v.z };
  }

  /** 라벨: 화면 안의 성단 중 (크기 ÷ 거리)가 큰 것부터, 서로 겹치지 않게 최대 8개 + 올린 별의 성단 */
  function placeLabels(w: number, h: number) {
    if (!labelEls.length) return;
    const hoverCluster = hoverId ? data.stars[index.get(hoverId) ?? -1]?.clusterId : undefined;
    const cand = data.clusters.map((c, i) => {
      const [x, y, z] = center3(c);
      const p = project(x, opts.flat ? y : y + c.radius * 0.6 + 4, z, w, h);
      const dist = camera.position.distanceTo(v.set(x, y, z));
      const must = c.id === hoverCluster || c.id === focusCluster;
      const visible = p.z < 1 && p.x > 0 && p.x < w && p.y > 60 && p.y < h - 40 && (!focusCluster || c.id === focusCluster || must);
      return { i, p, score: (must ? 1e6 : 0) + Math.sqrt(c.count + 1) / Math.max(1, dist), visible };
    }).sort((a, b) => b.score - a.score);
    const shown: { x: number; y: number }[] = [];
    for (const c of cand) {
      const el = labelEls[c.i]!;
      const ok = c.visible && shown.length < 8 && shown.every((s) => Math.abs(s.x - c.p.x) > 90 || Math.abs(s.y - c.p.y) > 28);
      el.style.display = ok ? 'block' : 'none';
      if (ok) { shown.push(c.p); el.style.transform = `translate(${c.p.x.toFixed(1)}px, ${c.p.y.toFixed(1)}px) translate(-50%, -50%)`; }
    }
  }

  /** 화면 좌표의 행성(조각) */
  function pickPlanet(px: number, py: number): string | null {
    if (!host || planetStar < 0) return null;
    const w = host.clientWidth, h = host.clientHeight, wp = new THREE.Vector3();
    for (let k = 0; k < planetGroup.children.length; k++) {
      planetGroup.children[k]!.getWorldPosition(wp);
      const p = project(wp.x, wp.y, wp.z, w, h);
      if (p.z < 1 && Math.hypot(p.x - px, p.y - py) < 12) return planetList[k]?.id ?? null;
    }
    return null;
  }
  /** 화면 좌표에서 가장 가까운 별 (반지름 14px + 크기) */
  function pickAt(px: number, py: number): number | null {
    if (!host) return null;
    const w = host.clientWidth, h = host.clientHeight;
    let best = -1, bd = Infinity;
    const visible = body?.count ?? data.stars.length;
    for (let i = 0; i < visible; i++) {
      if (dim[i] && focusCluster) continue;
      const p = project(cur[i * 3]!, cur[i * 3 + 1]!, cur[i * 3 + 2]!, w, h);
      if (p.z > 1) continue;
      const d = Math.hypot(p.x - px, p.y - py) - data.stars[i]!.size * 3;
      if (d < bd) { bd = d; best = i; }
    }
    return best >= 0 && bd < 14 ? best : null;
  }
  function nearestCluster(px: number, py: number): string | null {
    if (!host) return null;
    const w = host.clientWidth, h = host.clientHeight;
    let best: string | null = null, bd = Infinity;
    for (const c of data.clusters) {
      const p = project(...center3(c), w, h);
      const d = Math.hypot(p.x - px, p.y - py);
      if (p.z < 1 && d < bd) { bd = d; best = c.id; }
    }
    return bd < 160 ? best : null;
  }

  function flyTo(t: [number, number, number], dist: number) {
    const toT = new THREE.Vector3(...t);
    const dir = opts.flat ? new THREE.Vector3(0, 1, 0.0001).normalize() : camera.position.clone().sub(controls!.target).normalize();
    const toPos = toT.clone().add(dir.multiplyScalar(dist));
    if (opts.reducedMotion) { camera.position.copy(toPos); controls!.target.copy(toT); tween = null; return; }
    tween = { fromPos: camera.position.clone(), toPos, fromT: controls!.target.clone(), toT, t0: performance.now() };
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    if (!renderer || !controls || !host) return;
    if (last) { const dt = now - last; fpsEma = fpsEma ? fpsEma * 0.92 + (1000 / dt) * 0.08 : 1000 / dt; }
    last = now;
    if (tween) {
      const t = Math.min(1, (now - tween.t0) / 900), e = EASE(t);
      camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
      controls.target.lerpVectors(tween.fromT, tween.toT, e);
      if (t >= 1) tween = null;
    }
    if (planetStar >= 0) {
      const t = opts.reducedMotion ? 0 : now / 1000;
      planetGroup.position.set(cur[planetStar * 3]!, cur[planetStar * 3 + 1]!, cur[planetStar * 3 + 2]!);
      planetGroup.children.forEach((m, k) => { m.position.set(...planetLocal(k, planetGroup.children.length, t)); (m as THREE.Mesh).material = hoverId === `chunk:${planetList[k]?.id}` ? planetHot : planetMat; });
    }
    if (selectedIdx >= 0 && ring.visible) {
      ring.position.set(cur[selectedIdx * 3]!, cur[selectedIdx * 3 + 1]!, cur[selectedIdx * 3 + 2]!);
      const k = (0.3 + (data.stars[selectedIdx]?.size ?? 1) * 0.32) * 4.2 * (opts.reducedMotion ? 1 : 1 + Math.sin(now / 260) * 0.08);
      ring.scale.setScalar(k);
    }
    if (morph) {
      const t = Math.min(1, (now - morph.t0) / 800), e = EASE(t);
      for (let i = 0; i < cur.length; i++) cur[i] = morph.from[i]! + (morph.to[i]! - morph.from[i]!) * e;
      writePositions(cur);
      if (t >= 1) morph = null;
    }
    if (flight) {
      const dt = flightLast ? (now - flightLast) / 1000 : 0;
      flightLast = now;
      const p = flight.step([camera.position.x, camera.position.y, camera.position.z], dt);
      camera.position.set(...p);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(flight.pitch, flight.yaw, 0);
    } else controls.update();
    renderer.render(scene, camera);
    placeLabels(host.clientWidth, host.clientHeight);
  }

  // ── 1인칭 비행 (Day 56) ──
  let flight: Flight | null = null;
  let flightLast = 0;
  let locked = false;
  let dragLook: { x: number; y: number } | null = null;
  const notifyFlight = () => on.flight?.({ on: !!flight, level: flight?.level ?? 0, locked });
  const onFlightKey = (e: KeyboardEvent) => {
    if (!flight) return;
    // 잠금 중 Esc는 보통 브라우저가 먹고 pointerlockchange로 온다. 키로 오면(잠금 없음·일부 브라우저) 여기서
    if (e.code === 'Escape' && e.type === 'keydown') { e.stopImmediatePropagation(); stopFlight(); return; }
    const before = flight.level;
    if (flight.key(e.code, e.type === 'keydown')) e.preventDefault();
    if (flight.level !== before) notifyFlight();
  };
  const onFlightMouse = (e: MouseEvent) => {
    if (!flight) return;
    // 브라우저가 가끔 보내는 튀는 값(잠금 원점 기준 수백 px)은 버린다: 한 번에 화면이 홱 돌지 않게
    if (locked) { if (Math.abs(e.movementX) < 300 && Math.abs(e.movementY) < 300) flight.look(e.movementX, e.movementY); }
    else if (dragLook) { flight.look(e.clientX - dragLook.x, e.clientY - dragLook.y); dragLook = { x: e.clientX, y: e.clientY }; }
  };
  const onFlightWheel = (e: WheelEvent) => { if (!flight) return; e.preventDefault(); flight.faster(e.deltaY < 0 ? 1 : -1); notifyFlight(); };
  const onLockChange = () => {
    const was = locked;
    locked = !!renderer && document.pointerLockElement === renderer.domElement;
    // Esc로 잠금이 풀리면 비행도 끝
    if (was && !locked && flight) stopFlight(); else notifyFlight();
  };
  const onBlur = () => flight?.release();
  function startFlight(): boolean {
    if (!renderer || !controls || opts.flat || flight) return !!flight;
    flight = Flight.from([camera.position.x, camera.position.y, camera.position.z], [controls.target.x, controls.target.y, controls.target.z]);
    flightLast = 0; tween = null;
    controls.enabled = false; controls.autoRotate = false;
    window.addEventListener('keydown', onFlightKey);
    window.addEventListener('keyup', onFlightKey);
    window.addEventListener('blur', onBlur);
    document.addEventListener('mousemove', onFlightMouse);
    document.addEventListener('pointerlockchange', onLockChange);
    renderer.domElement.addEventListener('wheel', onFlightWheel, { passive: false });
    renderer.domElement.style.cursor = 'crosshair';
    // 포인터 잠금은 사용자가 누른 직후에만 된다. 안 되면(헤드리스·거절) 끌어서 둘러보기
    try { void (renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* 끌어서 둘러보기 */ }
    notifyFlight();
    return true;
  }
  function stopFlight() {
    if (!flight || !controls) return;
    const aim = flight.aim([camera.position.x, camera.position.y, camera.position.z]);
    flight = null; dragLook = null;
    window.removeEventListener('keydown', onFlightKey);
    window.removeEventListener('keyup', onFlightKey);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('mousemove', onFlightMouse);
    document.removeEventListener('pointerlockchange', onLockChange);
    renderer?.domElement.removeEventListener('wheel', onFlightWheel);
    if (document.pointerLockElement && document.pointerLockElement === renderer?.domElement) document.exitPointerLock?.();
    locked = false;
    controls.target.set(...aim);
    controls.enabled = true;
    controls.autoRotate = opts.autoRotate && !opts.reducedMotion && !opts.flat;
    if (renderer) renderer.domElement.style.cursor = 'grab';
    notifyFlight();
  }

  // ── 입력 ──
  let down: { x: number; y: number; t: number } | null = null;
  let lastTap = { x: 0, y: 0, t: 0 };
  let moveQueued = false;
  let lastMove = { x: 0, y: 0 };
  const local = (e: PointerEvent | MouseEvent) => { const r = host!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const onDown = (e: PointerEvent) => {
    const p = local(e); down = { ...p, t: performance.now() };
    if (flight && !locked) dragLook = { x: e.clientX, y: e.clientY };
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    lastMove = local(e);
    if (moveQueued) return;
    moveQueued = true;
    requestAnimationFrame(() => {
      moveQueued = false;
      const pl = down ? null : pickPlanet(lastMove.x, lastMove.y);
      const i = down || pl ? null : pickAt(lastMove.x, lastMove.y);
      const id = pl ? `chunk:${pl}` : i === null ? null : data.stars[i]!.id;
      if (renderer) renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
      if (id !== hoverId) hoverId = id;
      on.hover?.(id, lastMove);
    });
  };
  const onUp = (e: PointerEvent) => {
    dragLook = null;
    if (flight && locked && host) {
      // 잠금 중에는 화면 가운데(조준점)의 별을 고른다
      const i = pickAt(host.clientWidth / 2, host.clientHeight / 2);
      on.select?.(i === null ? null : data.stars[i]!.id);
      down = null;
      return;
    }
    const p = local(e);
    if (down && Math.hypot(p.x - down.x, p.y - down.y) < 6) {
      const now = performance.now();
      const pl = pickPlanet(p.x, p.y);
      const i = pl ? null : pickAt(p.x, p.y);
      // 터치는 dblclick이 없어서 두 번 탭을 직접 본다
      if (e.pointerType === 'touch' && now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) {
        enterAt(p, i);
        lastTap = { x: 0, y: 0, t: 0 };
      } else {
        lastTap = { ...p, t: now };
        if (pl) on.planet?.(pl); else on.select?.(i === null ? null : data.stars[i]!.id);
      }
    }
    down = null;
  };
  /** 두 번 누르기: 성단 밖이면 성단으로, 그 성단 안의 별이면 별로(행성) 들어간다 */
  const enterAt = (p: { x: number; y: number }, i: number | null) => {
    if (i !== null && focusCluster === data.stars[i]!.clusterId) { on.enterStar?.(data.stars[i]!.id); return; }
    const cid = i !== null ? data.stars[i]!.clusterId : nearestCluster(p.x, p.y);
    if (cid) on.enter?.(cid);
  };
  const onDbl = (e: MouseEvent) => { const p = local(e); if (!pickPlanet(p.x, p.y)) enterAt(p, pickAt(p.x, p.y)); };
  const onLeave = () => { hoverId = null; on.hover?.(null, { x: 0, y: 0 }); };
  const onVisibility = () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf && renderer) { last = 0; raf = requestAnimationFrame(frame); }
  };

  return {
    kind: 'webgl',
    mount(h, labels, handlers) {
      host = h; labelsEl = labels; on = handlers;
      const mobile = matchMedia('(max-width: 639px)').matches;
      renderer = new THREE.WebGLRenderer({ antialias: devicePixelRatio < 2, alpha: true, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.style.touchAction = 'none';
      renderer.domElement.style.cursor = 'grab';
      renderer.domElement.setAttribute('aria-hidden', 'true');
      h.append(renderer.domElement);
      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.minDistance = 6;
      controls.maxDistance = 520;
      controls.rotateSpeed = 0.6;
      controls.zoomSpeed = 0.9;
      controls.autoRotateSpeed = 0.45;
      controls.autoRotate = opts.autoRotate && !opts.reducedMotion;
      const el = renderer.domElement;
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointerleave', onLeave);
      el.addEventListener('dblclick', onDbl);
      document.addEventListener('visibilitychange', onVisibility);
      buildLabels();
      this.resize();
      raf = requestAnimationFrame(frame);
    },
    setData(d) {
      const sel = selectedIdx >= 0 ? data.stars[selectedIdx]?.id : undefined;
      const old = new Map<string, [number, number, number]>(data.stars.map((s, i) => [s.id, [cur[i * 3]!, cur[i * 3 + 1]!, cur[i * 3 + 2]!]]));
      data = d;
      rebuild(old);
      selectedIdx = sel ? index.get(sel) ?? -1 : -1;
      ring.visible = selectedIdx >= 0;
      clearPlanets();
    },
    setOptions(o) {
      if (o.flat && flight) stopFlight();
      const prevFlat = opts.flat;
      opts = { ...opts, ...o };
      if (controls) controls.autoRotate = opts.autoRotate && !opts.reducedMotion && !opts.flat;
      if (lines) lines.visible = opts.links;
      if (o.flat !== undefined && o.flat !== prevFlat && data.stars.length) {
        const to = new Float32Array(cur.length);
        data.stars.forEach((s, i) => to.set(target3(s), i * 3));
        if (opts.reducedMotion) { cur = to; writePositions(cur); } else morph = { from: cur.slice(), to, t0: performance.now() };
        halos.forEach((hl, i) => hl.position.set(...center3(data.clusters[i]!)));
        this.focus(focusCluster ? { cluster: focusCluster } : null);
      }
    },
    focus(t) {
      if (!controls) return;
      if (flight) {
        // 비행 중 별을 고르면 표시만 하고 계속 난다 (카메라를 빼앗지 않는다)
        if (t && 'star' in t) { const i = index.get(t.star); if (i !== undefined) { selectedIdx = i; ring.visible = true; } return; }
        if (!t && selectedIdx >= 0) { ring.visible = false; selectedIdx = -1; return; }
        stopFlight();
      }
      if (!t || 'cluster' in t) { ring.visible = false; selectedIdx = -1; clearPlanets(); }
      if (!t) {
        focusCluster = null;
        flyTo([homeTarget.x, opts.flat ? 0 : homeTarget.y, homeTarget.z], homeDist * (opts.flat ? 1.1 : 1));
      } else if ('cluster' in t) {
        const c = data.clusters[clusterIndex.get(t.cluster) ?? -1];
        if (!c) return;
        focusCluster = c.id;
        flyTo(center3(c), Math.max(32, c.radius * 3.4));
      } else {
        const i = index.get(t.star);
        if (i === undefined) return;
        if (planetStar >= 0 && planetStar !== i) clearPlanets();
        selectedIdx = i; ring.visible = true;
        flyTo([cur[i * 3]!, cur[i * 3 + 1]!, cur[i * 3 + 2]!], planetStar >= 0 ? 22 : focusCluster ? 26 : 48);
      }
      if (controls) controls.autoRotateSpeed = focusCluster ? 0.25 : 0.45;
    },
    reveal(n) {
      if (!body || !glow) return;
      const k = n === null ? data.stars.length : Math.max(0, Math.min(data.stars.length, n));
      body.count = k;
      glow.geometry.setDrawRange(0, k);
      if (lines) lines.visible = opts.links && n === null;
    },
    showPlanets(starId, list) {
      clearPlanets();
      const i = starId ? index.get(starId) : undefined;
      if (i === undefined || !list?.length) return;
      planetStar = i;
      planetList = list.slice(0, PLANETS_MAX);
      for (let k = 0; k < planetList.length; k++) { const m = new THREE.Mesh(planetGeo, planetMat); m.scale.setScalar(0.32); planetGroup.add(m); }
      selectedIdx = i; ring.visible = true;
      flyTo([cur[i * 3]!, cur[i * 3 + 1]!, cur[i * 3 + 2]!], 22);
    },
    highlight(ids) {
      dim = Uint8Array.from(data.stars, (s) => (ids && !ids.has(s.id) ? 1 : 0));
      writePositions(cur);
      writeColors();
    },
    resize() {
      if (!renderer || !host) return;
      const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      // 점 크기 보정: 화면 높이 / (2·tan(fov/2)) × 픽셀 비율
      glowMat.uniforms.uScale!.value = (h * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360)) * 0.5;
    },
    dispose() {
      stopFlight();
      cancelAnimationFrame(raf); raf = 0;
      document.removeEventListener('visibilitychange', onVisibility);
      controls?.dispose();
      labelEls.splice(0).forEach((l) => l.remove());
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
      });
      tex.dispose();
      renderer?.dispose();
      renderer?.domElement.remove();
      renderer = null; controls = null; host = null;
    },
    fps() { return Math.round(fpsEma); },
    fly(onOff) { if (onOff) return startFlight(); stopFlight(); return false; },
    screenOf(id) {
      const i = index.get(id);
      if (i === undefined || !host) return null;
      const p = project(cur[i * 3]!, cur[i * 3 + 1]!, cur[i * 3 + 2]!, host.clientWidth, host.clientHeight);
      return p.z < 1 && p.x >= 0 && p.y >= 0 && p.x <= host.clientWidth && p.y <= host.clientHeight ? { x: p.x, y: p.y } : null;
    },
  };
}

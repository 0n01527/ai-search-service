import type { Category, CategoryId, ItemId, Layout, User, UserId } from '../domain/types';
import { MS } from '../domain/util';
import type { Clock } from '../ports/system';
import type { CategoryRepository, ItemRepository, SettingsStore, UniverseRow } from '../ports/storage';
import { needsRelayout } from '../layout/math';
import type { ItemLinks, VectorIndex } from '../ports/search';
import { categoryColor } from './classify';

/**
 * 지식 우주 (FR-23). 좌표 공간: 3D는 반지름 약 100의 구, 2D 지도는 [-100, 100] 정사각형.
 * 무거운 전체 재배치(UMAP)는 브라우저가 하고, Worker는 새 항목을 이웃 근처에 놓기만 한다 (D-29).
 */
export const UNIVERSE = {
  radius: 100,
  /** 연결선: 항목마다 가장 비슷한 3개, 유사도 0.75 이상 */
  linkTop: 3,
  linkMin: 0.75,
  /** 새 항목은 비슷한 5개 좌표 평균 근처에 */
  neighbours: 5,
  /** 이웃 평균에서 벗어나는 거리 (겹치지 않게) */
  jitter: 4,
  /** 밝기: 최근 7일 */
  recentDays: 7,
  /** 별 단계에서 한 번에 보내는 최대 개수 (그 이상은 성단 단위로 들어가서 본다) */
  maxStars: 3000,
} as const;

export interface UniverseDeps {
  items: ItemRepository;
  categories: CategoryRepository;
  vectors: VectorIndex;
  links: ItemLinks;
  settings: SettingsStore;
  clock: Clock;
}

/** 마지막 재배치 기록 (설정 저장소 universe_layout:<userId>) */
export interface RelayoutInfo { basedOn: number | null; at: number | null; method: 'umap' | 'pca' | null; suggested: boolean }

export interface Vec3 { x: number; y: number; z: number }
export interface Cluster {
  /** 카테고리 id, 미분류는 'none' */
  id: CategoryId | 'none';
  name: string | null;
  color: string;
  center: Vec3;
  center2: { x: number; y: number };
  /** 성단 크기 (중심에서 별까지 거리의 90% 분위) */
  radius: number;
  count: number;
}
export interface Star {
  id: ItemId;
  title: string;
  kind: UniverseRow['kind'];
  clusterId: CategoryId | 'none';
  color: string;
  pos: Vec3;
  pos2: { x: number; y: number };
  /** 크기 = 본문 길이의 로그 (0.6 ~ 2.4) */
  size: number;
  /** 밝기 = 최근 7일이면 1 → 0.6, 그 전은 0.45 */
  brightness: number;
  /** 좌표가 아직 없어 임시 자리에 놓였는지 */
  provisional: boolean;
  /** 저장한 때 (타임라인) */
  createdAt: number;
}
export interface Link { a: ItemId; b: ItemId; score: number }

export type UniverseView =
  | { level: 'universe'; clusters: Cluster[]; total: number; laidOut: number; relayout: RelayoutInfo }
  | { level: 'cluster' | 'stars'; clusters: Cluster[]; stars: Star[]; links: Link[]; total: number; truncated: boolean };

// ── 작은 수학 도우미 (결정적: 같은 입력이면 같은 좌표) ──

/** 문자열 → [0, 1) 난수 몇 개 (FNV-1a + xorshift) */
export function hashUnit(s: string, n: number): number[] {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0;
    out.push(h / 2 ** 32);
  }
  return out;
}

/** 구 위의 고른 점 (피보나치 나선): k번째 / n개 */
export function spherePoint(k: number, n: number, r: number): Vec3 {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const y = n <= 1 ? 0 : 1 - (2 * (k + 0.5)) / n;
  const rr = Math.sqrt(Math.max(0, 1 - y * y));
  const t = golden * k;
  return { x: Math.cos(t) * rr * r, y: y * r, z: Math.sin(t) * rr * r };
}

/** 2D 원판 위의 고른 점 (해바라기 배치) */
function diskPoint(k: number, n: number, r: number): { x: number; y: number } {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const rr = r * Math.sqrt((k + 0.5) / Math.max(1, n));
  return { x: Math.cos(golden * k) * rr, y: Math.sin(golden * k) * rr };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 100) / 100;

/** 이웃 좌표 평균 + 작은 흔들림. 반지름 밖으로 나가지 않게 자른다 */
export function nearNeighbours(id: string, neighbours: Layout[]): Layout {
  const n = neighbours.length;
  const avg = (f: (l: Layout) => number) => neighbours.reduce((s, l) => s + f(l), 0) / n;
  const [a = 0, b = 0, c = 0, d = 0, e = 0] = hashUnit(id, 5);
  const j = UNIVERSE.jitter;
  // 구 안의 방향 하나를 골라 jitter만큼
  const th = a * 2 * Math.PI, ph = Math.acos(2 * b - 1), rr = j * (0.5 + c / 2);
  const p = { x: avg((l) => l.x) + rr * Math.sin(ph) * Math.cos(th), y: avg((l) => l.y) + rr * Math.cos(ph), z: avg((l) => l.z) + rr * Math.sin(ph) * Math.sin(th) };
  const len = Math.hypot(p.x, p.y, p.z);
  const k = len > UNIVERSE.radius * 1.1 ? (UNIVERSE.radius * 1.1) / len : 1;
  return {
    x: round(p.x * k), y: round(p.y * k), z: round(p.z * k),
    x2: round(clamp(avg((l) => l.x2) + (d - 0.5) * j, -UNIVERSE.radius, UNIVERSE.radius)),
    y2: round(clamp(avg((l) => l.y2) + (e - 0.5) * j, -UNIVERSE.radius, UNIVERSE.radius)),
  };
}

/** 좌표가 없는 성단의 자리: 성단 id로 정한 구 위의 점 (재배치 전에도 성단끼리 겹치지 않게) */
function fallbackCenter(k: number, n: number): { c: Vec3; c2: { x: number; y: number } } {
  return { c: spherePoint(k, Math.max(n, 1), UNIVERSE.radius * 0.6), c2: diskPoint(k, Math.max(n, 1), UNIVERSE.radius * 0.7) };
}

/** 성단 안에서 좌표가 없는 별의 임시 자리 (성단 중심 주변) */
function provisionalAround(id: string, c: Vec3, c2: { x: number; y: number }, r: number): Layout {
  const [a = 0, b = 0, d = 0, e = 0, f = 0] = hashUnit(id, 5);
  const th = a * 2 * Math.PI, ph = Math.acos(2 * b - 1), rr = r * Math.cbrt(d);
  return {
    x: round(c.x + rr * Math.sin(ph) * Math.cos(th)), y: round(c.y + rr * Math.cos(ph)), z: round(c.z + rr * Math.sin(ph) * Math.sin(th)),
    x2: round(clamp(c2.x + (e - 0.5) * 2 * r, -UNIVERSE.radius, UNIVERSE.radius)), y2: round(clamp(c2.y + (f - 0.5) * 2 * r, -UNIVERSE.radius, UNIVERSE.radius)),
  };
}

export function starSize(textLength: number): number {
  return round(clamp(0.6 + Math.log10(1 + Math.max(0, textLength) / 200) * 0.6, 0.6, 2.4));
}
export function starBrightness(createdAt: number, now: number): number {
  const age = now - createdAt;
  const week = UNIVERSE.recentDays * MS.day;
  if (age < 0) return 1;
  if (age < week) return round(1 - 0.4 * (age / week));
  return 0.45;
}

// ── 성단 묶기 ──

/** 2단계 카테고리를 최상위 성단으로 접는다: 자식 카테고리 → 부모 */
function clusterOf(cats: Map<string, Category>) {
  return (categoryId: CategoryId | null): CategoryId | 'none' => {
    if (!categoryId) return 'none';
    const c = cats.get(categoryId);
    if (!c) return 'none';
    return c.parentId && cats.has(c.parentId) ? c.parentId : c.id;
  };
}

interface Built { clusters: Cluster[]; byId: Map<string, Cluster>; rows: (UniverseRow & { cluster: CategoryId | 'none' })[] }

function buildClusters(rows: UniverseRow[], cats: Category[]): Built {
  const catMap = new Map(cats.map((c) => [c.id as string, c]));
  const of = clusterOf(catMap);
  const tagged = rows.map((r) => ({ ...r, cluster: of(r.categoryId) }));
  const groups = new Map<string, typeof tagged>();
  for (const r of tagged) { const g = groups.get(r.cluster) ?? []; g.push(r); groups.set(r.cluster, g); }
  // 자리가 정해지는 순서: 큰 성단부터, 같으면 id
  const ids = [...groups.keys()].sort((a, b) => groups.get(b)!.length - groups.get(a)!.length || (a < b ? -1 : 1));
  const clusters: Cluster[] = ids.map((id, k) => {
    const g = groups.get(id)!;
    const placed = g.filter((r) => r.layout);
    const cat = id === 'none' ? null : catMap.get(id)!;
    let center: Vec3, center2: { x: number; y: number }, radius: number;
    if (placed.length) {
      const n = placed.length;
      center = { x: round(placed.reduce((s, r) => s + r.layout!.x, 0) / n), y: round(placed.reduce((s, r) => s + r.layout!.y, 0) / n), z: round(placed.reduce((s, r) => s + r.layout!.z, 0) / n) };
      center2 = { x: round(placed.reduce((s, r) => s + r.layout!.x2, 0) / n), y: round(placed.reduce((s, r) => s + r.layout!.y2, 0) / n) };
      const ds = placed.map((r) => Math.hypot(r.layout!.x - center.x, r.layout!.y - center.y, r.layout!.z - center.z)).sort((a, b) => a - b);
      radius = round(Math.max(4, ds[Math.min(ds.length - 1, Math.floor(ds.length * 0.9))] ?? 0));
    } else {
      const f = fallbackCenter(k, ids.length);
      center = { x: round(f.c.x), y: round(f.c.y), z: round(f.c.z) };
      center2 = { x: round(f.c2.x), y: round(f.c2.y) };
      radius = round(clamp(4 + Math.sqrt(g.length) * 2, 4, 25));
    }
    return { id: id as CategoryId | 'none', name: cat?.name ?? null, color: cat?.color ?? (id === 'none' ? '#8a8f98' : categoryColor(id)), center, center2, radius, count: g.length };
  });
  return { clusters, byId: new Map(clusters.map((c) => [c.id as string, c])), rows: tagged };
}

/**
 * 우주 보기 (FR-23). 단계별로 필요한 만큼만 보낸다:
 * - universe: 성단 중심만 (항목 좌표·연결선 없음)
 * - cluster: 한 성단의 별과 그 안의 연결선
 * - stars: 전체 별 (2D 지도·작은 라이브러리용, 최대 3,000개)
 */
export async function getUniverse(d: UniverseDeps, user: User, q: { level: 'universe' } | { level: 'cluster'; clusterId: string } | { level: 'stars' }): Promise<UniverseView | null> {
  const [rows, cats] = await Promise.all([d.items.universeRows(user.id), d.categories.list(user.id)]);
  const built = buildClusters(rows, cats);
  if (q.level === 'universe') {
    const laidOut = rows.filter((r) => r.layout).length;
    const last = await lastRelayout(d, user.id);
    return { level: 'universe', clusters: built.clusters, total: rows.length, laidOut, relayout: { ...last, suggested: needsRelayout({ total: rows.length, laidOut, basedOn: last.basedOn }) } };
  }
  let pick = built.rows;
  if (q.level === 'cluster') {
    if (!built.byId.has(q.clusterId)) return null;
    pick = pick.filter((r) => r.cluster === q.clusterId);
  }
  // 많으면 최근 것부터 자른다
  const truncated = pick.length > UNIVERSE.maxStars;
  if (truncated) pick = pick.slice(-UNIVERSE.maxStars);
  const now = d.clock.now();
  const stars: Star[] = pick.map((r) => {
    const c = built.byId.get(r.cluster)!;
    const l = r.layout ?? provisionalAround(r.id, c.center, c.center2, c.radius);
    return {
      id: r.id, title: r.title, kind: r.kind, clusterId: r.cluster, color: c.color,
      pos: { x: l.x, y: l.y, z: l.z }, pos2: { x: l.x2, y: l.y2 },
      size: starSize(r.textLength), brightness: starBrightness(r.createdAt, now), provisional: !r.layout, createdAt: r.createdAt,
    };
  });
  const links = pickLinks(await d.links.list(user.id), new Set(stars.map((s) => s.id as string)));
  return { level: q.level, clusters: built.clusters, stars, links, total: rows.length, truncated };
}

/** 양방향으로 합치고, 항목마다 상위 3개(0.75 이상)만, 둘 다 보이는 별일 때만 */
export function pickLinks(all: { itemId: ItemId; otherId: ItemId; score: number }[], visible: Set<string>): Link[] {
  const per = new Map<string, { other: ItemId; score: number }[]>();
  for (const l of all) {
    if (l.score < UNIVERSE.linkMin || l.itemId === l.otherId || !visible.has(l.itemId) || !visible.has(l.otherId)) continue;
    for (const [a, b] of [[l.itemId, l.otherId], [l.otherId, l.itemId]] as const) {
      const xs = per.get(a) ?? [];
      if (!xs.some((x) => x.other === b)) xs.push({ other: b, score: l.score });
      per.set(a, xs);
    }
  }
  const seen = new Map<string, Link>();
  for (const [a, xs] of per) {
    for (const x of xs.sort((p, q) => q.score - p.score).slice(0, UNIVERSE.linkTop)) {
      const [lo, hi] = a < x.other ? [a, x.other] : [x.other, a];
      const key = `${lo}|${hi}`;
      if (!seen.has(key)) seen.set(key, { a: lo as ItemId, b: hi as ItemId, score: round(x.score * 100) / 100 });
    }
  }
  return [...seen.values()].sort((p, q) => q.score - p.score || (p.a < q.a ? -1 : 1));
}

/**
 * 새 항목 자리 잡기 (FR-23): 비슷한 항목 5개(좌표가 있는 것)의 평균 근처.
 * 이웃이 없으면 같은 성단 중심 근처, 그것도 없으면 id로 정한 구 위의 점.
 * 연결선(상위 3개, 0.75 이상)도 함께 기록한다. 임베딩 직후 한 번 부른다.
 */
export async function placeInUniverse(d: Omit<UniverseDeps, 'clock' | 'settings'>, userId: UserId, itemId: ItemId, vector?: Float32Array): Promise<Layout | null> {
  const item = await d.items.get(userId, itemId);
  if (!item || item.trashedAt !== null) return null;
  const vec = vector ?? (await d.vectors.getItemVectors(userId, [itemId])).get(itemId);
  let layout: Layout | null = null;
  if (vec) {
    const hits = (await d.vectors.query(userId, vec, { topK: UNIVERSE.neighbours * 2 + 1, kind: 'item' })).filter((h) => h.itemId !== itemId);
    const others = new Map((await d.items.getMany(userId, hits.map((h) => h.itemId))).filter((i) => i.trashedAt === null).map((i) => [i.id as string, i]));
    const live = hits.filter((h) => others.has(h.itemId));
    await d.links.set(userId, itemId, live.filter((h) => h.score >= UNIVERSE.linkMin).slice(0, UNIVERSE.linkTop).map((h) => ({ otherId: h.itemId, score: h.score })));
    // 이미 자리가 있으면(다시 임베딩) 연결선만 새로 고친다: 우주가 흔들리지 않게
    if (item.layout) return item.layout;
    const near = live.map((h) => others.get(h.itemId)!.layout).filter((l): l is Layout => !!l).slice(0, UNIVERSE.neighbours);
    if (near.length) layout = nearNeighbours(itemId, near);
  }
  if (item.layout) return item.layout;
  if (!layout) {
    const [rows, cats] = await Promise.all([d.items.universeRows(userId), d.categories.list(userId)]);
    const built = buildClusters(rows.filter((r) => r.id !== itemId || r.layout), cats);
    const cid = clusterOf(new Map(cats.map((c) => [c.id as string, c])))(item.categoryId);
    const c = built.byId.get(cid);
    if (c && c.count > 0) layout = provisionalAround(itemId, c.center, c.center2, Math.max(UNIVERSE.jitter, c.radius * 0.6));
    else {
      const [a = 0, b = 0] = hashUnit(itemId, 2);
      const p = spherePoint(Math.floor(a * 997), 997, UNIVERSE.radius * 0.6);
      const q = diskPoint(Math.floor(b * 997), 997, UNIVERSE.radius * 0.7);
      layout = { x: round(p.x), y: round(p.y), z: round(p.z), x2: round(q.x), y2: round(q.y) };
    }
  }
  await d.items.setLayouts(userId, [{ id: itemId, layout }]);
  return layout;
}

/**
 * 브라우저 재배치(UMAP)용 항목 벡터 (Day 30). int8로 양자화해 보낸다 (256차원 → 256바이트).
 * 커서는 항목 생성 순서의 위치.
 */
export async function universeVectors(d: Pick<UniverseDeps, 'items' | 'vectors'>, user: User, q: { cursor?: number; limit?: number }): Promise<{ dim: number; items: { id: ItemId; layout: Layout | null; q8: Int8Array }[]; nextCursor: number | null }> {
  const limit = clamp(q.limit ?? 200, 1, 400);
  const start = Math.max(0, q.cursor ?? 0);
  const rows = await d.items.universeRows(user.id);
  const page = rows.slice(start, start + limit);
  const vecs = await d.vectors.getItemVectors(user.id, page.map((r) => r.id));
  let dim = 0;
  const items = page.flatMap((r) => {
    const v = vecs.get(r.id);
    if (!v) return [];
    dim = v.length;
    return [{ id: r.id, layout: r.layout, q8: quantize(v) }];
  });
  return { dim, items, nextCursor: start + limit < rows.length ? start + limit : null };
}

/** 단위 벡터 → int8 (최댓값 기준 비례). 코사인 순서는 거의 그대로다 */
export function quantize(v: Float32Array): Int8Array {
  let m = 0;
  for (const x of v) m = Math.max(m, Math.abs(x));
  const k = m ? 127 / m : 0;
  return Int8Array.from(v, (x) => Math.round(x * k));
}
export function dequantize(q: Int8Array): Float32Array {
  const v = Float32Array.from(q, (x) => x / 127);
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return v.map((x) => x / n);
}

const relayoutKey = (u: UserId) => `universe_layout:${u}`;
async function lastRelayout(d: Pick<UniverseDeps, 'settings'>, u: UserId): Promise<Omit<RelayoutInfo, 'suggested'>> {
  try {
    const v = JSON.parse((await d.settings.get(relayoutKey(u))) ?? 'null') as { basedOn?: number; at?: number; method?: 'umap' | 'pca' } | null;
    return { basedOn: v?.basedOn ?? null, at: v?.at ?? null, method: v?.method ?? null };
  } catch { return { basedOn: null, at: null, method: null }; }
}

/**
 * 브라우저가 계산한 전체 배치를 저장한다 (PUT /api/universe/layout).
 * 다른 사용자 항목 id는 조용히 무시된다 (setLayouts가 사용자 범위로만 바꾼다, P9).
 */
export async function saveLayout(d: Pick<UniverseDeps, 'items' | 'settings' | 'clock'>, user: User, b: { basedOn: number; method: 'umap' | 'pca'; layouts: { id: string; layout: Layout }[] }): Promise<{ saved: number }> {
  const saved = await d.items.setLayouts(user.id, b.layouts.map((l) => ({ id: l.id as ItemId, layout: l.layout })));
  if (saved > 0) await d.settings.set(relayoutKey(user.id), JSON.stringify({ basedOn: b.basedOn, method: b.method, at: d.clock.now() }));
  return { saved };
}

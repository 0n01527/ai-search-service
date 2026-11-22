import { asCategoryId, asItemId, asUserId, dequantize, getUniverse, cosine, hashUnit, nearNeighbours, pickLinks, placeInUniverse, quantize, starBrightness, starSize, universeVectors, UNIVERSE, MS } from '@dmi/core';
import type { Layout, UniverseDeps } from '@dmi/core';
import { aCategory, anItem, aUser, fixedClock, hashVector } from '@dmi/core/testing';
import { memorySettings, memoryCategories, memoryItemLinks, memoryItems, memoryVectorIndex } from '@dmi/adapters-local';

const U = asUserId('u1');
const user = aUser({ id: U });
const NOW = Date.UTC(2026, 10, 22);
const L = (x: number, y: number, z: number): Layout => ({ x, y, z, x2: x, y2: y });

function deps(): UniverseDeps {
  const items = memoryItems();
  return { items, categories: memoryCategories(items), vectors: memoryVectorIndex(), links: memoryItemLinks(), settings: memorySettings(), clock: fixedClock(NOW) };
}

/** 방향이 정해진 단위 벡터 (유사도를 원하는 대로 맞추려고) */
function unit(...xs: number[]): Float32Array {
  const v = new Float32Array(8);
  xs.forEach((x, i) => { v[i] = x; });
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}
async function addItem(d: UniverseDeps, id: string, over: Parameters<typeof anItem>[0] = {}, vec?: Float32Array) {
  await d.items.create(anItem({ id: asItemId(id), userId: U, title: id, ...over }));
  if (vec) await d.vectors.upsert(U, [{ id: `item:${id}`, itemId: asItemId(id), vector: vec, kind: 'item' }]);
}

describe('새 항목 자리 잡기 (FR-23)', () => {
  it('비슷한 항목 5개의 좌표 평균 근처에 놓인다', async () => {
    const d = deps();
    // 소켓 묶음은 (50, 0, 0) 근처, 요리 묶음은 (-50, 0, 0) 근처
    for (let k = 0; k < 6; k++) await addItem(d, `net${k}`, { layout: L(50 + k, k, -k) }, unit(1, 0.05 * k));
    for (let k = 0; k < 6; k++) await addItem(d, `cook${k}`, { layout: L(-50 - k, k, k) }, unit(0, 0, 1, 0.05 * k));
    await addItem(d, 'new', {}, unit(1, 0.12));
    const l = (await placeInUniverse(d, U, asItemId('new')))!;
    const avg = { x: (50 + 51 + 52 + 53 + 54) / 5, y: 2, z: -2 };
    expect(Math.hypot(l.x - avg.x, l.y - avg.y, l.z - avg.z)).toBeLessThanOrEqual(UNIVERSE.jitter + 0.01);
    expect(l.x).toBeGreaterThan(40);
    expect((await d.items.get(U, asItemId('new')))?.layout).toEqual(l);
  });
  it('같은 입력이면 같은 자리 (결정적)', () => {
    const near = [L(10, 10, 10), L(12, 8, 10)];
    expect(nearNeighbours('a', near)).toEqual(nearNeighbours('a', near));
    expect(nearNeighbours('a', near)).not.toEqual(nearNeighbours('b', near));
  });
  it('가장 비슷한 3개(0.75 이상)를 연결선으로 남긴다', async () => {
    const d = deps();
    await addItem(d, 'a', { layout: L(0, 0, 0) }, unit(1, 0));
    await addItem(d, 'b', { layout: L(1, 0, 0) }, unit(1, 0.1));
    await addItem(d, 'c', { layout: L(2, 0, 0) }, unit(1, 0.2));
    await addItem(d, 'd', { layout: L(3, 0, 0) }, unit(1, 0.3));
    await addItem(d, 'far', { layout: L(9, 0, 0) }, unit(0, 1));
    await addItem(d, 'new', {}, unit(1, 0.15));
    await placeInUniverse(d, U, asItemId('new'));
    const links = await d.links.list(U);
    expect(links).toHaveLength(3);
    expect(links.every((l) => l.score >= 0.75 && l.otherId !== 'far')).toBe(true);
  });
  it('휴지통 이웃은 쓰지 않는다', async () => {
    const d = deps();
    await addItem(d, 'gone', { layout: L(80, 0, 0), trashedAt: 1 }, unit(1));
    await addItem(d, 'ok', { layout: L(-80, 0, 0) }, unit(1, 0.5));
    await addItem(d, 'new', {}, unit(1, 0.01));
    const l = (await placeInUniverse(d, U, asItemId('new')))!;
    expect(l.x).toBeLessThan(-70);
    expect((await d.links.list(U)).map((x) => x.otherId)).toEqual(['ok']);
  });
  it('이웃이 없으면 같은 성단 근처, 그것도 없으면 구 안 어딘가', async () => {
    const d = deps();
    const c = asCategoryId('c1');
    await d.categories.create(aCategory({ id: c, userId: U, name: '네트워크' }));
    await addItem(d, 'a', { categoryId: c, layout: L(60, 0, 0) });
    await addItem(d, 'b', { categoryId: c, layout: L(64, 0, 0) });
    await addItem(d, 'new', { categoryId: c });
    const l = (await placeInUniverse(d, U, asItemId('new')))!;
    expect(Math.hypot(l.x - 62, l.y, l.z)).toBeLessThan(10);
    await addItem(d, 'lonely');
    const m = (await placeInUniverse(d, U, asItemId('lonely')))!;
    expect(Math.hypot(m.x, m.y, m.z)).toBeLessThanOrEqual(UNIVERSE.radius);
  });
  it('이미 자리가 있으면 그대로 두고 연결선만 고친다', async () => {
    const d = deps();
    await addItem(d, 'a', { layout: L(0, 0, 0) }, unit(1));
    await addItem(d, 'me', { layout: L(70, 70, 0) }, unit(1, 0.1));
    expect(await placeInUniverse(d, U, asItemId('me'))).toEqual(L(70, 70, 0));
    expect(await d.links.list(U)).toHaveLength(1);
  });
});

describe('우주 보기 (FR-23)', () => {
  async function library() {
    const d = deps();
    const net = asCategoryId('net'), sock = asCategoryId('sock'), cook = asCategoryId('cook');
    await d.categories.create(aCategory({ id: net, userId: U, name: '네트워크', color: '#123456' }));
    await d.categories.create(aCategory({ id: sock, userId: U, name: '소켓', parentId: net }));
    await d.categories.create(aCategory({ id: cook, userId: U, name: '요리' }));
    await addItem(d, 'n1', { categoryId: net, layout: L(40, 0, 0), textLength: 20_000, createdAt: NOW - MS.day });
    await addItem(d, 'n2', { categoryId: sock, layout: L(44, 4, 0), textLength: 100, createdAt: NOW - 30 * MS.day });
    await addItem(d, 'c1', { categoryId: cook, layout: L(-40, 0, 0) });
    await addItem(d, 'c2', { categoryId: cook });
    await addItem(d, 'x1', {});
    await addItem(d, 't1', { categoryId: cook, trashedAt: 3, layout: L(0, 0, 0) });
    await d.links.set(U, asItemId('n2'), [{ otherId: asItemId('n1'), score: 0.9 }, { otherId: asItemId('c1'), score: 0.5 }]);
    await d.links.set(U, asItemId('c2'), [{ otherId: asItemId('c1'), score: 0.8 }, { otherId: asItemId('t1'), score: 0.95 }]);
    return d;
  }
  it('우주 단계는 성단 중심만 보낸다 (항목·연결선 없음)', async () => {
    const v = (await getUniverse(await library(), user, { level: 'universe' }))!;
    expect(v.level).toBe('universe');
    expect(v).not.toHaveProperty('stars');
    expect(v).not.toHaveProperty('links');
    expect(v).toMatchObject({ total: 5, laidOut: 3 });
    if (v.level !== 'universe') throw new Error();
    // 자식 카테고리(소켓)는 부모(네트워크) 성단에 들어간다
    expect(v.clusters.map((c) => [c.id, c.count])).toEqual([['cook', 2], ['net', 2], ['none', 1]]);
    const net = v.clusters.find((c) => c.id === 'net')!;
    expect(net).toMatchObject({ name: '네트워크', color: '#123456', center: { x: 42, y: 2, z: 0 } });
    const none = v.clusters.find((c) => c.id === 'none')!;
    expect(Math.hypot(none.center.x, none.center.y, none.center.z)).toBeLessThanOrEqual(UNIVERSE.radius);
  });
  it('성단 단계는 그 성단의 별과 안쪽 연결선만', async () => {
    const v = (await getUniverse(await library(), user, { level: 'cluster', clusterId: 'net' }))!;
    if (v.level === 'universe') throw new Error();
    // 저장한 순서대로 (타임라인 재생에도 그대로 쓴다)
    expect(v.stars.map((s) => s.id)).toEqual(['n2', 'n1']);
    expect(v.links).toEqual([{ a: 'n1', b: 'n2', score: 0.9 }]);
    const [n2, n1] = v.stars;
    expect(n1!.size).toBeGreaterThan(n2!.size);
    expect(n1!.brightness).toBeGreaterThan(n2!.brightness);
    expect(await getUniverse(await library(), user, { level: 'cluster', clusterId: 'nope' })).toBeNull();
  });
  it('전체 별: 좌표 없는 별은 성단 근처 임시 자리, 휴지통 항목·0.75 미만 연결은 빠진다', async () => {
    const v = (await getUniverse(await library(), user, { level: 'stars' }))!;
    if (v.level === 'universe') throw new Error();
    expect(v.stars.map((s) => s.id).sort()).toEqual(['c1', 'c2', 'n1', 'n2', 'x1']);
    const c2 = v.stars.find((s) => s.id === 'c2')!;
    expect(c2.provisional).toBe(true);
    expect(Math.hypot(c2.pos.x + 40, c2.pos.y, c2.pos.z)).toBeLessThanOrEqual(10);
    expect(v.links.map((l) => `${l.a}-${l.b}`).sort()).toEqual(['c1-c2', 'n1-n2']);
  });
  it('다른 사용자의 별은 보이지 않는다 (P9)', async () => {
    const d = await library();
    const v = (await getUniverse(d, aUser({ id: asUserId('u2') }), { level: 'stars' }))!;
    if (v.level === 'universe') throw new Error();
    expect(v.stars).toEqual([]);
  });
  it('연결선은 항목마다 상위 3개만', () => {
    const all = ['b', 'c', 'd', 'e', 'f'].map((o, k) => ({ itemId: asItemId('a'), otherId: asItemId(o), score: 0.95 - k * 0.04 }));
    const vis = new Set(['a', 'b', 'c', 'd', 'e', 'f']);
    const ls = pickLinks(all, vis);
    // a는 3개만 고르지만, e·f는 자기 쪽에서 a가 1위라 남는다 (양쪽 상위 3개의 합집합)
    expect(ls.filter((l) => l.a === 'a').length).toBe(5);
    expect(pickLinks(all, new Set(['a', 'b']))).toEqual([{ a: 'a', b: 'b', score: 0.95 }]);
  });
});

describe('우주 계산 도우미', () => {
  it('크기는 본문 길이의 로그, 0.6~2.4', () => {
    expect(starSize(0)).toBe(0.6);
    expect(starSize(2_000)).toBeLessThan(starSize(20_000));
    expect(starSize(10_000_000)).toBe(2.4);
  });
  it('밝기는 최근 7일이 밝다', () => {
    expect(starBrightness(NOW, NOW)).toBe(1);
    expect(starBrightness(NOW - 3 * MS.day, NOW)).toBeGreaterThan(starBrightness(NOW - 6 * MS.day, NOW));
    expect(starBrightness(NOW - 8 * MS.day, NOW)).toBe(0.45);
  });
  it('hashUnit은 [0,1)', () => {
    for (const x of hashUnit('아무 문자열', 50)) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
  });
  it('int8 양자화해도 코사인이 거의 같다', () => {
    const a = hashVector('소켓 프로그래밍 UDP', 256), b = hashVector('소켓 TCP 연결', 256);
    expect(cosine(dequantize(quantize(a)), dequantize(quantize(b)))).toBeCloseTo(cosine(a, b), 2);
  });
  it('재배치용 벡터를 쪽 단위로 보낸다', async () => {
    const d = deps();
    for (let k = 0; k < 5; k++) await addItem(d, `i${k}`, { createdAt: k }, k === 2 ? undefined : unit(1, k));
    const p1 = await universeVectors(d, user, { limit: 3 });
    expect(p1.items.map((i) => i.id)).toEqual(['i0', 'i1']);
    expect(p1).toMatchObject({ dim: 8, nextCursor: 3 });
    const p2 = await universeVectors(d, user, { cursor: 3, limit: 3 });
    expect(p2.items.map((i) => i.id)).toEqual(['i3', 'i4']);
    expect(p2.nextCursor).toBeNull();
  });
});

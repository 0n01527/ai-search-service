// @vitest-environment jsdom
import { render, screen, cleanup, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';
import type { SceneData, SceneHandlers, SceneRenderer } from '../src/features/universe/scene/types';
import { inlineLayoutRunner } from '../src/features/universe/relayout';

afterEach(cleanup);

/** 가짜 장면: 받은 데이터·호출을 기록하고, 테스트가 별을 누를 수 있게 */
function fakeScene() {
  const log: string[] = [];
  let h: SceneHandlers = {};
  let data: SceneData = { stars: [], clusters: [], links: [] };
  const s: SceneRenderer & { log: string[]; data: () => SceneData; click: (id: string | null) => void; dbl: (cid: string) => void; hover: (id: string | null) => void } = {
    kind: 'fake', log,
    mount(_host, _labels, handlers) { h = handlers; log.push('mount'); },
    setData(d) { data = d; log.push(`data:${d.stars.length}`); },
    setOptions(o) { log.push(`opts:${JSON.stringify(o)}`); },
    focus(t) { log.push(`focus:${t ? ('cluster' in t ? `c:${t.cluster}` : `s:${t.star}`) : 'home'}`); },
    highlight(ids) { log.push(`hl:${ids ? ids.size : 'all'}`); },
    resize() {}, dispose() { log.push('dispose'); }, fps: () => 60,
    data: () => data,
    click: (id) => h.select?.(id), dbl: (cid) => h.enter?.(cid), hover: (id) => h.hover?.(id, { x: 10, y: 10 }),
  };
  return s;
}

async function seeded() {
  const api = mockApiClient({ signedIn: true, processMs: 0 });
  const mk = (k: number, text: string) => api.items.create({ meta: { fileName: `f${k}.txt`, mime: 'text/plain', size: 1, sha256: String(k).padStart(64, 'a'), kind: 'text', textLength: text.length }, chunks: [{ text }], storeOriginal: false });
  const a = await mk(1, '소켓 프로그래밍 UDP');
  const b = await mk(2, '소켓 프로그래밍 TCP');
  await mk(3, '파스타 레시피');
  await api.items.update(a.item.id, { newCategory: '네트워크' });
  const net = (await api.categories())[0]!.id;
  await api.items.update(b.item.id, { categoryId: net });
  return { api, a: a.item.id, net };
}

describe('지식 우주 화면 (FR-23)', () => {
  it('별을 장면에 넘기고, 별을 누르면 패널에서 요약·원문 보기', async () => {
    const { api, a } = await seeded();
    const scene = fakeScene();
    render(<App container={{ ...tc(api), scene: () => scene, layout: inlineLayoutRunner() }} memory={['/universe']} locale="ko" />);
    expect(await screen.findByRole('heading', { name: '지식 우주' })).toBeInTheDocument();
    await waitFor(() => expect(scene.log).toContain('data:3'));
    expect(scene.data().clusters.map((c) => c.name).sort()).toEqual(['네트워크', '미분류']);
    expect(screen.getByText('3개 자료 · 2개 성단')).toBeInTheDocument();

    scene.click(a);
    const panel = await screen.findByRole('complementary', { name: 'f1.txt' });
    expect(await within(panel).findByText('f1.txt의 요약')).toBeInTheDocument();
    expect(scene.log).toContain(`focus:s:${a}`);
    await userEvent.click(within(panel).getByRole('button', { name: '자세히 보기' }));
    expect(await screen.findByRole('heading', { name: 'f1.txt' })).toBeInTheDocument();
  });
  it('성단 들어가기: 경로가 보이고 Esc로 패널 → 성단 순서로 나온다', async () => {
    const { api, a, net } = await seeded();
    const scene = fakeScene();
    render(<App container={{ ...tc(api), scene: () => scene, layout: inlineLayoutRunner() }} memory={['/universe']} locale="ko" />);
    await waitFor(() => expect(scene.log).toContain('data:3'));
    scene.dbl(net);
    const crumb = await screen.findByRole('navigation', { name: '우주 안의 위치' });
    await waitFor(() => expect(within(crumb).getByText('네트워크')).toHaveAttribute('aria-current', 'location'));
    expect(scene.log).toContain(`focus:c:${net}`);
    expect(scene.log).toContain('hl:2');
    scene.click(a);
    await screen.findByRole('complementary', { name: 'f1.txt' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'f1.txt' })).toBeNull());
    expect(within(crumb).getByText('네트워크')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(within(crumb).queryByText('네트워크')).toBeNull());
    expect(scene.log.at(-1)).toBe('focus:home');
  });
  it('범례에서 성단을 고를 수 있고, 버튼으로 자동 회전·연결선을 끈다', async () => {
    const { api, net } = await seeded();
    const scene = fakeScene();
    render(<App container={{ ...tc(api), scene: () => scene, layout: inlineLayoutRunner() }} memory={['/universe']} locale="ko" />);
    await waitFor(() => expect(scene.log).toContain('data:3'));
    await userEvent.click(screen.getByRole('button', { name: /네트워크/u }));
    expect(scene.log).toContain(`focus:c:${net}`);
    const rot = screen.getByRole('button', { name: '자동 회전' });
    await userEvent.click(rot);
    expect(rot).toHaveAttribute('aria-pressed', 'false');
    expect(scene.log).toContain('opts:{"autoRotate":false}');
    await userEvent.click(screen.getByRole('button', { name: '연결선' }));
    expect(scene.log).toContain('opts:{"links":false}');
  });
  it('다시 배치 버튼: 계산해서 저장하고 장면에 새 좌표를 넘긴다', async () => {
    const { api } = await seeded();
    const scene = fakeScene();
    render(<App container={{ ...tc(api), scene: () => scene, layout: inlineLayoutRunner() }} memory={['/universe']} locale="ko" />);
    await waitFor(() => expect(scene.log).toContain('data:3'));
    const before = scene.data().stars.map((s) => s.pos.join(','));
    await userEvent.click(screen.getByRole('button', { name: '다시 배치' }));
    expect(await screen.findByText('우주를 다시 배치했어요.')).toBeInTheDocument();
    await waitFor(() => expect(scene.data().stars.map((s) => s.pos.join(','))).not.toEqual(before));
  });
  it('자료가 없으면 넣으러 가는 안내', async () => {
    const api = mockApiClient({ signedIn: true });
    render(<App container={{ ...tc(api), scene: () => fakeScene() }} memory={['/universe']} locale="ko" />);
    expect(await screen.findByText('아직 별이 없어요')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '자료 넣으러 가기' })).toHaveAttribute('href', '/');
  });
  it('영어로도 나온다', async () => {
    const { api } = await seeded();
    await api.patchMe({ locale: 'en' });
    render(<App container={{ ...tc(api), scene: () => fakeScene() }} memory={['/universe']} locale="en" />);
    expect(await screen.findByRole('heading', { name: 'Knowledge universe' })).toBeInTheDocument();
    expect(await screen.findByText('3 items · 2 clusters')).toBeInTheDocument();
  });
});

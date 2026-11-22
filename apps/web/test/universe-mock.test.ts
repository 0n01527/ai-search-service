import { dequantize } from '@dmi/core';
import { mockApiClient } from '../src/api/mock';

/** 가짜 API도 실제 서버와 같은 core 규칙으로 우주를 만든다 (화면 개발·시연용) */
describe('가짜 API 지식 우주', () => {
  async function seed() {
    const api = mockApiClient({ signedIn: true });
    const mk = (s: string, text: string) => api.items.create({ meta: { fileName: `${s}.txt`, mime: 'text/plain', size: 1, sha256: s.repeat(64).slice(0, 64), kind: 'text', textLength: text.length }, chunks: [{ text }], storeOriginal: false });
    const a = await mk('a', 'UDP 소켓 프로그래밍 데이터그램');
    const b = await mk('b', 'TCP 소켓 프로그래밍 연결');
    await mk('c', '파스타 삶는 법');
    await api.items.update(a.item.id, { newCategory: '네트워크' });
    const cat = (await api.categories())[0]!.id;
    await api.items.update(b.item.id, { categoryId: cat });
    return { api, cat };
  }
  it('우주 단계는 성단만, 성단 단계는 그 성단의 별', async () => {
    const { api, cat } = await seed();
    const u = await api.universe({ level: 'universe' });
    expect(u).toMatchObject({ level: 'universe', total: 3, laidOut: 3 });
    expect(u.clusters.map((c) => [c.id, c.count]).sort()).toEqual([[cat, 2], ['none', 1]]);
    const c = await api.universe({ level: 'cluster', id: cat });
    if (c.level === 'universe') throw new Error();
    expect(c.stars).toHaveLength(2);
    expect(c.links).toHaveLength(1);
    await expect(api.universe({ level: 'cluster', id: 'nope' })).rejects.toMatchObject({ code: 'not_found' });
  });
  it('재배치용 벡터를 int8 base64로 준다', async () => {
    const { api } = await seed();
    const r = await api.universeVectors({ limit: 2 });
    expect(r.nextCursor).toBe(2);
    const v = dequantize(new Int8Array(Uint8Array.from(atob(r.items[0]!.q8), (ch) => ch.charCodeAt(0)).buffer));
    expect(v.length).toBe(r.dim);
  });
});

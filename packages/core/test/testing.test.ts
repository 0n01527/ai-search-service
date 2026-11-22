import { fixedClock, sequentialIds, hashEmbedder, fakeModel, anItem } from '@dmi/core/testing';

describe('테스트 도구', () => {
  it('시계는 정한 대로만 움직인다', () => {
    const c = fixedClock(1000);
    c.advance(500);
    expect(c.now()).toBe(1500);
  });
  it('ID는 차례로 나온다', () => {
    const ids = sequentialIds('it');
    expect([ids.next(), ids.next()]).toEqual(['it_0001', 'it_0002']);
  });
  it('해시 임베더는 결정적이고 비슷한 글을 가깝게 둔다', async () => {
    const e = hashEmbedder(256);
    const { vectors } = await e.embed(['경계 검출 소벨', '경계 검출 캐니', '점심 메뉴 김치찌개'], 'document');
    const [a, b, c] = vectors as [Float32Array, Float32Array, Float32Array];
    const dot = (x: Float32Array, y: Float32Array) => x.reduce((s, v, i) => s + v * (y[i] ?? 0), 0);
    expect(dot(a, b)).toBeGreaterThan(dot(a, c));
    const again = await e.embed(['경계 검출 소벨'], 'query');
    expect(Array.from(again.vectors[0] ?? [])).toEqual(Array.from(a));
  });
  it('가짜 모델은 큐의 오류를 그대로 던진다', async () => {
    const m = fakeModel();
    m.queue.push(new Error('boom'));
    await expect(m.complete({ purpose: 'answer', system: '', prompt: 'q', maxOutputTokens: 10, locale: 'ko', json: true })).rejects.toThrow('boom');
    expect(m.calls).toHaveLength(1);
  });
  it('빌더는 덮어쓰기를 받는다', () => {
    expect(anItem({ title: 'x' }).title).toBe('x');
  });
});

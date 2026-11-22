import { vectorIndexContract } from '@dmi/contracts';
import { cosine } from '@dmi/core';
import { d1BruteForceIndex, vectorizeIndex, workersAiEmbedder } from '@dmi/adapters-cloudflare';
import type { AiBinding, VectorizeLike } from '@dmi/adapters-cloudflare';
import { freshDb } from './helpers';

/** Vectorize API의 의미(namespace, filter, getByIds)를 흉내 낸 가짜. 실제 바인딩은 노트북 배포 뒤 확인 */
function fakeVectorize(): VectorizeLike {
  const m = new Map<string, { id: string; values: number[]; namespace?: string; metadata?: Record<string, string> }>();
  return {
    async upsert(vs) { for (const v of vs) m.set(v.id, { ...v, values: Array.from(v.values) }); },
    async query(v, o) {
      const q = Float32Array.from(v);
      return { matches: [...m.values()].filter((x) => x.namespace === o.namespace && (!o.filter || Object.entries(o.filter).every(([k, val]) => x.metadata?.[k] === val)))
        .map((x) => ({ id: x.id, score: cosine(q, Float32Array.from(x.values)) })).sort((a, b) => b.score - a.score).slice(0, o.topK) };
    },
    async getByIds(ids) { return ids.map((id) => m.get(id)).filter((x): x is NonNullable<typeof x> => !!x); },
    async deleteByIds(ids) { for (const id of ids) m.delete(id); },
  };
}

vectorIndexContract('d1-brute', async () => d1BruteForceIndex(await freshDb(['vectors'])));
vectorIndexContract('vectorize(가짜 바인딩)', async () => vectorizeIndex(fakeVectorize(), await freshDb(['vectors'])));

describe('WorkersAiEmbedder (embeddinggemma-2)', () => {
  it('질문·문서 접두사, 256차원, 32개씩 나눠 보내고 뉴런을 계산한다', async () => {
    const calls: { model: string; input: string[]; dimensions: number }[] = [];
    const ai: AiBinding = { async run(model, input) {
      const i = input as { input: string[]; dimensions: number };
      calls.push({ model, ...i });
      return { data: i.input.map((_, k) => ({ index: k, embedding: Array.from({ length: 256 }, () => 0.1) })), usage: { prompt_tokens: 10 * i.input.length } };
    } };
    const e = workersAiEmbedder(ai);
    const q = await e.embed(['소켓'], 'query');
    expect(calls[0]).toEqual({ model: '@cf/google/embeddinggemma-2', input: ['task: search result | query: 소켓'], dimensions: 256 });
    const d = await e.embed(Array.from({ length: 40 }, (_, k) => `본문 ${k}`), 'document', { titles: Array.from({ length: 40 }, () => 'UDP | 강의') });
    expect(calls.slice(1).map((c) => c.input.length)).toEqual([32, 8]);
    expect(calls[1]!.input[0]).toBe('title: UDP   강의 | text: 본문 0');
    expect(d.vectors).toHaveLength(40);
    expect(d.inputTokens).toBe(400);
    expect(d.neurons).toBeCloseTo(400 * 154.5 / 1e6, 6);
    expect(q.vectors[0]).toHaveLength(256);
  });
  it('차원이 다르면 오류 (다른 공간의 벡터를 섞지 않는다)', async () => {
    const ai: AiBinding = { async run() { return { data: [{ embedding: [1, 2, 3] }] }; } };
    await expect(workersAiEmbedder(ai).embed(['x'], 'query')).rejects.toThrow('dimension');
  });
});

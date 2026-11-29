import { asItemId, cosine, estimateNeurons } from '@dmi/core';
import type { Embedder, ItemId, VectorHit, VectorIndex, VectorRecord } from '@dmi/core';

/** Workers AI 바인딩 중 쓰는 부분 */
export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

/**
 * embeddinggemma-2 (조사 기록 docs/research.md): 질문은 `task: search result | query: …`,
 * 문서는 `title: … | text: …` 접두사, 256차원(Matryoshka). 한 번에 최대 32개씩 보낸다.
 */
export function workersAiEmbedder(ai: AiBinding, model = '@cf/google/embeddinggemma-2', dimensions = 256): Embedder {
  return {
    space: { model, dimensions },
    async embed(texts, purpose, opts) {
      const inputs = texts.map((t, i) => (purpose === 'query'
        ? `task: search result | query: ${t}`
        : `title: ${(opts?.titles?.[i] ?? 'none').replace(/\|/gu, ' ').slice(0, 200) || 'none'} | text: ${t}`));
      const vectors: Float32Array[] = [];
      let tokens = 0;
      for (let i = 0; i < inputs.length; i += 32) {
        const r = (await ai.run(model, { input: inputs.slice(i, i + 32), dimensions })) as { data?: { index?: number; embedding: number[] }[]; usage?: { prompt_tokens?: number } };
        const data = [...(r.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        if (data.length !== Math.min(32, inputs.length - i)) throw new Error('embedding_count_mismatch');
        for (const d of data) {
          if (d.embedding.length !== dimensions) throw new Error('embedding_dimension_mismatch');
          vectors.push(Float32Array.from(d.embedding));
        }
        tokens += r.usage?.prompt_tokens ?? Math.ceil(inputs.slice(i, i + 32).join('').length / 2);
      }
      return { vectors, inputTokens: tokens, neurons: estimateNeurons(model, tokens, 0) };
    },
  };
}

/** Vectorize 바인딩 중 쓰는 부분 */
export interface VectorizeLike {
  upsert(v: { id: string; values: number[] | Float32Array; namespace?: string; metadata?: Record<string, string> }[]): Promise<unknown>;
  query(v: number[] | Float32Array, o: { topK: number; namespace?: string; returnValues?: boolean; returnMetadata?: 'none' | 'indexed' | 'all'; filter?: Record<string, string> }): Promise<{ matches: { id: string; score: number; metadata?: Record<string, unknown> }[] }>;
  getByIds(ids: string[]): Promise<{ id: string; values: number[] | Float32Array; namespace?: string; metadata?: Record<string, unknown> }[]>;
  deleteByIds(ids: string[]): Promise<unknown>;
}

const itemOf = (id: string): ItemId => asItemId(id.startsWith('item:') ? id.slice(5) : id.slice(0, id.lastIndexOf(':')));

/**
 * Vectorize 어댑터: 사용자별 namespace(P9), 벡터 ID에서 항목 ID를 알 수 있게 짓는다(`<item>:<ord>`, `item:<item>`).
 * D1 `vectors` 표에 ID를 등록해 개수 한도와 사용자 삭제에 쓴다 (Vectorize에는 namespace 목록·개수 API가 없다).
 */
export function vectorizeIndex(index: VectorizeLike, db: D1Database): VectorIndex {
  const register = async (userId: string, rs: VectorRecord[]) => {
    const stmts = [];
    for (let i = 0; i < rs.length; i += 20) {
      const part = rs.slice(i, i + 20);
      stmts.push(db.prepare(`INSERT OR REPLACE INTO vectors (id, user_id, item_id, kind, vec) VALUES ${part.map(() => '(?,?,?,?,NULL)').join(',')}`).bind(...part.flatMap((r) => [r.id, userId, r.itemId, r.kind])));
    }
    if (stmts.length) await db.batch(stmts);
  };
  return {
    async upsert(u, rs) {
      for (let i = 0; i < rs.length; i += 500) {
        await index.upsert(rs.slice(i, i + 500).map((r) => ({ id: r.id, values: Array.from(r.vector), namespace: u, metadata: { kind: r.kind } })));
      }
      await register(u, rs);
    },
    async removeItem(u, it, ids) {
      const { results } = await db.prepare('SELECT id FROM vectors WHERE user_id = ? AND item_id = ?').bind(u, it).all<{ id: string }>();
      const all = [...new Set([...ids, ...results.map((r) => r.id)])];
      for (let i = 0; i < all.length; i += 1000) await index.deleteByIds(all.slice(i, i + 1000));
      await db.prepare('DELETE FROM vectors WHERE user_id = ? AND item_id = ?').bind(u, it).run();
    },
    async removeUser(u) {
      const { results } = await db.prepare('SELECT id FROM vectors WHERE user_id = ?').bind(u).all<{ id: string }>();
      const ids = results.map((r) => r.id);
      for (let i = 0; i < ids.length; i += 1000) await index.deleteByIds(ids.slice(i, i + 1000));
      await db.prepare('DELETE FROM vectors WHERE user_id = ?').bind(u).run();
    },
    async query(u, vector, { topK, kind }) {
      // 메타데이터를 받지 않으면 topK를 100까지 쓸 수 있다. kind는 메타데이터 색인으로 거른다
      const r = await index.query(Array.from(vector), { topK: Math.min(topK, 100), namespace: u, returnValues: false, returnMetadata: 'none', ...(kind ? { filter: { kind } } : {}) });
      return r.matches.map((m): VectorHit => ({ id: m.id, itemId: itemOf(m.id), score: m.score, kind: m.id.startsWith('item:') ? 'item' : 'chunk' }));
    },
    async getItemVectors(u, itemIds) {
      const out = new Map<ItemId, Float32Array>();
      const ids = itemIds.map((i) => `item:${i}`);
      for (let i = 0; i < ids.length; i += 20) {
        for (const v of await index.getByIds(ids.slice(i, i + 20))) if (!v.namespace || v.namespace === u) out.set(itemOf(v.id), Float32Array.from(v.values));
      }
      return out;
    },
    async count(u) { return Number((await db.prepare('SELECT COUNT(*) AS n FROM vectors WHERE user_id = ?').bind(u).first<{ n: number }>())?.n ?? 0); },
  };
}

/** 로컬 개발용: D1에 값까지 넣고 코사인을 직접 계산 (원격 Vectorize 없이 같은 계약) */
export function d1BruteForceIndex(db: D1Database): VectorIndex {
  const toBlob = (v: Float32Array) => new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
  const fromBlob = (b: unknown) => new Float32Array((b instanceof ArrayBuffer ? b : new Uint8Array(b as ArrayLike<number>).buffer).slice(0));
  return {
    async upsert(u, rs) {
      const stmts = [];
      for (let i = 0; i < rs.length; i += 20) {
        const part = rs.slice(i, i + 20);
        stmts.push(db.prepare(`INSERT OR REPLACE INTO vectors (id, user_id, item_id, kind, vec) VALUES ${part.map(() => '(?,?,?,?,?)').join(',')}`).bind(...part.flatMap((r) => [r.id, u, r.itemId, r.kind, toBlob(r.vector)])));
      }
      if (stmts.length) await db.batch(stmts);
    },
    async removeItem(u, it) { await db.prepare('DELETE FROM vectors WHERE user_id = ? AND item_id = ?').bind(u, it).run(); },
    async removeUser(u) { await db.prepare('DELETE FROM vectors WHERE user_id = ?').bind(u).run(); },
    async query(u, vector, { topK, kind }) {
      const { results } = await db.prepare(`SELECT id, item_id, kind, vec FROM vectors WHERE user_id = ?${kind ? ' AND kind = ?' : ''}`).bind(...(kind ? [u, kind] : [u])).all<{ id: string; item_id: string; kind: 'chunk' | 'item'; vec: ArrayBuffer }>();
      return results.map((r) => ({ id: r.id, itemId: asItemId(r.item_id), kind: r.kind, score: cosine(vector, fromBlob(r.vec)) })).sort((a, b) => b.score - a.score).slice(0, topK);
    },
    async getItemVectors(u, itemIds) {
      const out = new Map<ItemId, Float32Array>();
      for (const id of itemIds) {
        const r = await db.prepare('SELECT vec FROM vectors WHERE user_id = ? AND id = ?').bind(u, `item:${id}`).first<{ vec: ArrayBuffer }>();
        if (r) out.set(id, fromBlob(r.vec));
      }
      return out;
    },
    async count(u) { return Number((await db.prepare('SELECT COUNT(*) AS n FROM vectors WHERE user_id = ?').bind(u).first<{ n: number }>())?.n ?? 0); },
  };
}

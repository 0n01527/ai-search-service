/** 테스트 도구: 결정적인 시계·ID·가짜 모델·해시 임베더·데이터 빌더 */
import type { Clock, IdGenerator, TokenGenerator, Hasher, PasswordHasher } from '../ports/system';
import type { Embedder, LanguageModel, LanguageModelRequest, LanguageModelResult } from '../ports/ai';
import { asCategoryId, asChunkId, asItemId, asUserId } from '../domain/types';
import type { Category, Chunk, Item, User } from '../domain/types';

export interface FixedClock extends Clock {
  set(ms: number): void;
  advance(ms: number): void;
}
export function fixedClock(start = Date.UTC(2026, 10, 21, 0, 0, 0)): FixedClock {
  let t = start;
  return { now: () => t, set: (ms) => { t = ms; }, advance: (ms) => { t += ms; } };
}

export function sequentialIds(prefix = 'id'): IdGenerator {
  let n = 0;
  return { next: () => `${prefix}_${String(++n).padStart(4, '0')}` };
}

export function sequentialTokens(): TokenGenerator {
  let n = 0;
  return { token: () => `tok${String(++n).padStart(29, '0')}` };
}

/** FNV-1a 32비트: 의존성 없는 결정적 해시 */
export function fnv1a(s: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function fakeHasher(): Hasher {
  return {
    sha256Hex: async (d) => {
      const s = typeof d === 'string' ? d : Array.from(d).join(',');
      return fnv1a(s).toString(16).padStart(8, '0').repeat(8);
    },
  };
}

export function plainPasswordHasher(): PasswordHasher {
  return {
    hash: async (p) => `plain$${p}`,
    verify: async (p, s) => ({ ok: s === `plain$${p}`, needsRehash: false }),
  };
}

/**
 * 글자 3-gram을 해시해 벡터를 만든다. 같은 낱말을 공유하면 가까워진다.
 * 실제 의미는 모르지만 검색 흐름을 결정적으로 시험할 수 있다.
 */
export function hashEmbedder(dimensions = 256): Embedder {
  return {
    space: { model: `hash:${dimensions}`, dimensions },
    embed: async (texts) => ({ vectors: texts.map((t) => hashVector(t, dimensions)), neurons: 0 }),
  };
}
export function hashVector(text: string, dimensions: number): Float32Array {
  const v = new Float32Array(dimensions);
  const s = text.toLowerCase().replace(/\s+/g, ' ').trim();
  const words = s.split(' ').filter(Boolean);
  for (const w of words) {
    const padded = ` ${w} `;
    for (let i = 0; i + 3 <= padded.length; i++) {
      const g = padded.slice(i, i + 3);
      const h = fnv1a(g);
      const idx = h % dimensions;
      v[idx] = (v[idx] ?? 0) + ((h & 0x100) ? 1 : -1) * 0.5 + 1;
    }
  }
  let norm = 0;
  for (let i = 0; i < dimensions; i++) norm += (v[i] ?? 0) ** 2;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < dimensions; i++) v[i] = (v[i] ?? 0) / norm;
  return v;
}

export interface FakeModel extends LanguageModel {
  calls: LanguageModelRequest[];
  /** 다음 응답들을 차례로 정한다. 비면 respond 함수를 쓴다 */
  queue: (string | Error)[];
}
export function fakeModel(respond: (req: LanguageModelRequest) => string = defaultFakeResponse): FakeModel {
  const m: FakeModel = {
    provider: 'fake',
    calls: [],
    queue: [],
    async complete(req): Promise<LanguageModelResult> {
      m.calls.push(req);
      const next = m.queue.shift();
      if (next instanceof Error) throw next;
      const text = next ?? respond(req);
      return { text, inputTokens: Math.ceil(req.prompt.length / 2), outputTokens: Math.ceil(text.length / 2), neurons: 0, model: 'fake-1', provider: 'fake' };
    },
  };
  return m;
}
function defaultFakeResponse(req: LanguageModelRequest): string {
  if (req.purpose === 'classify') {
    return JSON.stringify({ title: '가짜 제목', summary_short: '가짜 요약', summary_long: '가짜 긴 요약', doc_type: 'note', category: '메모', tags: ['테스트'], doc_date: null, entities: [] });
  }
  return JSON.stringify({ answer: '가짜 답변 [1]', citations: [1] });
}

const T0 = Date.UTC(2026, 10, 21);
export function aUser(over: Partial<User> = {}): User {
  return { id: asUserId('u_owner'), email: 'owner@example.com', displayName: '도윤', role: 'owner', locale: 'ko', status: 'active', passwordHash: 'plain$pw', createdAt: T0, ...over };
}
export function anItem(over: Partial<Item> = {}): Item {
  return {
    id: asItemId('it_1'), userId: asUserId('u_owner'), kind: 'text', title: '메모', fileName: 'memo.txt', mime: 'text/plain', size: 10, sha256: 'a'.repeat(64),
    blobKey: null, sourceUrl: null, status: 'ready', summaryShort: '', summaryLong: '', docType: 'note', categoryId: null, tags: [], docDate: null, entities: [], memo: '',
    userEdited: {}, aiProvider: null, textLength: 10, layout: null, createdAt: T0, updatedAt: T0, trashedAt: null, ...over,
  };
}
export function aChunk(over: Partial<Chunk> = {}): Chunk {
  return { id: asChunkId('ch_1'), itemId: asItemId('it_1'), userId: asUserId('u_owner'), ord: 0, text: '본문', locator: {}, ...over };
}
export function aCategory(over: Partial<Category> = {}): Category {
  return { id: asCategoryId('cat_1'), userId: asUserId('u_owner'), name: '메모', parentId: null, color: '#888888', createdAt: T0, ...over };
}

/**
 * Day 21 검색 품질 평가: 상위 5개 적중률(hit@5)·MRR, 가중치 조합 비교, 1만 개 응답 시간.
 *   오프라인(해시 임베딩, 키워드 위주): npm run eval
 *   실제 임베딩(노트북): EVAL_EMBEDDER=workers-ai CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… npm run eval
 *   실제 자료 세트: EVAL_SET=eval/private/dataset.json (저장소에 넣지 않음)
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { asChunkId, asItemId, asUserId, chunkBlocks, createQuotaPolicy, searchItems } from '@dmi/core';
import type { Embedder, SearchDeps } from '@dmi/core';
import { anItem, aUser, fixedClock, hashEmbedder } from '@dmi/core/testing';
import { memoryCategories, memoryChunks, memoryDailyCounters, memoryItems, memoryKeywordIndex, memoryVectorIndex } from '@dmi/adapters-local';

interface EvalSet { docs: string[]; questions: { q: string; doc: number }[] }
const setPath = process.env.EVAL_SET ?? new URL('./base-set.json', import.meta.url).pathname;
const SET: EvalSet = JSON.parse(readFileSync(setPath, 'utf8'));
const U = asUserId('eval');

/** Cloudflare REST로 embeddinggemma-2를 부르는 평가 전용 임베더 (운영 코드는 AI 바인딩을 쓴다) */
function restEmbedder(): Embedder {
  const acc = process.env.CLOUDFLARE_ACCOUNT_ID, tok = process.env.CLOUDFLARE_API_TOKEN;
  if (!acc || !tok) throw new Error('CLOUDFLARE_ACCOUNT_ID·CLOUDFLARE_API_TOKEN이 필요해요');
  const model = '@cf/google/embeddinggemma-2';
  return {
    space: { model, dimensions: 256 },
    async embed(texts, purpose, opts) {
      const input = texts.map((t, i) => (purpose === 'query' ? `task: search result | query: ${t}` : `title: ${opts?.titles?.[i] ?? 'none'} | text: ${t}`));
      const out: Float32Array[] = [];
      for (let i = 0; i < input.length; i += 32) {
        const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/ai/run/${model}`, { method: 'POST', headers: { Authorization: `Bearer ${tok}` }, body: JSON.stringify({ input: input.slice(i, i + 32), dimensions: 256 }) });
        const j = (await r.json()) as { success: boolean; result: { data: { embedding: number[] }[] } };
        if (!j.success) throw new Error(JSON.stringify(j));
        out.push(...j.result.data.map((d) => Float32Array.from(d.embedding)));
      }
      return { vectors: out, neurons: 0 };
    },
  };
}

const real = process.env.EVAL_EMBEDDER === 'workers-ai';
const embedder: Embedder = real ? restEmbedder() : hashEmbedder(256);

async function build(): Promise<SearchDeps> {
  const items = memoryItems();
  const d: SearchDeps = { items, chunks: memoryChunks(), categories: memoryCategories(items), keywordIndex: memoryKeywordIndex(), vectors: memoryVectorIndex(), embedder, counters: memoryDailyCounters(), quota: createQuotaPolicy(), clock: fixedClock(Date.UTC(2026, 10, 25)) };
  const texts: { id: string; text: string; item: string }[] = [];
  for (const [i, doc] of SET.docs.entries()) {
    const item = anItem({ id: asItemId(`d${i}`), userId: U, title: `자료 ${i}`, fileName: `doc${i}.txt` });
    await d.items.create(item);
    const cs = chunkBlocks([{ text: doc, locator: {} }]).map((c) => ({ id: asChunkId(`d${i}:${c.ord}`), itemId: item.id, userId: U, ord: c.ord, text: c.text, locator: c.locator }));
    await d.chunks.insertMany(cs);
    await d.keywordIndex.index(U, cs.map((c) => ({ id: c.id, itemId: item.id, text: c.text })));
    texts.push(...cs.map((c) => ({ id: c.id, text: c.text, item: item.id })));
  }
  const { vectors } = await embedder.embed(texts.map((t) => t.text), 'document');
  await d.vectors.upsert(U, texts.map((t, k) => ({ id: t.id, itemId: asItemId(t.item), vector: vectors[k]!, kind: 'chunk' as const })));
  return d;
}

async function score(d: SearchDeps) {
  let hit1 = 0, hit5 = 0, mrr = 0;
  const misses: string[] = [];
  const me = aUser({ id: U, locale: 'ko' });
  for (const q of SET.questions) {
    const r = await searchItems(d, me, q.q);
    const rank = r.hits.findIndex((h) => h.item.id === `d${q.doc}`) + 1;
    if (rank === 1) hit1++;
    if (rank >= 1 && rank <= 5) hit5++; else misses.push(`${q.q} → ${rank || '없음'}`);
    if (rank) mrr += 1 / rank;
  }
  const n = SET.questions.length;
  return { hit1: hit1 / n, hit5: hit5 / n, mrr: mrr / n, misses };
}

describe(`검색 품질 (${real ? 'embeddinggemma-2' : '해시 임베딩: 키워드 위주 기준선'}, 문서 ${SET.docs.length}·질문 ${SET.questions.length})`, () => {
  it('가중치 조합을 비교하고 보고서를 남긴다', async () => {
    const d = await build();
    const grid = [
      { name: '기본 (k60, 키워드1·의미1·제목1.2)', w: {}, min: real ? 0.3 : 0.1 },
      { name: '의미 비중 ↑ (의미 1.5)', w: { vector: 1.5 }, min: real ? 0.3 : 0.1 },
      { name: '키워드 비중 ↑ (키워드 1.5)', w: { keyword: 1.5 }, min: real ? 0.3 : 0.1 },
      { name: 'k = 20', w: { k: 20 }, min: real ? 0.3 : 0.1 },
      { name: '의미 하한 ↓', w: {}, min: real ? 0.2 : 0.05 },
      { name: '의미 하한 ↑', w: {}, min: real ? 0.4 : 0.2 },
    ];
    const rows: string[] = [];
    let missed: string[] = [];
    let best = { name: '', hit5: -1 };
    for (const g of grid) {
      const r = await score({ ...d, weights: g.w, minVectorScore: g.min });
      rows.push(`| ${g.name} | ${(r.hit1 * 100).toFixed(0)}% | **${(r.hit5 * 100).toFixed(0)}%** | ${r.mrr.toFixed(3)} |`);
      if (r.hit5 > best.hit5) best = { name: g.name, hit5: r.hit5 };
      if (g.name.startsWith('기본')) missed = r.misses;
    }
    const report = [
      `# 검색 품질 평가 (${new Date().toISOString().slice(0, 10)})`,
      '',
      `- 임베딩: ${real ? '@cf/google/embeddinggemma-2 (256차원)' : '해시 임베딩 (뜻은 모름: 키워드·글자 겹침 기준선)'}`,
      `- 세트: ${setPath.split('/').slice(-2).join('/')} (문서 ${SET.docs.length}, 질문 ${SET.questions.length})`,
      `- 목표: hit@5 80% 이상 (설계서 12장)`,
      `- 가장 좋은 조합: ${best.name} (${(best.hit5 * 100).toFixed(0)}%)`,
      '',
      '| 조합 | hit@1 | hit@5 | MRR |',
      '| --- | --- | --- | --- |',
      ...rows,
      '',
      '## 기본 조합에서 놓친 질문 (→ 순위)',
      '',
      ...(missed.length ? missed.map((m) => `- ${m}`) : ['- 없음']),
    ].join('\n');
    mkdirSync('docs/eval', { recursive: true });
    writeFileSync(`docs/eval/search-${real ? 'embeddinggemma-2' : 'hash'}.md`, `${report}\n`);
    console.log(report);
    if (real) expect(best.hit5).toBeGreaterThanOrEqual(0.8);
  }, 600_000);
});

describe('1만 개 응답 시간 (메모리 어댑터: core 계산 비용)', () => {
  it('항목 1만 개에서 검색 한 번의 core 처리 시간', async () => {
    if (!existsSync('docs/eval')) mkdirSync('docs/eval', { recursive: true });
    const items = memoryItems();
    const e = hashEmbedder(256);
    const d: SearchDeps = { items, chunks: memoryChunks(), categories: memoryCategories(items), keywordIndex: memoryKeywordIndex(), vectors: memoryVectorIndex(), embedder: e, counters: memoryDailyCounters(), quota: createQuotaPolicy(), clock: fixedClock(), minVectorScore: 0.1 };
    const words = ['소켓', '경계', '프로세스', '스레드', '정규화', '과적합', '요구사항', '광고', '예약', '장학금'];
    for (let i = 0; i < 10_000; i++) {
      const item = anItem({ id: asItemId(`s${i}`), userId: U, title: `합성 자료 ${i}`, createdAt: i });
      await items.create(item);
      const text = `${words[i % 10]} ${words[(i * 7) % 10]} 합성 문장 ${i}`;
      await d.chunks.insertMany([{ id: asChunkId(`s${i}:0`), itemId: item.id, userId: U, ord: 0, text, locator: {} }]);
      await d.keywordIndex.index(U, [{ id: asChunkId(`s${i}:0`), itemId: item.id, text }]);
    }
    const t0 = performance.now();
    for (let k = 0; k < 5; k++) await searchItems(d, aUser({ id: U }), '소켓 경계');
    const ms = (performance.now() - t0) / 5;
    console.log(`1만 개 검색 평균 ${ms.toFixed(1)}ms (메모리 어댑터)`);
    writeFileSync('docs/eval/latency-10k.md', `# 1만 개 검색 응답 시간\n\n- 메모리 어댑터에서 core 처리 평균 ${ms.toFixed(1)}ms (키워드 후보 100·제목 50·상위 20)\n- 실제 D1(FTS5)·Vectorize 시간은 배포 뒤 \`/api/search\`의 tookMs로 잰다 (docs/laptop-todo.md)\n`);
    expect(ms).toBeLessThan(500);
  }, 600_000);
});

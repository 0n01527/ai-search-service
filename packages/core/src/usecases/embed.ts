import type { Chunk, Item, Job, UserId } from '../domain/types';
import { utcDay, MS, dayStart } from '../domain/util';
import type { Embedder } from '../ports/ai';
import type { Clock } from '../ports/system';
import type { CategoryRepository, ChunkRepository, DailyCounters, ItemRepository, JobQueue, UsageLedger, UserRepository } from '../ports/storage';
import type { ItemLinks, VectorIndex } from '../ports/search';
import { placeInUniverse } from './universe';
import type { QuotaPolicy } from '../policy/quota';
import { estimateNeurons, LIMITS, truncateToTokens, estimateTokens } from '../policy/limits';

export interface EmbedDeps {
  items: ItemRepository;
  chunks: ChunkRepository;
  users: UserRepository;
  vectors: VectorIndex;
  categories: CategoryRepository;
  links: ItemLinks;
  embedder: Embedder;
  jobs: JobQueue;
  usage: UsageLedger;
  counters: DailyCounters;
  quota: QuotaPolicy;
  clock: Clock;
}

/** 조각이 40개를 넘으면 앞에서부터 이웃끼리 묶어 40개 이하로 (벡터 수 한도, 13장) */
export function groupForEmbedding(chunks: Chunk[], max: number): { id: string; text: string }[] {
  if (chunks.length <= max) return chunks.map((c) => ({ id: c.id, text: c.text }));
  const per = Math.ceil(chunks.length / max);
  const out: { id: string; text: string }[] = [];
  for (let i = 0; i < chunks.length; i += per) {
    const g = chunks.slice(i, i + per);
    out.push({ id: g[0]!.id, text: truncateToTokens(g.map((c) => c.text).join('\n'), 2000) });
  }
  return out;
}

/** 항목 벡터 = 조각 벡터 평균 (정규화). 비슷한 항목·우주 배치에 쓴다 */
export function meanVector(vs: Float32Array[]): Float32Array {
  const dim = vs[0]?.length ?? 0;
  const m = new Float32Array(dim);
  for (const v of vs) for (let i = 0; i < dim; i++) m[i] = (m[i] ?? 0) + (v[i] ?? 0);
  let n = 0;
  for (let i = 0; i < dim; i++) n += (m[i] ?? 0) ** 2;
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < dim; i++) m[i] = (m[i] ?? 0) / n;
  return m;
}

const tomorrow = (now: number) => dayStart(utcDay(now)) + MS.day + 10 * MS.minute;

/**
 * 임베딩 작업 (FR-14). 무료 뉴런 예산·사용자 벡터 한도를 넘지 않게 하고, 넘으면 키워드 검색만 되게 둔다.
 */
export async function runEmbedJob(d: EmbedDeps, job: Job): Promise<'done' | 'deferred' | 'skipped' | 'failed'> {
  const now = d.clock.now();
  const item = job.itemId ? await d.items.get(job.userId, job.itemId) : null;
  const user = await d.users.findById(job.userId);
  if (!item || !user || item.trashedAt !== null) { await d.jobs.complete(job.id, job.version); return 'skipped'; }
  const chunks = await d.chunks.listByItem(job.userId, item.id);
  if (!chunks.length) { await d.jobs.complete(job.id, job.version); return 'skipped'; }

  const used = await d.vectors.count(job.userId);
  const groups = groupForEmbedding(chunks, LIMITS.vectorsPerItem);
  const allowed = d.quota.vectorAllowance({ role: user.role, used, wanted: groups.length + 1 }) - 1;
  if (allowed <= 0) { await d.jobs.complete(job.id, job.version); return 'skipped'; }
  const use = groups.slice(0, allowed);
  const estimate = estimateNeurons(d.embedder.space.model, use.reduce((s, g) => s + estimateTokens(g.text), 0), 0);
  const today = await d.counters.get(utcDay(now), '*');
  if (!d.quota.canEmbed({ serviceNeuronsToday: today.neurons, estimatedNeurons: estimate })) {
    await d.jobs.defer(job.id, job.version, tomorrow(now));
    return 'deferred';
  }
  try {
    const t0 = d.clock.now();
    const r = await d.embedder.embed(use.map((g) => g.text), 'document', { titles: use.map(() => item.title) });
    await d.vectors.upsert(job.userId, [
      ...use.map((g, i) => ({ id: g.id, itemId: item.id, vector: r.vectors[i]!, kind: 'chunk' as const })),
      { id: `item:${item.id}`, itemId: item.id, vector: meanVector(r.vectors), kind: 'item' as const },
    ]);
    await recordEmbedUsage(d, job.userId, item, r, d.clock.now() - t0);
    // 우주 자리 잡기는 덤: 실패해도 임베딩은 끝난 것으로 둔다 (다음 재배치 때 자리가 생긴다)
    try { await placeInUniverse(d, job.userId, item.id, meanVector(r.vectors)); } catch { /* 무시 */ }
    await d.jobs.complete(job.id, job.version);
    return 'done';
  } catch (e) {
    const retry = job.attempts < LIMITS.jobAttempts ? now + 2 ** job.attempts * MS.minute : null;
    await d.jobs.fail(job.id, job.version, String(e).slice(0, 300), retry);
    return 'failed';
  }
}

async function recordEmbedUsage(d: EmbedDeps, userId: UserId, _item: Item, r: { neurons: number; inputTokens?: number }, ms: number) {
  const at = d.clock.now();
  await d.usage.record({ userId, provider: 'workers-ai', model: d.embedder.space.model, purpose: 'embed', inputTokens: r.inputTokens ?? 0, outputTokens: 0, neurons: r.neurons, ms, at });
  if (r.neurons) {
    await d.counters.add(utcDay(at), '*', { neurons: r.neurons });
    await d.counters.add(utcDay(at), userId, { neurons: r.neurons });
  }
}

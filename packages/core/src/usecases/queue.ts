import type { Job, JobId, User } from '../domain/types';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import { utcDay } from '../domain/util';
import type { Clock } from '../ports/system';
import type { DailyCounters, ItemRepository, JobQueue } from '../ports/storage';
import type { VectorIndex } from '../ports/search';
import { LIMITS } from '../policy/limits';

export interface QueueDeps {
  jobs: JobQueue;
  items: ItemRepository;
  counters: DailyCounters;
  vectors: VectorIndex;
  clock: Clock;
}

export interface JobView {
  id: JobId;
  kind: Job['kind'];
  status: Job['status'];
  attempts: number;
  error: string | null;
  itemId: string | null;
  itemTitle: string | null;
  createdAt: number;
  runAfter: number;
}

/** 처리 대기열 (FR-30): 내 작업만, 최신순 */
export async function listMyJobs(d: Pick<QueueDeps, 'jobs' | 'items'>, user: User, limit = 30): Promise<JobView[]> {
  const jobs = await d.jobs.list(user.id, Math.min(limit, 100));
  const items = new Map((await d.items.getMany(user.id, jobs.map((j) => j.itemId).filter((x): x is NonNullable<typeof x> => !!x))).map((i) => [i.id, i]));
  return jobs.map((j) => ({ id: j.id, kind: j.kind, status: j.status, attempts: j.attempts, error: j.error, itemId: j.itemId, itemTitle: j.itemId ? items.get(j.itemId)?.title ?? null : null, createdAt: j.createdAt, runAfter: j.runAfter }));
}

/** 실패한 작업 다시 시도: 실패 상태만, 바로 줄 세움 */
export async function retryJob(d: Pick<QueueDeps, 'jobs' | 'clock'>, user: User, id: JobId): Promise<Result<true>> {
  const j = await d.jobs.get(id);
  if (!j || j.userId !== user.id) return err('not_found');
  if (j.status !== 'failed') return err('VALIDATION', { field: 'status' });
  // fail(retryAt)로 다시 queued로 돌린다 (시도 횟수는 그대로라 한 번 더 기회)
  await d.jobs.fail(j.id, j.version, j.error ?? 'retry', d.clock.now());
  return ok(true);
}

export interface UsageSummary {
  items: number;
  bytes: number;
  storageCap: number;
  vectors: number;
  vectorCap: number;
  aiCallsToday: number;
  aiCallsCap: number | null;
  serviceNeuronsToday: number;
  neuronBudget: number;
  /** 무료 한도만 쓰므로 언제나 0 (설계 목표를 화면에 그대로 보여 준다) */
  extraCostKrw: 0;
}

export async function usageSummary(d: Pick<QueueDeps, 'items' | 'counters' | 'vectors' | 'clock'>, user: User): Promise<UsageSummary> {
  const day = utcDay(d.clock.now());
  const [stats, mine, service, vectors] = await Promise.all([d.items.stats(user.id), d.counters.get(day, user.id), d.counters.get(day, '*'), d.vectors.count(user.id)]);
  return {
    items: stats.count, bytes: stats.bytes, storageCap: LIMITS.storageBytes[user.role], vectors, vectorCap: LIMITS.vectors[user.role],
    aiCallsToday: mine.aiCalls, aiCallsCap: user.role === 'member' ? LIMITS.memberAiCallsPerDay : null,
    serviceNeuronsToday: Math.round(service.neurons * 10) / 10, neuronBudget: LIMITS.neuronBudget, extraCostKrw: 0,
  };
}

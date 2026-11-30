import type { Item, Job, JobId, Locator, User } from '../domain/types';
import { asChunkId, asJobId } from '../domain/types';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import { MS } from '../domain/util';
import type { Clock } from '../ports/system';
import type { AnswerStore, BlobStorage, SettingsStore, CategoryRepository, ChunkRepository, DailyCounters, ItemRepository, JobQueue, UsageLedger, UserRepository } from '../ports/storage';
import type { KeywordIndex } from '../ports/search';
import type { RunnerPresence } from '../ports/io';
import type { IdGenerator } from '../ports/system';
import { buildClassifyPrompt } from '../ai/prompts';
import { parseClassifyOutput } from '../ai/outputs';
import { classifyByRules } from '../ai/rules-classifier';
import { chunkBlocks } from '../search/chunker';
import { LIMITS } from '../policy/limits';
import { applyClassification, classifyInput, getAiMode, recordLlmUsage } from './classify';
import { completeAnswerJob } from './answer';
import { buildCareerTask, completeCareerTask } from '../career/usecases';
import type { CareerRepository } from '../career/ports';
import type { Embedder } from '../ports/ai';

const CAREER_KINDS = ['career_ai', 'career_gap', 'career_interview'] as const;
const isCareer = (k: Job['kind']) => (CAREER_KINDS as readonly string[]).includes(k);

export interface RunnerDeps {
  answers: AnswerStore;
  settings: SettingsStore;
  items: ItemRepository;
  chunks: ChunkRepository;
  users: UserRepository;
  categories: CategoryRepository;
  keywordIndex: KeywordIndex;
  blobs: BlobStorage;
  jobs: JobQueue;
  usage: UsageLedger;
  counters: DailyCounters;
  presence: RunnerPresence;
  ids: IdGenerator;
  clock: Clock;
  career: CareerRepository;
  embedder: Embedder;
}

/** 러너에게 넘기는 일감: 러너는 D1·KV를 모르고 이것만 보고 일한다 */
export type RunnerTask =
  | { jobId: JobId; version: number; kind: 'classify'; system: string; prompt: string; locale: User['locale'] }
  | { jobId: JobId; version: number; kind: 'extract'; fileName: string; mime: string; size: number }
  /** 요약 답변 (FR-20): 근거는 프롬프트 안에 이미 들어 있다 */
  | { jobId: JobId; version: number; kind: 'answer'; system: string; prompt: string; locale: User['locale'] }
  /** 취업 준비 다듬기 (공고 해석·경험 카드·갭 분석·면접 질문). smart면 답변 모델로 */
  | { jobId: JobId; version: number; kind: 'career'; system: string; prompt: string; tier: 'fast' | 'smart'; locale: User['locale'] };

/** 소유자 작업만 임대한다 (D-28: 회원 자료는 러너가 가져가지 못함) */
export async function leaseRunnerTasks(d: RunnerDeps, a: { runnerId: string; limit: number }): Promise<RunnerTask[]> {
  const now = d.clock.now();
  await d.presence.heartbeat(a.runnerId, now);
  const owners = (await d.users.list()).filter((u) => u.role === 'owner').map((u) => u.id);
  if (!owners.length) return [];
  // 분류는 처리 방식이 '구독(auto)'인 소유자 것만, 추출은 소유자 것 모두
  const autoOwners: typeof owners = [];
  for (const o of owners) if ((await getAiMode(d, o)) === 'auto') autoOwners.push(o);
  const limit = Math.min(a.limit, 5);
  const jobs = [
    // 사람이 기다리는 답변을 먼저
    ...(autoOwners.length ? await d.jobs.lease({ kinds: ['answer'], userIds: autoOwners, now, leaseMs: LIMITS.leaseMs, by: a.runnerId, limit }) : []),
    ...(autoOwners.length ? await d.jobs.lease({ kinds: [...CAREER_KINDS], userIds: autoOwners, now, leaseMs: LIMITS.leaseMs, by: a.runnerId, limit }) : []),
    ...await d.jobs.lease({ kinds: ['extract'], userIds: owners, now, leaseMs: LIMITS.leaseMs, by: a.runnerId, limit }),
    ...(autoOwners.length ? await d.jobs.lease({ kinds: ['classify', 'reclassify'], userIds: autoOwners, now, leaseMs: LIMITS.leaseMs, by: a.runnerId, limit }) : []),
  ].slice(0, limit * 2);
  const tasks: RunnerTask[] = [];
  for (const j of jobs) {
    if (j.kind === 'answer') {
      const user = await d.users.findById(j.userId);
      if (!user) { await d.jobs.complete(j.id, j.version); continue; }
      tasks.push({ jobId: j.id, version: j.version, kind: 'answer', system: String(j.payload.system), prompt: String(j.payload.prompt), locale: user.locale });
      continue;
    }
    if (isCareer(j.kind)) {
      const user = await d.users.findById(j.userId);
      const t = user ? await buildCareerTask(d, j, user.locale) : null;
      // 그사이 공고·경험이 바뀌었거나 지워졌다: 낡은 작업은 끝낸다
      if (!user || !t) { await d.jobs.complete(j.id, j.version); continue; }
      tasks.push({ jobId: j.id, version: j.version, kind: 'career', system: t.system, prompt: t.prompt, tier: t.tier, locale: user.locale });
      continue;
    }
    const item = j.itemId ? await d.items.get(j.userId, j.itemId) : null;
    const user = await d.users.findById(j.userId);
    if (!item || !user || item.trashedAt !== null) { await d.jobs.complete(j.id, j.version); continue; }
    if (j.kind === 'extract') {
      if (!item.blobKey) { await d.jobs.fail(j.id, j.version, 'no_original', null); continue; }
      tasks.push({ jobId: j.id, version: j.version, kind: 'extract', fileName: item.fileName, mime: item.mime, size: item.size });
    } else {
      const cats = (await d.categories.list(user.id)).map((c) => c.name);
      const p = buildClassifyPrompt({ locale: user.locale, fileName: item.fileName, kind: item.kind, text: await classifyInput(d, item), categories: cats });
      tasks.push({ jobId: j.id, version: j.version, kind: 'classify', system: p.system, prompt: p.prompt, locale: user.locale });
    }
  }
  return tasks;
}

/** 러너가 원본을 받아 갈 때: 자기가 임대한 추출 작업의 원본만 */
export async function runnerBlob(d: RunnerDeps, jobId: JobId, runnerId: string): Promise<{ data: Uint8Array; mime: string } | null> {
  const job = await d.jobs.get(jobId);
  if (!job || job.kind !== 'extract' || job.status !== 'leased' || job.leasedBy !== runnerId || !job.itemId) return null;
  const item = await d.items.get(job.userId, job.itemId);
  return item?.blobKey ? d.blobs.get(item.blobKey) : null;
}

interface LlmText { text: string; inputTokens?: number; outputTokens?: number; model?: string; ms?: number }
export type RunnerResult =
  | ({ kind: 'classify' } & LlmText)
  | ({ kind: 'answer' } & LlmText)
  | ({ kind: 'career' } & LlmText)
  | { kind: 'extract'; title?: string; blocks: { text: string; locator: Locator }[] };

/** 취업 작업은 공고 단위라 항목이 없을 수 있다: 소유자 것·임대한 러너인지만 본다 */
async function leasedCareer(d: RunnerDeps, jobId: JobId, version: number, runnerId: string): Promise<Job | null> {
  const job = await d.jobs.get(jobId);
  if (!job || !isCareer(job.kind) || job.status !== 'leased' || job.version !== version || job.leasedBy !== runnerId) return null;
  const user = await d.users.findById(job.userId);
  return user?.role === 'owner' ? job : null;
}

async function ownedLeased(d: RunnerDeps, jobId: JobId, version: number, runnerId: string): Promise<{ job: Job; item: Item; user: User } | null> {
  const job = await d.jobs.get(jobId);
  if (!job || job.status !== 'leased' || job.version !== version || job.leasedBy !== runnerId || !job.itemId) return null;
  const [item, user] = await Promise.all([d.items.get(job.userId, job.itemId), d.users.findById(job.userId)]);
  return item && user && user.role === 'owner' ? { job, item, user } : null;
}

/** 러너의 결과 보고. 버전이 맞아야 반영한다 (두 번 반영되지 않게) */
export async function completeRunnerTask(d: RunnerDeps, a: { jobId: JobId; version: number; runnerId: string; result: RunnerResult }): Promise<Result<{ applied: string; reason?: string }>> {
  if (a.result.kind === 'answer') {
    // 답변 작업은 항목에 매이지 않는다: 소유자 것인지·임대한 러너인지만 본다
    const job = await d.jobs.get(a.jobId);
    const user = job ? await d.users.findById(job.userId) : null;
    if (!job || job.kind !== 'answer' || job.status !== 'leased' || job.version !== a.version || job.leasedBy !== a.runnerId || user?.role !== 'owner') return err('JOB_CONFLICT');
    const good = await completeAnswerJob(d, job, a.result);
    if (good) { if (!(await d.jobs.complete(job.id, job.version))) return err('JOB_CONFLICT'); }
    else await d.jobs.fail(job.id, job.version, 'bad_answer_output', null);
    return ok({ applied: good ? 'runner' : 'failed' });
  }
  if (a.result.kind === 'career') {
    const job = await leasedCareer(d, a.jobId, a.version, a.runnerId);
    if (!job) return err('JOB_CONFLICT');
    const r = a.result;
    const out = await completeCareerTask(d, job, r.text, { inputTokens: r.inputTokens ?? 0, outputTokens: r.outputTokens ?? 0, model: r.model ?? 'claude', ms: r.ms ?? 0 });
    // 검증에 걸리면 규칙 결과를 그대로 두고 끝낸다 (다시 해도 같은 답일 가능성이 커서). 까닭은 러너 로그에 남긴다
    if (!(await d.jobs.complete(job.id, job.version))) return err('JOB_CONFLICT');
    return ok(out === true ? { applied: 'runner' } : { applied: 'rules', reason: out });
  }
  const ctx = await ownedLeased(d, a.jobId, a.version, a.runnerId);
  if (!ctx) return err('JOB_CONFLICT');
  const { job, item, user } = ctx;
  const now = d.clock.now();
  if (a.result.kind === 'classify') {
    if (job.kind !== 'classify' && job.kind !== 'reclassify') return err('VALIDATION', { field: 'kind' });
    await recordLlmUsage(d, user, { provider: 'runner', model: a.result.model ?? 'claude', inputTokens: a.result.inputTokens ?? 0, outputTokens: a.result.outputTokens ?? 0, neurons: 0 }, 'classify', a.result.ms ?? 0);
    const parsed = parseClassifyOutput(a.result.text);
    const out = parsed ?? classifyByRules({ fileName: item.fileName, kind: item.kind, text: await classifyInput(d, item), locale: user.locale });
    await applyClassification(d, item, out, parsed ? 'runner' : 'rules');
    if (!(await d.jobs.complete(job.id, job.version))) return err('JOB_CONFLICT');
    return ok({ applied: parsed ? 'runner' : 'rules' });
  }
  if (job.kind !== 'extract') return err('VALIDATION', { field: 'kind' });
  const drafts = chunkBlocks(a.result.blocks.map((b) => ({ text: String(b.text).slice(0, 20_000), locator: b.locator }))).slice(0, 2000);
  const chunks = drafts.map((c) => ({ id: asChunkId(`${item.id}:${c.ord}`), itemId: item.id, userId: user.id, ord: c.ord, text: c.text, locator: c.locator }));
  if (chunks.length) {
    await d.chunks.insertMany(chunks);
    await d.keywordIndex.index(user.id, chunks.map((c) => ({ id: c.id, itemId: item.id, text: c.text })));
  }
  const patch: Partial<Item> = { status: chunks.length ? 'processing' : 'ready', textLength: drafts.reduce((s, c) => s + c.text.length, 0), updatedAt: now };
  if (a.result.title && !item.userEdited.title) patch.title = a.result.title.slice(0, 200);
  await d.items.update(user.id, item.id, patch);
  if (chunks.length) {
    for (const kind of ['embed', 'classify'] as const) {
      if (await d.jobs.get(asJobId(`${item.id}:${kind}:0`))) continue;
      await d.jobs.enqueue({ id: asJobId(`${item.id}:${kind}:0`), userId: user.id, itemId: item.id, kind, status: 'queued', attempts: 0, runAfter: now, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: now });
    }
  }
  if (!(await d.jobs.complete(job.id, job.version))) return err('JOB_CONFLICT');
  return ok({ applied: `extract:${chunks.length}` });
}

/** 러너의 실패 보고: 3번까지 다시 시도, 그 뒤엔 실패로 두고 분류는 규칙으로라도 정리 */
export async function failRunnerTask(d: RunnerDeps, a: { jobId: JobId; version: number; runnerId: string; error: string }): Promise<Result<{ retry: boolean }>> {
  const cj = await leasedCareer(d, a.jobId, a.version, a.runnerId);
  if (cj) {
    // 규칙 결과가 이미 화면에 있으니, 다 실패해도 그대로 두면 된다
    const retry = cj.attempts < LIMITS.jobAttempts;
    await d.jobs.fail(cj.id, cj.version, a.error.slice(0, 300), retry ? d.clock.now() + 2 ** cj.attempts * MS.minute : null);
    return ok({ retry });
  }
  const ctx = await ownedLeased(d, a.jobId, a.version, a.runnerId);
  if (!ctx) return err('JOB_CONFLICT');
  const { job, item, user } = ctx;
  const now = d.clock.now();
  const retry = job.attempts < LIMITS.jobAttempts;
  await d.jobs.fail(job.id, job.version, a.error.slice(0, 300), retry ? now + 2 ** job.attempts * MS.minute : null);
  if (!retry) {
    if (job.kind === 'extract') await d.items.update(user.id, item.id, { status: 'failed', updatedAt: now });
    else await applyClassification(d, item, classifyByRules({ fileName: item.fileName, kind: item.kind, text: await classifyInput(d, item), locale: user.locale }), 'rules');
  }
  return ok({ retry });
}


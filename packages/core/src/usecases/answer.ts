import { utcDay } from '../domain/util';
import type { Chunk, JobId, Locale, Locator, User } from '../domain/types';
import { asJobId } from '../domain/types';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import type { Hasher } from '../ports/system';
import type { AnswerStore, StoredAnswer } from '../ports/storage';
import type { AiMode } from '../policy/ai-routing';
import { buildAnswerPrompt, selectAnswerSources } from '../ai/prompts';
import type { AnswerSource } from '../ai/prompts';
import { parseAnswerOutput } from '../ai/outputs';
import { answerCacheKey } from '../ai/answer-cache';
import { estimateNeurons, estimateTokens, LIMITS } from '../policy/limits';
import { searchItems } from './search';
import type { SearchDeps, SearchFilters } from './search';
import { decideAiRoute, recordLlmUsage } from './classify';
import type { ClassifyDeps } from './classify';

/**
 * 요약 답변 (FR-20, Day 40). 검색으로 찾은 근거 조각(최대 8개·약 3,000토큰)만 보고 답하고, 문장마다 근거 번호를 단다.
 * - 같은 질문·근거·언어·모델이면 캐시로 답한다 (AI 호출 0회)
 * - 소유자: 러너(구독)에 맡기고 작업 번호를 돌려준다. 러너가 꺼져 있으면 Workers AI가 바로 답한다
 * - 회원: Workers AI (하루 30건·서비스 뉴런 예산 안에서)
 */
export type AnswerDeps = SearchDeps & Pick<ClassifyDeps, 'users' | 'jobs' | 'usage' | 'counters' | 'settings' | 'presence' | 'quota' | 'memberModel' | 'ids' | 'clock'> & {
  answers: AnswerStore;
  hasher: Hasher;
};

export interface AnswerSourceView { n: number; chunkId: string; itemId: string; title: string; locator: Locator; snippet: string }
export type AnswerView =
  | { status: 'done'; answer: string; citations: number[]; sources: AnswerSourceView[]; provider: string; model: string; cached: boolean; inputTokens: number; outputTokens: number }
  | { status: 'pending'; jobId: JobId; sources: AnswerSourceView[] }
  | { status: 'no_sources'; sources: [] };

/** 프롬프트에 넣는 짧은 위치 표시 (언어와 상관없이) */
export function locatorLabel(l: Locator): string {
  return [l.page !== undefined ? `p.${l.page}` : '', l.slide !== undefined ? `slide ${l.slide}` : '', l.sheet ? `${l.sheet}${l.row ? `!${l.row}` : ''}` : '', l.time ?? '', l.section ? `§${l.section.slice(0, 40)}` : ''].filter(Boolean).join(' ');
}

const ROUTE_MODEL = { runner: 'runner', 'workers-ai': 'workers-ai' } as const;

async function gatherSources(d: AnswerDeps, user: User, q: string, filters: SearchFilters, locale: Locale): Promise<{ sources: AnswerSource[]; chunks: Map<string, Chunk> }> {
  const res = await searchItems(d, user, q, filters, locale);
  const picks = res.hits.filter((h) => h.evidence).slice(0, LIMITS.answerChunks);
  const chunks = new Map((await d.chunks.getMany(user.id, picks.map((h) => h.evidence!.chunkId as Chunk['id']))).map((c) => [c.id as string, c]));
  const sources = selectAnswerSources(picks.flatMap((h) => {
    const c = chunks.get(h.evidence!.chunkId);
    return c ? [{ chunkId: c.id, itemId: h.item.id, title: h.item.title, locator: locatorLabel(c.locator), text: c.text }] : [];
  }));
  return { sources, chunks };
}

const views = (sources: AnswerSource[], chunks: Map<string, Chunk>): AnswerSourceView[] =>
  sources.map((s) => ({ n: s.n, chunkId: s.chunkId, itemId: s.itemId, title: s.title, locator: chunks.get(s.chunkId)?.locator ?? {}, snippet: s.text.replace(/\s+/gu, ' ').slice(0, 160) }));

const doneView = (a: StoredAnswer, sources: AnswerSourceView[], cached: boolean): AnswerView => ({
  status: 'done', answer: a.answer, citations: a.citations, sources, provider: a.provider, model: a.model, cached, inputTokens: a.inputTokens, outputTokens: a.outputTokens,
});

export async function askQuestion(d: AnswerDeps, user: User, input: { q: string; locale?: Locale; filters?: SearchFilters; prefer?: Extract<AiMode, 'workers-ai'> }): Promise<Result<AnswerView>> {
  const q = input.q.trim().slice(0, 500);
  if (!q) return err('VALIDATION', { field: 'q' });
  const locale = input.locale ?? user.locale;
  const { sources, chunks } = await gatherSources(d, user, q, input.filters ?? {}, locale);
  if (!sources.length) return ok({ status: 'no_sources', sources: [] });
  const sv = views(sources, chunks);
  const chunkIds = sources.map((s) => s.chunkId);
  const keyFor = (model: string) => answerCacheKey(d.hasher, { question: q, chunkIds, locale, model });

  // 캐시: 어느 경로로 만든 답이든 같은 질문·근거면 그대로 (구독 답을 먼저)
  for (const m of [ROUTE_MODEL.runner, ROUTE_MODEL['workers-ai']]) {
    const hit = await d.answers.get(user.id, await keyFor(m));
    if (hit) {
      await d.counters.add(utcDay(d.clock.now()), user.id, { cacheHits: 1 });
      return ok(doneView(hit, sv, true));
    }
  }

  const prompt = buildAnswerPrompt({ locale, question: q, sources });
  const estimate = estimateNeurons('@cf/qwen/qwen3-30b-a3b-fp8', Math.max(estimateTokens(prompt.system + prompt.prompt), LIMITS.answerInputTokens), LIMITS.outputTokens);
  const route = await decideAiRoute(d, user, 'answer', estimate, input.prefer);
  const now = d.clock.now();

  if (route.route === 'none' || route.route === 'rules') return err(route.reason, route.reason === 'MEMBER_DAILY_LIMIT' ? { limit: LIMITS.memberAiCallsPerDay } : undefined);
  if (route.route === 'wait') return err('AI_DISABLED');

  if (route.route === 'runner') {
    const key = await keyFor(ROUTE_MODEL.runner);
    const jobId = asJobId(`ans:${key.slice(4, 20)}:${now}`);
    await d.jobs.enqueue({
      id: jobId, userId: user.id, itemId: null, kind: 'answer', status: 'queued', attempts: 0, runAfter: now, leaseUntil: null, leasedBy: null,
      payload: { cacheKey: key, chunkIds, locale, system: prompt.system, prompt: prompt.prompt, sources: sources.length }, error: null, version: 0, createdAt: now,
    });
    return ok({ status: 'pending', jobId, sources: sv });
  }

  // Workers AI: 틀린 JSON이면 한 번 더
  const key = await keyFor(ROUTE_MODEL['workers-ai']);
  let parsed: ReturnType<typeof parseAnswerOutput> = null;
  let last: { model: string; inputTokens: number; outputTokens: number } = { model: '', inputTokens: 0, outputTokens: 0 };
  for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
    const t0 = d.clock.now();
    const r = await d.memberModel.complete({ purpose: 'answer', ...prompt, locale, prompt: attempt ? `${prompt.prompt}\n\n(JSON 하나만 출력하라 / output one JSON object only)` : prompt.prompt });
    await recordLlmUsage(d, user, r, 'answer', d.clock.now() - t0);
    last = { model: r.model, inputTokens: last.inputTokens + r.inputTokens, outputTokens: last.outputTokens + r.outputTokens };
    parsed = parseAnswerOutput(r.text, sources.length);
  }
  if (!parsed) return err('AI_FAILED');
  const stored: StoredAnswer = { key, userId: user.id, answer: parsed.answer, citations: parsed.citations, chunkIds, locale, provider: d.memberModel.provider, model: last.model, inputTokens: last.inputTokens, outputTokens: last.outputTokens, createdAt: now };
  await d.answers.put(stored);
  return ok(doneView(stored, sv, false));
}

/** 러너에 맡긴 답변 기다리기 (GET /api/jobs/:id). 근거 목록은 처음 응답에 이미 있다 */
export async function getAnswerJob(d: Pick<AnswerDeps, 'jobs' | 'answers'>, user: User, jobId: JobId): Promise<Result<{ status: 'pending' | 'failed' } | Omit<Extract<AnswerView, { status: 'done' }>, 'sources'>>> {
  const job = await d.jobs.get(jobId);
  if (!job || job.userId !== user.id || job.kind !== 'answer') return err('not_found');
  if (job.status === 'failed') return ok({ status: 'failed' });
  if (job.status !== 'done') return ok({ status: 'pending' });
  const a = await d.answers.get(user.id, String(job.payload.cacheKey));
  if (!a) return ok({ status: 'failed' });
  const { sources: _s, ...rest } = doneView(a, [], false) as Extract<AnswerView, { status: 'done' }>;
  return ok(rest);
}

/** 러너가 보낸 답 반영: 검증해서 캐시에 넣는다 (틀린 형식이면 실패로) */
export async function completeAnswerJob(d: Pick<AnswerDeps, 'answers' | 'usage' | 'counters' | 'users' | 'clock'>, job: { userId: User['id']; payload: Record<string, unknown> }, r: { text: string; inputTokens?: number; outputTokens?: number; model?: string; ms?: number }): Promise<boolean> {
  const user = await d.users.findById(job.userId);
  if (!user) return false;
  await recordLlmUsage(d, user, { provider: 'runner', model: r.model ?? 'claude', inputTokens: r.inputTokens ?? 0, outputTokens: r.outputTokens ?? 0, neurons: 0 }, 'answer', r.ms ?? 0);
  const parsed = parseAnswerOutput(r.text, Number(job.payload.sources ?? 0));
  if (!parsed) return false;
  await d.answers.put({
    key: String(job.payload.cacheKey), userId: user.id, answer: parsed.answer, citations: parsed.citations, chunkIds: (job.payload.chunkIds as string[]) ?? [],
    locale: String(job.payload.locale ?? user.locale), provider: 'runner', model: r.model ?? 'claude', inputTokens: r.inputTokens ?? 0, outputTokens: r.outputTokens ?? 0, createdAt: d.clock.now(),
  });
  return true;
}

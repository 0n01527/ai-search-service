import type { AiProvider, Category, CategoryId, Item, Job, User } from '../domain/types';
import { asCategoryId, asJobId } from '../domain/types';
import { utcDay, MS, dayStart } from '../domain/util';
import type { LanguageModel } from '../ports/ai';
import type { Clock, IdGenerator } from '../ports/system';
import type { CategoryRepository, ChunkRepository, DailyCounters, ItemRepository, JobQueue, SettingsStore, UsageLedger, UserRepository } from '../ports/storage';
import type { RunnerPresence } from '../ports/io';
import type { QuotaPolicy } from '../policy/quota';
import { routeAi } from '../policy/ai-routing';
import type { AiMode, AiRoute } from '../policy/ai-routing';
import { matchCategory } from '../policy/category-matcher';
import { estimateNeurons, estimateTokens, LIMITS } from '../policy/limits';
import { buildClassifyPrompt } from '../ai/prompts';
import { parseClassifyOutput } from '../ai/outputs';
import type { ClassifyOutput } from '../ai/outputs';
import { classifyByRules } from '../ai/rules-classifier';
import { SETTING } from './auth';

export interface ClassifyDeps {
  items: ItemRepository;
  chunks: ChunkRepository;
  users: UserRepository;
  categories: CategoryRepository;
  jobs: JobQueue;
  usage: UsageLedger;
  counters: DailyCounters;
  settings: SettingsStore;
  presence: RunnerPresence;
  quota: QuotaPolicy;
  memberModel: LanguageModel;
  ids: IdGenerator;
  clock: Clock;
}

/** 카테고리 색: 이름으로 정해지는 차분한 색 10개 (같은 이름은 늘 같은 색) */
const PALETTE = ['#0E5C57', '#3B5590', '#7A6A2A', '#8A3B5C', '#2E7146', '#B4531A', '#5B4A9B', '#2763A8', '#6B6B6B', '#9B3B3B'];
export function categoryColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length]!;
}

/** 분류 입력: 앞쪽 조각부터 약 2,000토큰 */
export async function classifyInput(d: Pick<ClassifyDeps, 'chunks'>, item: Item): Promise<string> {
  const chunks = await d.chunks.listByItem(item.userId, item.id);
  let text = '';
  for (const c of chunks) {
    if (estimateTokens(text) > LIMITS.classifyInputTokens) break;
    text += `${c.text}\n\n`;
  }
  return text.trim() || item.title;
}

/** 카테고리 정하기: 기존 것과 맞추고, 없으면 최대 2단계로 새로 만든다 */
async function resolveCategory(d: Pick<ClassifyDeps, 'categories' | 'ids' | 'clock'>, userId: Item['userId'], suggested: string, existing: Category[]): Promise<CategoryId> {
  const dec = matchCategory(suggested, existing);
  if (dec.action === 'use') return dec.id;
  const now = d.clock.now();
  let parentId: CategoryId | null = null;
  if (dec.parent?.action === 'use') parentId = dec.parent.id;
  else if (dec.parent?.action === 'create') {
    parentId = asCategoryId(d.ids.next());
    await d.categories.create({ id: parentId, userId, name: dec.parent.name, parentId: null, color: categoryColor(dec.parent.name), createdAt: now });
  }
  const id = asCategoryId(d.ids.next());
  await d.categories.create({ id, userId, name: dec.name, parentId, color: categoryColor(dec.name), createdAt: now });
  return id;
}

/**
 * 분류 결과 반영 (FR-10·11·12). 사용자가 고친 제목·카테고리·태그는 덮어쓰지 않는다(FR-21).
 * 러너가 보낸 결과도 이 함수로 들어온다.
 */
export async function applyClassification(d: Pick<ClassifyDeps, 'items' | 'categories' | 'ids' | 'clock'>, item: Item, out: ClassifyOutput, provider: AiProvider): Promise<Item> {
  const existing = await d.categories.list(item.userId);
  const patch: Partial<Item> = {
    summaryShort: out.summaryShort, summaryLong: out.summaryLong, docType: out.docType, entities: out.entities.slice(0, 5),
    docDate: item.docDate ?? out.docDate, aiProvider: provider, status: 'ready', updatedAt: d.clock.now(),
  };
  if (!item.userEdited.title && out.title) patch.title = out.title;
  if (!item.userEdited.category) patch.categoryId = await resolveCategory(d, item.userId, out.category, existing);
  if (!item.userEdited.tags) patch.tags = [...new Set(out.tags.map((t) => t.replace(/^#/u, '').trim()).filter(Boolean))].slice(0, 8);
  await d.items.update(item.userId, item.id, patch);
  return { ...item, ...patch };
}

/** AI 경로 정하기 (설계서 12장 표). mode를 주면 사용자 설정 대신 그것으로 (답변의 "무료 AI로 바로 답하기") */
export async function decideAiRoute(d: Pick<ClassifyDeps, 'counters' | 'settings' | 'presence' | 'quota' | 'clock'>, user: User, purpose: 'classify' | 'answer', estimate: number, modeOverride?: AiMode): Promise<AiRoute> {
  const now = d.clock.now();
  const day = utcDay(now);
  const [service, mine, aiSetting, online, saved] = await Promise.all([d.counters.get(day, '*'), d.counters.get(day, user.id), d.settings.get(SETTING.aiEnabled), d.presence.isOnline(now), getAiMode(d, user.id)]);
  // 사용자가 AI를 껐으면 바꿔 부를 수 없다
  const mode = saved === 'off' ? 'off' : modeOverride ?? saved;
  return routeAi({
    purpose, role: user.role, runnerOnline: online, aiEnabled: aiSetting !== 'false', mode,
    llmAllowed: d.quota.canUseLlm({ role: user.role, serviceNeuronsToday: service.neurons, estimatedNeurons: estimate, memberCallsToday: mine.aiCalls }),
  });
}

const MODES: AiMode[] = ['auto', 'workers-ai', 'off'];
/** 사용자별 AI 처리 방식 (FR-30). 설정 저장소 키 ai_mode:<userId> */
export async function getAiMode(d: Pick<ClassifyDeps, 'settings'>, userId: User['id']): Promise<AiMode> {
  const v = await d.settings.get(`ai_mode:${userId}`);
  return MODES.includes(v as AiMode) ? (v as AiMode) : 'auto';
}
/** 모든 사용자의 처리 방식 (Cron용, 질의 한 번) */
export async function allAiModes(d: Pick<ClassifyDeps, 'settings'>): Promise<Map<string, AiMode>> {
  const all = await d.settings.listPrefix('ai_mode:');
  return new Map(Object.entries(all).map(([k, v]) => [k.slice('ai_mode:'.length), MODES.includes(v as AiMode) ? (v as AiMode) : 'auto']));
}
export async function setAiMode(d: Pick<ClassifyDeps, 'settings'>, userId: User['id'], mode: AiMode): Promise<AiMode> {
  if (!MODES.includes(mode)) throw new Error('bad_mode');
  await d.settings.set(`ai_mode:${userId}`, mode);
  return mode;
}

export type ClassifyOutcome = 'ai' | 'rules' | 'runner' | 'waiting' | 'skipped' | 'failed';

/**
 * 클라우드 분류 작업 (FR-10·11, 설계서 12장 AI 라우팅 표).
 * 소유자 자료는 러너 몫이라 그대로 둔다. 틀린 JSON은 한 번 다시 묻고, 그래도 틀리면 규칙으로 정리한다.
 */
export async function runClassifyJob(d: ClassifyDeps, job: Job): Promise<ClassifyOutcome> {
  const now = d.clock.now();
  const item = job.itemId ? await d.items.get(job.userId, job.itemId) : null;
  const user = await d.users.findById(job.userId);
  if (!item || !user || item.trashedAt !== null) { await d.jobs.complete(job.id, job.version); return 'skipped'; }

  const input = await classifyInput(d, item);
  const cats = (await d.categories.list(user.id)).map((c) => c.name);
  const prompt = buildClassifyPrompt({ locale: user.locale, fileName: item.fileName, kind: item.kind, text: input, categories: cats });
  // 넉넉하게 어림한다(입력은 상한 2,000토큰으로): 어림이 실제보다 작으면 예산을 넘을 수 있다
  const estimate = estimateNeurons(d.memberModel.provider === 'workers-ai' ? '@cf/qwen/qwen3-30b-a3b-fp8' : 'x', Math.max(estimateTokens(prompt.system + prompt.prompt), LIMITS.classifyInputTokens), LIMITS.outputTokens);
  const route = await decideAiRoute(d, user, 'classify', estimate);

  if (route.route === 'runner') {
    // 러너가 임대해 가도록 둔다 (클라우드는 손대지 않음)
    await d.jobs.defer(job.id, job.version, now);
    return 'runner';
  }
  if (route.route === 'wait') {
    await d.items.update(user.id, item.id, { status: 'awaiting_ai', updatedAt: now });
    // 러너만 소유자 분류를 가져가므로 바로 다시 줄을 세운다 (러너가 켜지면 곧장 처리)
    await d.jobs.defer(job.id, job.version, now);
    return 'waiting';
  }
  if (route.route === 'rules' || route.route === 'none') {
    await applyClassification(d, item, classifyByRules({ fileName: item.fileName, kind: item.kind, text: input, locale: user.locale }), 'rules');
    await d.jobs.complete(job.id, job.version);
    if (route.route === 'rules' && route.retryTomorrow) {
      const at = dayStart(utcDay(now)) + MS.day + 20 * MS.minute;
      await d.jobs.enqueue({ id: asJobId(`${item.id}:reclassify:${utcDay(at)}`), userId: user.id, itemId: item.id, kind: 'reclassify', status: 'queued', attempts: 0, runAfter: at, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: now });
    }
    return 'rules';
  }

  // Workers AI (회원): 틀린 JSON이면 한 번 더, 그래도 틀리면 규칙
  try {
    let parsed: ClassifyOutput | null = null;
    for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
      const t0 = d.clock.now();
      const r = await d.memberModel.complete({ purpose: 'classify', ...prompt, locale: user.locale, prompt: attempt ? `${prompt.prompt}\n\n(이전 답이 JSON 형식이 아니었다. JSON 하나만 출력하라.)` : prompt.prompt });
      await recordLlmUsage(d, user, r, 'classify', d.clock.now() - t0);
      parsed = parseClassifyOutput(r.text);
    }
    const out = parsed ?? classifyByRules({ fileName: item.fileName, kind: item.kind, text: input, locale: user.locale });
    await applyClassification(d, item, out, parsed ? d.memberModel.provider : 'rules');
    await d.jobs.complete(job.id, job.version);
    return parsed ? 'ai' : 'rules';
  } catch (e) {
    const retry = job.attempts < LIMITS.jobAttempts ? now + 2 ** job.attempts * MS.minute : null;
    await d.jobs.fail(job.id, job.version, String(e).slice(0, 300), retry);
    if (retry === null) {
      // 끝내 실패하면 규칙으로라도 정리해 둔다 (검색은 이미 된다)
      await applyClassification(d, item, classifyByRules({ fileName: item.fileName, kind: item.kind, text: input, locale: user.locale }), 'rules');
    }
    return 'failed';
  }
}

export async function recordLlmUsage(d: Pick<ClassifyDeps, 'usage' | 'counters' | 'clock'>, user: User, r: { provider: AiProvider; model: string; inputTokens: number; outputTokens: number; neurons: number }, purpose: 'classify' | 'answer', ms: number) {
  const at = d.clock.now();
  await d.usage.record({ userId: user.id, provider: r.provider, model: r.model, purpose, inputTokens: r.inputTokens, outputTokens: r.outputTokens, neurons: r.neurons, ms, at });
  const day = utcDay(at);
  await d.counters.add(day, '*', { neurons: r.neurons, aiCalls: 1 });
  await d.counters.add(day, user.id, { neurons: r.neurons, aiCalls: 1 });
}

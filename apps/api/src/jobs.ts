import { allAiModes, asJobId, LIMITS, processUrlJob, purgeOldTrash, runCareerJob, runClassifyJob, runEmbedJob, runPurgeJob } from '@dmi/core';
import type { ItemId, Job, JobKind, UserId } from '@dmi/core';
import type { Deps } from './deps';

async function dispatch(d: Deps, job: Job): Promise<string> {
  switch (job.kind) {
    case 'fetch': return processUrlJob(d, job);
    case 'embed': return runEmbedJob(d, job);
    case 'classify':
    case 'reclassify': return runClassifyJob(d, job);
    case 'purge': return runPurgeJob(d, job);
    // 공고·경험 해석(규칙). Claude 다듬기(career_ai·gap·interview)는 러너 몫
    case 'career': return runCareerJob(d, job);
    default:
      // extract(HWP 등)·answer는 러너·다른 경로 몫: 되돌려 둔다
      await d.jobs.defer(job.id, job.version, d.clock.now());
      return 'skipped';
  }
}

/**
 * 드롭 직후 클라우드에서 할 수 있는 작업을 바로 처리한다 (응답을 보낸 뒤 waitUntil).
 * 링크 받기 → 임베딩 → (회원이면) 분류. 소유자 분류는 러너 몫이라 러너가 꺼져 있으면 "AI 정리 대기"로 표시한다.
 */
/** 작업 하나에 드는 D1 질의 상한 어림 (Day 58 리허설: 임베딩 ~12, 분류 ~18, 링크 받기 ~15) */
export const JOB_QUERY_RESERVE = 22;

export async function kickItemJobs(d: Deps, itemId: ItemId, kinds: JobKind[] = ['fetch', 'embed', 'classify', 'career']): Promise<void> {
  for (const kind of kinds) {
    // 무료 플랜 50번 안에서: 남은 질의가 모자라면 Cron이 이어 받는다
    if (d.d1 && d.d1.left() < JOB_QUERY_RESERVE) return;
    const job = await d.jobs.claim(asJobId(`${itemId}:${kind}:0`), { now: d.clock.now(), leaseMs: LIMITS.leaseMs, by: 'api' });
    if (job) await dispatch(d, job);
  }
}

/**
 * Cron(2분마다): 임대가 끝난 작업을 풀고, 클라우드 몫(링크·임베딩·회원 분류)을 조금씩 처리한다.
 * 무료 플랜의 호출당 D1 질의 50번을 넘지 않게, 남은 질의로 끝낼 수 있는 만큼만 (최대 8개).
 */
export async function runCloudJobs(d: Deps, opts: { max?: number } = {}): Promise<Record<string, number>> {
  const now = d.clock.now();
  const stats: Record<string, number> = { released: await d.jobs.releaseExpired(now), purged: await purgeOldTrash(d, 10) };
  // 클라우드가 분류할 사용자: 회원 + 처리 방식을 Workers AI·끄기로 바꾼 소유자 (구독 러너 몫은 제외)
  const members: UserId[] = [];
  const [users, modes] = await Promise.all([d.users.list(), allAiModes(d)]);
  for (const u of users) {
    if (u.status !== 'active') continue;
    if (u.role === 'member' || (modes.get(u.id) ?? 'auto') !== 'auto') members.push(u.id);
  }
  const batches: { kinds: JobKind[]; userIds?: UserId[] }[] = [{ kinds: ['purge'] }, { kinds: ['fetch', 'embed'] }, { kinds: ['classify', 'reclassify'], userIds: members }, { kinds: ['career'] }];
  let left = opts.max ?? 8;
  for (const b of batches) {
    if (left <= 0) break;
    // 남은 D1 질의로 끝낼 수 있는 만큼만 빌린다 (빌린 뒤 못 하면 시도 횟수만 날아간다)
    const room = d.d1 ? Math.floor((d.d1.left() - 2) / JOB_QUERY_RESERVE) : left;
    if (room <= 0) { stats.budget = 1; break; }
    const jobs = await d.jobs.lease({ ...b, now, leaseMs: LIMITS.leaseMs, by: 'cron', limit: Math.min(left, room) });
    left -= jobs.length;
    for (const j of jobs) {
      const r = await dispatch(d, j).catch((e) => { console.error('[cron]', j.kind, e); return 'error'; });
      stats[`${j.kind}:${r}`] = (stats[`${j.kind}:${r}`] ?? 0) + 1;
    }
  }
  return stats;
}

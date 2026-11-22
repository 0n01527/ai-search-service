import { asJobId, LIMITS, processUrlJob, runEmbedJob } from '@dmi/core';
import type { ItemId, JobKind } from '@dmi/core';
import type { Deps } from './deps';

/**
 * 드롭 직후 클라우드에서 할 수 있는 작업을 바로 처리한다 (응답을 보낸 뒤 waitUntil).
 * 놓친 작업은 Cron(Day 22)이 다시 잡는다. 분류(classify)는 AI 경로를 골라야 해서 Day 22에서.
 */
export async function kickItemJobs(d: Deps, itemId: ItemId, kinds: JobKind[] = ['extract', 'embed']): Promise<void> {
  for (const kind of kinds) {
    const job = await d.jobs.claim(asJobId(`${itemId}:${kind}:0`), { now: d.clock.now(), leaseMs: LIMITS.leaseMs, by: 'api' });
    if (!job) continue;
    if (kind === 'extract') {
      const item = await d.items.get(job.userId, itemId);
      // 링크만 클라우드에서 추출한다 (HWP 등은 러너 몫이라 되돌려 놓는다)
      if (item?.kind !== 'url') { await d.jobs.defer(job.id, job.version, d.clock.now()); continue; }
      await processUrlJob(d, job);
    } else if (kind === 'embed') {
      await runEmbedJob(d, job);
    }
  }
}

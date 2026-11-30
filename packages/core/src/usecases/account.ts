import type { Job, User, UserId } from '../domain/types';
import { asJobId } from '../domain/types';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import { utcDay } from '../domain/util';
import type { Clock, PasswordHasher } from '../ports/system';
import type {
  AnswerStore, BlobStorage, InviteRepository, CategoryRepository, ChunkRepository, CommentRepository, DailyCounters, InboxRepository, ItemRepository, JobQueue,
  SessionRepository, SettingsStore, ShareRepository, UsageLedger, UserRepository,
} from '../ports/storage';
import type { ItemLinks, KeywordIndex, VectorIndex } from '../ports/search';

/**
 * 회원 탈퇴 (FR-37, P9). 되돌릴 수 없다: 비밀번호와 이메일을 다시 받아 확인한다.
 *
 * 1. 바로: 세션·공유 링크·사용자 행을 지운다 → 그 순간부터 로그인도, 공유 링크도 안 된다.
 * 2. 원본(KV)은 키 하나에 삭제 한 번이라 조금씩 지운다 (무료 플랜 요청당 하위 요청 한도). 남으면 `purge` 작업이 Cron에서 이어 간다.
 * 3. 원본을 다 지우면 Vectorize namespace와 D1의 남은 행을 모두 지운다.
 */
export interface AccountDeps {
  users: UserRepository;
  invites: InviteRepository;
  sessions: SessionRepository;
  passwords: PasswordHasher;
  items: ItemRepository;
  chunks: ChunkRepository;
  categories: CategoryRepository;
  keywordIndex: KeywordIndex;
  vectors: VectorIndex;
  links: ItemLinks;
  blobs: BlobStorage;
  jobs: JobQueue;
  usage: UsageLedger;
  counters: DailyCounters;
  shares: ShareRepository;
  answers: AnswerStore;
  inbox: InboxRepository;
  comments: CommentRepository;
  settings: SettingsStore;
  clock: Clock;
}

export const ACCOUNT = {
  /** 한 번에 지우는 원본 수 (KV 삭제 = 하위 요청 1개) */
  blobsPerRun: 30,
} as const;

/** 이어 갈 위치(마지막으로 지운 원본 키)마다 새 작업: 작업 내용은 바꾸지 않는다 */
const purgeJob = (userId: UserId, after: string, now: number): Job => ({
  id: asJobId(`purge:${userId}:${now}`), userId, itemId: null, kind: 'purge', status: 'queued', attempts: 0, runAfter: now, leaseUntil: null, leasedBy: null,
  payload: { after }, error: null, version: 0, createdAt: now,
});

export async function deleteAccount(d: AccountDeps, user: User, a: { password: string; email: string }): Promise<Result<{ finished: boolean }>> {
  // 서비스를 연 소유자는 혼자 남은 관리자라 탈퇴할 수 없다 (데이터를 지우려면 배포를 지운다)
  if (user.role === 'owner') return err('OWNER_CANNOT_LEAVE');
  if (a.email.trim().toLowerCase() !== user.email.toLowerCase()) return err('VALIDATION', { field: 'email' });
  if (!(await d.passwords.verify(a.password, user.passwordHash)).ok) return err('WRONG_PASSWORD');

  await d.sessions.deleteForUser(user.id);
  await d.shares.deleteByOwner(user.id);
  await d.shares.removeMember(user.id);
  await d.users.delete(user.id);
  await d.invites.forgetUser(user.id);
  // 밀린 임베딩·분류가 지운 사람 것을 다시 만들지 않게 작업부터 비운다
  await d.jobs.removeUser(user.id);
  const now = d.clock.now();
  const r = await purgeUserData(d, user.id, { after: '', budget: ACCOUNT.blobsPerRun });
  if (!r.finished) await d.jobs.enqueue(purgeJob(user.id, r.after, now));
  return ok({ finished: r.finished });
}

/** 원본을 budget개까지 지우고, 다 지웠으면 나머지를 모두 지운다 */
export async function purgeUserData(d: Omit<AccountDeps, 'sessions' | 'passwords' | 'users' | 'invites'>, userId: UserId, opts: { after: string; budget: number; jobId?: Job['id'] }): Promise<{ finished: boolean; after: string }> {
  const keys = await d.items.blobKeys(userId, opts.after, opts.budget + 1);
  const now = keys.slice(0, opts.budget);
  for (const k of now) await d.blobs.delete(k);
  if (now.length) await d.counters.add(utcDay(d.clock.now()), '*', { kvWrites: now.length });
  if (keys.length > opts.budget) return { finished: false, after: now[now.length - 1]! };

  await d.vectors.removeUser(userId);
  await d.keywordIndex.removeUser(userId);
  await d.chunks.removeUser(userId);
  await d.links.removeUser(userId);
  await d.comments.removeUser(userId);
  await d.inbox.removeUser(userId);
  await d.answers.deleteByUser(userId);
  await d.categories.removeUser(userId);
  await d.items.removeUser(userId);
  await d.usage.removeUser(userId);
  await d.counters.removeUser(userId);
  await d.settings.delete(`ai_mode:${userId}`);
  await d.settings.delete(`practice_notes:${userId}`);
  await d.jobs.removeUser(userId, opts.jobId);
  return { finished: true, after: '' };
}

/** Cron이 이어 가는 탈퇴 정리 작업 */
export async function runPurgeJob(d: Omit<AccountDeps, 'sessions' | 'passwords' | 'users' | 'invites'>, job: Job): Promise<'done' | 'deferred'> {
  const r = await purgeUserData(d, job.userId, { after: String(job.payload.after ?? ''), budget: ACCOUNT.blobsPerRun, jobId: job.id });
  if (!r.finished) await d.jobs.enqueue(purgeJob(job.userId, r.after, Math.max(d.clock.now(), job.createdAt + 1)));
  await d.jobs.complete(job.id, job.version);
  // 마지막 작업 기록까지 지운다: 지운 사람의 흔적이 작업 표에도 남지 않게
  if (r.finished) await d.jobs.removeUser(job.userId);
  return r.finished ? 'done' : 'deferred';
}

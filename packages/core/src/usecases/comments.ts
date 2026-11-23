import type { ItemId, User } from '../domain/types';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import type { Clock, IdGenerator } from '../ports/system';
import type { Comment, CommentRepository, ItemRepository, RateLimiter } from '../ports/storage';
import { getShareItem, resolveShare } from './share';
import type { ShareDeps } from './share';

/**
 * 댓글 (FR-28, Day 45). 내용은 글자 그대로 저장하고 화면도 텍스트로만 그린다 (HTML로 해석하지 않음).
 * - 주인: 자기 항목에 쓰고 아무 댓글이나 지운다
 * - 공유로 연 사람: 그 범위 안 항목에만, 로그인했으면 그 이름, 아니면 적은 표시 이름(게스트)
 */
export const COMMENT = { bodyMax: 1000, nameMax: 40, guestPerShareDaily: 60 };

export type CommentDeps = Pick<ShareDeps, 'shares' | 'users' | 'items' | 'categories' | 'clock'> & { comments: CommentRepository; ids: IdGenerator; rateLimiter: RateLimiter; items: ItemRepository; clock: Clock };

/** 보이지 않는 제어 문자는 빼고, 줄바꿈은 3줄 넘게 잇지 않는다 */
export function cleanBody(s: string): string {
  return s.replace(/[\p{Cc}\p{Cf}]/gu, (ch) => (ch === '\n' ? '\n' : ch === '\t' ? ' ' : '')).replace(/\n{4,}/gu, '\n\n\n').trim().slice(0, COMMENT.bodyMax);
}

export async function listComments(d: CommentDeps, user: User, itemId: ItemId): Promise<Result<Comment[]>> {
  const it = await d.items.get(user.id, itemId);
  if (!it) return err('not_found');
  return ok(await d.comments.list(user.id, itemId));
}

export async function addComment(d: CommentDeps, user: User, itemId: ItemId, body: string): Promise<Result<Comment>> {
  const it = await d.items.get(user.id, itemId);
  if (!it || it.trashedAt !== null) return err('not_found');
  const text = cleanBody(body);
  if (!text) return err('VALIDATION', { field: 'body' });
  const c: Comment = { id: d.ids.next(), userId: user.id, itemId, authorKind: user.role === 'owner' ? 'owner' : 'member', authorName: user.displayName, authorUserId: user.id, shareId: null, body: text, createdAt: d.clock.now() };
  await d.comments.add(c);
  return ok(c);
}

/** 주인은 자기 항목의 아무 댓글이나 지운다 */
export async function deleteComment(d: CommentDeps, user: User, id: string): Promise<Result<true>> {
  return (await d.comments.remove(user.id, id)) ? ok(true) : err('not_found');
}

export async function listShareComments(d: CommentDeps, token: string, viewer: User | null, itemId: ItemId): Promise<Result<Comment[]>> {
  const r = await resolveShare(d, token, viewer);
  if (!r.ok) return r;
  const it = await getShareItem(d, r.value, itemId);
  if (!it) return err('not_found');
  return ok(await d.comments.list(r.value.owner.id, itemId));
}

export async function addShareComment(d: CommentDeps, token: string, viewer: User | null, itemId: ItemId, a: { body: string; name?: string }): Promise<Result<Comment>> {
  const r = await resolveShare(d, token, viewer);
  if (!r.ok) return r;
  const o = r.value;
  const it = await getShareItem(d, o, itemId);
  if (!it) return err('not_found');
  const text = cleanBody(a.body);
  if (!text) return err('VALIDATION', { field: 'body' });
  const name = viewer ? viewer.displayName : cleanBody(a.name ?? '').replace(/\n/gu, ' ').slice(0, COMMENT.nameMax);
  if (!name) return err('VALIDATION', { field: 'name' });
  const now = d.clock.now();
  const lim = await d.rateLimiter.hit(`comment:${o.share.id}`, { windowMs: 86_400_000, max: COMMENT.guestPerShareDaily, now });
  if (!lim.allowed) return err('RATE_LIMITED', { retryAfterSec: Math.ceil(lim.retryAfterMs / 1000) });
  const kind: Comment['authorKind'] = viewer?.id === o.owner.id ? 'owner' : viewer ? 'member' : 'guest';
  const c: Comment = { id: d.ids.next(), userId: o.owner.id, itemId, authorKind: kind, authorName: name, authorUserId: viewer?.id ?? null, shareId: o.share.id, body: text, createdAt: now };
  await d.comments.add(c);
  return ok(c);
}

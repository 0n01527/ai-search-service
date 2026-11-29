import type { Category, CategoryId, Item, ItemId, Share, ShareAccess, ShareId, ShareScope, User, UserId } from '../domain/types';
import { asShareId } from '../domain/types';
import { MS } from '../domain/util';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import type { Clock, IdGenerator, TokenGenerator } from '../ports/system';
import type { CategoryRepository, ItemRepository, ShareRepository, UserRepository } from '../ports/storage';

/** 공유 링크 (FR-26, Day 33) */
export const SHARE = {
  /** 한 사람이 동시에 열어 둘 수 있는 링크 */
  maxActive: 50,
  /** 한 링크에 지정할 수 있는 회원 */
  maxMembers: 20,
  /** 128비트 = 16바이트 (base64url 22글자) */
  tokenBytes: 16,
  expiries: { '7d': 7 * MS.day, '30d': 30 * MS.day, never: null } as const,
};
export type ShareExpiry = keyof typeof SHARE.expiries;

export interface ShareDeps {
  shares: ShareRepository;
  users: UserRepository;
  items: ItemRepository;
  categories: CategoryRepository;
  tokens: TokenGenerator;
  ids: IdGenerator;
  clock: Clock;
}

export type ShareState = 'active' | 'expired' | 'revoked';
export interface ShareView {
  share: Share;
  targetName: string | null;
  recipients: { id: UserId; email: string; displayName: string }[];
  state: ShareState;
}

export function shareState(s: Share, now: number): ShareState {
  if (s.revokedAt !== null) return 'revoked';
  if (s.expiresAt !== null && s.expiresAt <= now) return 'expired';
  return 'active';
}

const normEmail = (e: string) => e.trim().toLowerCase();

async function targetOf(d: Pick<ShareDeps, 'items' | 'categories'>, ownerId: UserId, scope: ShareScope, targetId: string): Promise<{ name: string; category?: Category; item?: Item } | null> {
  if (scope === 'item') {
    const it = await d.items.get(ownerId, targetId as ItemId);
    return it && it.trashedAt === null ? { name: it.title, item: it } : null;
  }
  const c = (await d.categories.list(ownerId)).find((x) => x.id === targetId);
  return c ? { name: c.name, category: c } : null;
}

/**
 * 공유 링크 만들기. 범위는 카테고리(자식 포함) 또는 항목, 받는 사람은 지정한 회원 또는 링크가 있는 누구나(읽기만).
 */
export async function createShare(d: ShareDeps, user: User, input: { scope: ShareScope; targetId: string; access: ShareAccess; emails?: string[]; expires: ShareExpiry; canUpload?: boolean }): Promise<Result<ShareView>> {
  const now = d.clock.now();
  if (input.canUpload && input.scope !== 'category') return err('VALIDATION', { field: 'canUpload' });
  const target = await targetOf(d, user.id, input.scope, input.targetId);
  if (!target) return err('not_found');
  const mine = await d.shares.listByOwner(user.id);
  if (mine.filter((s) => shareState(s, now) === 'active').length >= SHARE.maxActive) return err('SHARE_LIMIT', { limit: SHARE.maxActive });

  const recipients: ShareView['recipients'] = [];
  if (input.access === 'members') {
    const emails = [...new Set((input.emails ?? []).map(normEmail).filter(Boolean))];
    if (!emails.length) return err('VALIDATION', { field: 'emails' });
    if (emails.length > SHARE.maxMembers) return err('VALIDATION', { field: 'emails', max: SHARE.maxMembers });
    for (const e of emails) {
      const u = await d.users.findByEmail(e);
      // 없는 회원·정지된 회원·나 자신은 받을 수 없다 (어느 쪽인지 알려 주지 않는다: 가입 여부를 캐지 못하게)
      if (!u || u.status !== 'active' || u.id === user.id) return err('SHARE_MEMBER_NOT_FOUND', { email: e });
      recipients.push({ id: u.id, email: u.email, displayName: u.displayName });
    }
  }
  const ttl = SHARE.expiries[input.expires];
  const share: Share = {
    id: asShareId(d.ids.next()), token: d.tokens.token(SHARE.tokenBytes), ownerId: user.id, scope: input.scope, targetId: input.targetId,
    access: input.access, memberIds: recipients.map((r) => r.id), canUpload: !!input.canUpload,
    expiresAt: ttl === null ? null : now + ttl, createdAt: now, revokedAt: null,
  };
  await d.shares.create(share);
  return ok({ share, targetName: target.name, recipients, state: 'active' });
}

/** 내 공유 링크 목록 (설정의 표): 대상 이름과 받는 사람을 붙여서 */
export async function listShares(d: Pick<ShareDeps, 'shares' | 'users' | 'items' | 'categories' | 'clock'>, user: User): Promise<ShareView[]> {
  const now = d.clock.now();
  const [shares, cats] = await Promise.all([d.shares.listByOwner(user.id), d.categories.list(user.id)]);
  const itemIds = shares.filter((s) => s.scope === 'item').map((s) => s.targetId as ItemId);
  const items = new Map((await d.items.getMany(user.id, itemIds)).map((i) => [i.id as string, i]));
  const people = new Map<string, User | null>();
  for (const id of new Set(shares.flatMap((s) => s.memberIds))) people.set(id, await d.users.findById(id));
  return shares.map((s) => {
    const name = s.scope === 'item' ? (items.get(s.targetId)?.trashedAt === null ? items.get(s.targetId)!.title : null) : (cats.find((c) => c.id === s.targetId)?.name ?? null);
    const recipients = s.memberIds.flatMap((id) => { const u = people.get(id); return u ? [{ id: u.id, email: u.email, displayName: u.displayName }] : []; });
    return { share: s, targetName: name, recipients, state: shareState(s, now) };
  });
}

export async function revokeShare(d: Pick<ShareDeps, 'shares' | 'clock'>, user: User, id: ShareId): Promise<Result<true>> {
  const s = await d.shares.get(user.id, id);
  if (!s) return err('not_found');
  await d.shares.revoke(user.id, id, d.clock.now());
  return ok(true);
}

export interface OpenedShare {
  share: Share;
  owner: User;
  /** 범위 안 카테고리 id (카테고리 공유면 자기 + 자식) */
  categoryIds: CategoryId[];
  /** 항목 공유면 그 항목 */
  item: Item | null;
  title: string;
}

/**
 * 토큰으로 공유 범위를 연다 (OpenShare의 첫 단계, Day 34에서 열람·검색이 이 위에 선다).
 * 만료·회수는 410, 회원 전용인데 로그인이 없으면 401, 지정되지 않은 회원이면 404 (있다는 것도 알리지 않는다).
 */
export async function resolveShare(d: Pick<ShareDeps, 'shares' | 'users' | 'items' | 'categories' | 'clock'>, token: string, viewer: User | null): Promise<Result<OpenedShare>> {
  if (!/^[A-Za-z0-9_-]{22,64}$/u.test(token)) return err('not_found');
  const s = await d.shares.byToken(token);
  if (!s) return err('not_found');
  const state = shareState(s, d.clock.now());
  if (state === 'revoked') return err('SHARE_REVOKED');
  if (state === 'expired') return err('SHARE_EXPIRED');
  const owner = await d.users.findById(s.ownerId);
  if (!owner || owner.status !== 'active') return err('not_found');
  const isOwner = viewer?.id === owner.id;
  if (s.access === 'members' && !isOwner) {
    if (!viewer) return err('SHARE_LOGIN_REQUIRED');
    if (!s.memberIds.includes(viewer.id)) return err('not_found');
  }
  const target = await targetOf(d, owner.id, s.scope, s.targetId);
  if (!target) return err('not_found');
  const categoryIds = target.category ? [target.category.id, ...(await d.categories.list(owner.id)).filter((c) => c.parentId === target.category!.id).map((c) => c.id)] : [];
  return ok({ share: s, owner, categoryIds, item: target.item ?? null, title: target.name });
}

// ── 공유 범위 안에서 읽기 (OpenShare, Day 34) ──

/** 이 항목이 공유 범위 안인가 (휴지통은 언제나 밖) */
export function inShare(o: OpenedShare, it: Item | null | undefined): it is Item {
  if (!it || it.trashedAt !== null || it.userId !== o.owner.id) return false;
  return o.share.scope === 'item' ? it.id === o.share.targetId : !!it.categoryId && o.categoryIds.includes(it.categoryId);
}

/** 범위 안 항목 목록 (최근 것부터, 커서) */
export async function listShareItems(d: Pick<ShareDeps, 'items'>, o: OpenedShare, q: { cursor?: string | null; limit?: number }): Promise<{ items: Item[]; nextCursor: string | null }> {
  if (o.share.scope === 'item') return { items: o.item ? [o.item] : [], nextCursor: null };
  return d.items.list(o.owner.id, { categoryIds: o.categoryIds, cursor: q.cursor ?? null, limit: Math.min(q.limit ?? 30, 60) });
}

/** 범위 안 항목 하나. 범위 밖이면 없는 것과 같다 (404) */
export async function getShareItem(d: Pick<ShareDeps, 'items'>, o: OpenedShare, id: ItemId): Promise<Item | null> {
  const it = await d.items.get(o.owner.id, id);
  return inShare(o, it) ? it : null;
}

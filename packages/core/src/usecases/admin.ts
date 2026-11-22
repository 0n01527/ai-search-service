import type { UserId } from '../domain/types';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import type { Clock, TokenGenerator } from '../ports/system';
import type { Invite, InviteRepository, SessionRepository, SettingsStore, UserRepository } from '../ports/storage';
import { LIMITS } from '../policy/limits';
import { SETTING, toPublicUser } from './auth';
import type { PublicUser } from './auth';

export interface AdminDeps {
  users: UserRepository;
  sessions: SessionRepository;
  invites: InviteRepository;
  settings: SettingsStore;
  tokens: TokenGenerator;
  clock: Clock;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 0·O·1·I 제외

/** 초대 코드: XXXX-XXXX, 7일, 1회용 (FR-34) */
export async function createInvite(d: AdminDeps, by: UserId): Promise<Invite> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const raw = d.tokens.token(16);
    // 토큰 전체를 섞어 자리마다 한 글자를 뽑는다 (토큰 앞부분이 같아도 다른 코드)
    let s = '';
    for (let i = 0; i < 8; i++) {
      let h = (0x811c9dc5 ^ (i * 0x9e3779b1)) >>> 0;
      for (let j = 0; j < raw.length; j++) h = Math.imul(h ^ raw.charCodeAt(j), 0x01000193) >>> 0;
      s += ALPHABET[h % ALPHABET.length];
    }
    const code = `${s.slice(0, 4)}-${s.slice(4)}`;
    if (await d.invites.find(code)) continue;
    const now = d.clock.now();
    const inv: Invite = { code, createdBy: by, createdAt: now, expiresAt: now + LIMITS.inviteTtlMs, usedBy: null, usedAt: null };
    await d.invites.create(inv);
    return inv;
  }
  throw new Error('invite_code_collision');
}

export interface InviteView extends Invite {
  state: 'open' | 'used' | 'expired';
  usedByEmail: string | null;
}
export async function listInvites(d: AdminDeps): Promise<InviteView[]> {
  const now = d.clock.now();
  const users = new Map((await d.users.list()).map((u) => [u.id, u.email]));
  return (await d.invites.list()).map((i) => ({ ...i, state: i.usedBy ? 'used' : i.expiresAt <= now ? 'expired' : 'open', usedByEmail: i.usedBy ? users.get(i.usedBy) ?? null : null }));
}

export interface MemberView extends PublicUser {
  status: 'active' | 'suspended';
}
export async function listMembers(d: AdminDeps): Promise<MemberView[]> {
  return (await d.users.list()).map((u) => ({ ...toPublicUser(u), status: u.status }));
}

/** 회원 정지·해제. 정지하면 모든 세션을 끊는다. 소유자는 정지할 수 없다 */
export async function setMemberStatus(d: AdminDeps, id: UserId, status: 'active' | 'suspended'): Promise<Result<MemberView>> {
  const u = await d.users.findById(id);
  if (!u) return err('not_found');
  if (u.role === 'owner') return err('FORBIDDEN');
  await d.users.update(id, { status });
  if (status === 'suspended') await d.sessions.deleteForUser(id);
  return ok({ ...toPublicUser(u), status });
}

export interface AdminSettings {
  signupOpen: boolean;
  aiEnabled: boolean;
}
export async function getAdminSettings(d: Pick<AdminDeps, 'settings'>): Promise<AdminSettings> {
  return {
    signupOpen: (await d.settings.get(SETTING.signupOpen)) !== 'false',
    aiEnabled: (await d.settings.get(SETTING.aiEnabled)) !== 'false',
  };
}
export async function setAdminSettings(d: Pick<AdminDeps, 'settings'>, p: Partial<AdminSettings>): Promise<AdminSettings> {
  if (p.signupOpen !== undefined) await d.settings.set(SETTING.signupOpen, String(p.signupOpen));
  if (p.aiEnabled !== undefined) await d.settings.set(SETTING.aiEnabled, String(p.aiEnabled));
  return getAdminSettings(d);
}

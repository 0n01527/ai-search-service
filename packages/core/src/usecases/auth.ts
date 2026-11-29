import type { Locale, Role, User, UserId } from '../domain/types';
import { asUserId } from '../domain/types';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import type { Clock, Hasher, IdGenerator, PasswordHasher, TokenGenerator } from '../ports/system';
import type { InviteRepository, RateLimiter, SessionRepository, SettingsStore, UserRepository } from '../ports/storage';
import { LIMITS } from '../policy/limits';

export interface AuthDeps {
  users: UserRepository;
  sessions: SessionRepository;
  invites: InviteRepository;
  settings: SettingsStore;
  rateLimiter: RateLimiter;
  passwords: PasswordHasher;
  hasher: Hasher;
  tokens: TokenGenerator;
  ids: IdGenerator;
  clock: Clock;
}

export const SETTING = { signupOpen: 'signup_open', aiEnabled: 'ai_enabled' } as const;
export const SUPPORTED_LOCALES: readonly Locale[] = ['ko', 'en'];

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/u;
const LOGIN_WINDOW_MS = 15 * 60_000;
const LOGIN_MAX_PER_EMAIL = 5;
const LOGIN_MAX_PER_IP = 20;

export interface PublicUser {
  id: UserId;
  email: string;
  displayName: string;
  role: Role;
  locale: Locale;
  createdAt: number;
}
export const toPublicUser = (u: User): PublicUser => ({ id: u.id, email: u.email, displayName: u.displayName, role: u.role, locale: u.locale, createdAt: u.createdAt });

function checkPassword(pw: string): Result<true> {
  if (pw.length < 8) return err('WEAK_PASSWORD', { min: 8 });
  if (pw.length > 200) return err('WEAK_PASSWORD', { max: 200 });
  return ok(true);
}

async function startSession(d: AuthDeps, userId: UserId): Promise<string> {
  const token = d.tokens.token(32);
  const now = d.clock.now();
  await d.sessions.create({ idHash: await d.hasher.sha256Hex(token), userId, createdAt: now, expiresAt: now + LIMITS.sessionTtlMs });
  return token;
}

/** 첫 소유자 계정: 사용자가 하나도 없을 때만 (Day 11 명령에서 부른다) */
export async function createOwner(d: AuthDeps, a: { email: string; password: string; displayName: string; locale: Locale }): Promise<Result<PublicUser>> {
  if ((await d.users.count()) > 0) return err('OWNER_EXISTS');
  const email = a.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return err('INVALID_EMAIL');
  const pw = checkPassword(a.password);
  if (!pw.ok) return pw;
  const user: User = { id: asUserId(d.ids.next()), email, displayName: a.displayName.trim().slice(0, 40) || email.split('@')[0]!, role: 'owner', locale: a.locale, status: 'active', passwordHash: await d.passwords.hash(a.password), createdAt: d.clock.now() };
  await d.users.create(user);
  return ok(toPublicUser(user));
}

export async function registerWithInvite(d: AuthDeps, a: { code: string; email: string; password: string; displayName: string; locale: Locale }): Promise<Result<{ user: PublicUser; token: string }>> {
  if ((await d.settings.get(SETTING.signupOpen)) === 'false') return err('SIGNUP_CLOSED');
  const email = a.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return err('INVALID_EMAIL');
  const pw = checkPassword(a.password);
  if (!pw.ok) return pw;
  if (!SUPPORTED_LOCALES.includes(a.locale)) return err('UNSUPPORTED_LOCALE');
  const code = a.code.trim().toUpperCase();
  const inv = await d.invites.find(code);
  const now = d.clock.now();
  if (!inv) return err('INVITE_INVALID');
  if (inv.usedBy) return err('INVITE_USED');
  if (inv.expiresAt <= now) return err('INVITE_EXPIRED');
  if (await d.users.findByEmail(email)) return err('EMAIL_TAKEN');
  const user: User = { id: asUserId(d.ids.next()), email, displayName: a.displayName.trim().slice(0, 40) || email.split('@')[0]!, role: 'member', locale: a.locale, status: 'active', passwordHash: await d.passwords.hash(a.password), createdAt: now };
  // 초대 코드를 먼저 잡아서 같은 코드로 두 명이 가입하지 못하게 한다
  if (!(await d.invites.markUsed(code, user.id, now))) return err('INVITE_USED');
  try {
    await d.users.create(user);
  } catch {
    return err('EMAIL_TAKEN');
  }
  return ok({ user: toPublicUser(user), token: await startSession(d, user.id) });
}

export async function login(d: AuthDeps, a: { email: string; password: string; ip: string }): Promise<Result<{ user: PublicUser; token: string }>> {
  const email = a.email.trim().toLowerCase();
  const now = d.clock.now();
  const byEmail = await d.rateLimiter.hit(`login:e:${email}`, { windowMs: LOGIN_WINDOW_MS, max: LOGIN_MAX_PER_EMAIL, now });
  const byIp = await d.rateLimiter.hit(`login:ip:${a.ip}`, { windowMs: LOGIN_WINDOW_MS, max: LOGIN_MAX_PER_IP, now });
  if (!byEmail.allowed || !byIp.allowed) return err('RATE_LIMITED', { retryAfterSec: Math.ceil(Math.max(byEmail.retryAfterMs, byIp.retryAfterMs) / 1000) });
  const user = await d.users.findByEmail(email);
  // 없는 계정이어도 같은 시간이 걸리게 해시를 한 번 돌린다
  const v = await d.passwords.verify(a.password, user?.passwordHash ?? 'pbkdf2-sha256$1$AAAA$AAAA');
  if (!user || !v.ok) return err('INVALID_CREDENTIALS');
  if (user.status === 'suspended') return err('ACCOUNT_SUSPENDED');
  await d.rateLimiter.reset(`login:e:${email}`);
  if (v.needsRehash) await d.users.update(user.id, { passwordHash: await d.passwords.hash(a.password) });
  return ok({ user: toPublicUser(user), token: await startSession(d, user.id) });
}

export async function logout(d: Pick<AuthDeps, 'sessions' | 'hasher'>, token: string): Promise<void> {
  await d.sessions.delete(await d.hasher.sha256Hex(token));
}

/** 세션 확인. 남은 기간이 절반 아래면 30일로 늘린다 (슬라이딩) */
export async function authenticate(d: Pick<AuthDeps, 'sessions' | 'users' | 'hasher' | 'clock'>, token: string | null | undefined): Promise<{ user: User; renewed: boolean } | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  const idHash = await d.hasher.sha256Hex(token);
  const s = await d.sessions.find(idHash);
  const now = d.clock.now();
  if (!s) return null;
  if (s.expiresAt <= now) { await d.sessions.delete(idHash); return null; }
  const user = await d.users.findById(s.userId);
  if (!user || user.status !== 'active') return null;
  let renewed = false;
  if (s.expiresAt - now < LIMITS.sessionTtlMs / 2) {
    await d.sessions.delete(idHash);
    await d.sessions.create({ ...s, expiresAt: now + LIMITS.sessionTtlMs });
    renewed = true;
  }
  return { user, renewed };
}

export async function updateMe(d: Pick<AuthDeps, 'users'>, user: User, patch: { displayName?: string; locale?: Locale }): Promise<Result<PublicUser>> {
  const p: Partial<User> = {};
  if (patch.locale !== undefined) {
    if (!SUPPORTED_LOCALES.includes(patch.locale)) return err('UNSUPPORTED_LOCALE');
    p.locale = patch.locale;
  }
  if (patch.displayName !== undefined) {
    const n = patch.displayName.trim().slice(0, 40);
    if (!n) return err('INVALID_NAME');
    p.displayName = n;
  }
  await d.users.update(user.id, p);
  return ok(toPublicUser({ ...user, ...p }));
}

export async function changePassword(d: Pick<AuthDeps, 'users' | 'passwords' | 'sessions' | 'hasher'>, user: User, a: { current: string; next: string; token: string }): Promise<Result<true>> {
  // 로그인 실패(401)와 달리 세션은 그대로라 403: 화면이 로그아웃으로 오해하지 않게
  const v = await d.passwords.verify(a.current, user.passwordHash);
  if (!v.ok) return err('WRONG_PASSWORD');
  const pw = checkPassword(a.next);
  if (!pw.ok) return pw;
  await d.users.update(user.id, { passwordHash: await d.passwords.hash(a.next) });
  await d.sessions.deleteForUser(user.id, await d.hasher.sha256Hex(a.token));
  return ok(true);
}

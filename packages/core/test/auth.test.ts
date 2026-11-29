import { authenticate, changePassword, createOwner, LIMITS, login, logout, registerWithInvite, updateMe, asUserId } from '@dmi/core';
import type { AuthDeps } from '@dmi/core';
import { fakeHasher, fixedClock, plainPasswordHasher, sequentialIds, sequentialTokens } from '@dmi/core/testing';
import { memoryInvites, memoryRateLimiter, memorySessions, memorySettings, memoryUsers } from '@dmi/adapters-local';

function deps() {
  const clock = fixedClock(Date.UTC(2026, 10, 21));
  const d: AuthDeps = { users: memoryUsers(), sessions: memorySessions(), invites: memoryInvites(), settings: memorySettings(), rateLimiter: memoryRateLimiter(), passwords: plainPasswordHasher(), hasher: fakeHasher(), tokens: sequentialTokens(), ids: sequentialIds('u'), clock };
  return { d, clock };
}
async function withInvite(code = 'ABCD-1234', expiresIn = LIMITS.inviteTtlMs) {
  const x = deps();
  const owner = await createOwner(x.d, { email: 'owner@ex.com', password: 'password1', displayName: '도윤', locale: 'ko' });
  if (!owner.ok) throw new Error('owner');
  await x.d.invites.create({ code, createdBy: owner.value.id, createdAt: x.clock.now(), expiresAt: x.clock.now() + expiresIn, usedBy: null, usedAt: null });
  return x;
}
const signup = { code: 'abcd-1234', email: 'Friend@Ex.com', password: 'password2', displayName: '친구', locale: 'en' as const };

describe('초대 가입', () => {
  it('맞는 초대 코드로 회원이 되고 세션을 받는다 (코드는 대소문자 무시)', async () => {
    const { d } = await withInvite();
    const r = await registerWithInvite(d, signup);
    expect(r.ok && r.value.user).toMatchObject({ email: 'friend@ex.com', role: 'member', locale: 'en' });
    expect(r.ok && (await authenticate(d, r.value.token))?.user.email).toBe('friend@ex.com');
  });
  it.each([
    ['틀린 코드', { code: 'NOPE' }, 'INVITE_INVALID'],
    ['짧은 비밀번호', { password: 'short' }, 'WEAK_PASSWORD'],
    ['이상한 이메일', { email: 'nope' }, 'INVALID_EMAIL'],
    ['이미 있는 이메일', { email: 'OWNER@ex.com' }, 'EMAIL_TAKEN'],
  ])('%s → %s', async (_n, over, code) => {
    const { d } = await withInvite();
    const r = await registerWithInvite(d, { ...signup, ...over });
    expect(!r.ok && r.error.code).toBe(code);
  });
  it('쓴 코드와 만료된 코드는 거절', async () => {
    const { d } = await withInvite();
    await registerWithInvite(d, signup);
    const again = await registerWithInvite(d, { ...signup, email: 'b@ex.com' });
    expect(!again.ok && again.error.code).toBe('INVITE_USED');
    const x = await withInvite('OLD', 1000);
    x.clock.advance(1000);
    const r = await registerWithInvite(x.d, { ...signup, code: 'old' });
    expect(!r.ok && r.error.code).toBe('INVITE_EXPIRED');
  });
  it('새 가입을 막으면 거절', async () => {
    const { d } = await withInvite();
    await d.settings.set('signup_open', 'false');
    const r = await registerWithInvite(d, signup);
    expect(!r.ok && r.error.code).toBe('SIGNUP_CLOSED');
  });
  it('소유자는 한 번만 만든다', async () => {
    const { d } = await withInvite();
    const r = await createOwner(d, { email: 'x@ex.com', password: 'password1', displayName: 'x', locale: 'ko' });
    expect(!r.ok && r.error.code).toBe('OWNER_EXISTS');
  });
});

describe('로그인·세션', () => {
  it('맞으면 세션, 틀리면 INVALID_CREDENTIALS (없는 계정과 구분하지 않음)', async () => {
    const { d } = await withInvite();
    expect((await login(d, { email: 'OWNER@ex.com', password: 'password1', ip: '1.1.1.1' })).ok).toBe(true);
    const bad = await login(d, { email: 'owner@ex.com', password: 'wrong', ip: '1.1.1.1' });
    const none = await login(d, { email: 'ghost@ex.com', password: 'wrong', ip: '1.1.1.1' });
    expect(!bad.ok && bad.error.code).toBe('INVALID_CREDENTIALS');
    expect(!none.ok && none.error.code).toBe('INVALID_CREDENTIALS');
  });
  it('이메일당 15분에 5번 넘게 틀리면 RATE_LIMITED, 창이 지나면 풀린다', async () => {
    const { d, clock } = await withInvite();
    for (let i = 0; i < 5; i++) await login(d, { email: 'owner@ex.com', password: 'x', ip: `ip${i}` });
    const r = await login(d, { email: 'owner@ex.com', password: 'password1', ip: 'ip9' });
    expect(!r.ok && r.error).toEqual({ code: 'RATE_LIMITED', params: { retryAfterSec: 900 } });
    clock.advance(15 * 60_000);
    expect((await login(d, { email: 'owner@ex.com', password: 'password1', ip: 'ip9' })).ok).toBe(true);
  });
  it('정지된 회원은 로그인도 세션도 안 된다', async () => {
    const { d } = await withInvite();
    const s = await registerWithInvite(d, signup);
    if (!s.ok) throw new Error();
    await d.users.update(s.value.user.id, { status: 'suspended' });
    expect(await authenticate(d, s.value.token)).toBeNull();
    const r = await login(d, { email: signup.email, password: signup.password, ip: 'x' });
    expect(!r.ok && r.error.code).toBe('ACCOUNT_SUSPENDED');
  });
  it('세션은 30일 뒤 만료, 절반이 지나면 늘어난다, 로그아웃하면 끝', async () => {
    const { d, clock } = await withInvite();
    const r = await login(d, { email: 'owner@ex.com', password: 'password1', ip: 'x' });
    if (!r.ok) throw new Error();
    clock.advance(16 * 86_400_000);
    expect((await authenticate(d, r.value.token))?.renewed).toBe(true);
    clock.advance(29 * 86_400_000);
    expect(await authenticate(d, r.value.token)).not.toBeNull();
    clock.advance(31 * 86_400_000);
    expect(await authenticate(d, r.value.token)).toBeNull();
    const r2 = await login(d, { email: 'owner@ex.com', password: 'password1', ip: 'x' });
    if (!r2.ok) throw new Error();
    await logout(d, r2.value.token);
    expect(await authenticate(d, r2.value.token)).toBeNull();
    expect(await authenticate(d, 'short')).toBeNull();
  });
  it('내 정보 바꾸기와 비밀번호 바꾸면 다른 세션이 끊긴다', async () => {
    const { d } = await withInvite();
    const a = await login(d, { email: 'owner@ex.com', password: 'password1', ip: 'x' });
    const b = await login(d, { email: 'owner@ex.com', password: 'password1', ip: 'y' });
    if (!a.ok || !b.ok) throw new Error();
    const me = (await d.users.findById(a.value.user.id))!;
    const u = await updateMe(d, me, { locale: 'en', displayName: '  Doyun ' });
    expect(u.ok && u.value).toMatchObject({ locale: 'en', displayName: 'Doyun' });
    // @ts-expect-error 지원하지 않는 언어
    expect((await updateMe(d, me, { locale: 'xx' })).ok).toBe(false);
    expect((await changePassword(d, me, { current: 'password1', next: 'password9', token: a.value.token })).ok).toBe(true);
    expect(await authenticate(d, a.value.token)).not.toBeNull();
    expect(await authenticate(d, b.value.token)).toBeNull();
    expect(asUserId('x')).toBe('x');
  });
});

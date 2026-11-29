import { createInvite, createOwner, getAdminSettings, listInvites, listMembers, registerWithInvite, setAdminSettings, setMemberStatus, authenticate, login, asUserId } from '@dmi/core';
import type { AuthDeps } from '@dmi/core';
import { fakeHasher, fixedClock, plainPasswordHasher, sequentialIds, sequentialTokens } from '@dmi/core/testing';
import { memoryInvites, memoryRateLimiter, memorySessions, memorySettings, memoryUsers } from '@dmi/adapters-local';

async function setup() {
  const clock = fixedClock(Date.UTC(2026, 10, 21));
  const d: AuthDeps = { users: memoryUsers(), sessions: memorySessions(), invites: memoryInvites(), settings: memorySettings(), rateLimiter: memoryRateLimiter(), passwords: plainPasswordHasher(), hasher: fakeHasher(), tokens: sequentialTokens(), ids: sequentialIds('u'), clock };
  const o = await createOwner(d, { email: 'o@ex.com', password: 'password1', displayName: 'O', locale: 'ko' });
  if (!o.ok) throw new Error();
  return { d, clock, owner: o.value };
}

describe('관리자 기본 (FR-34·36)', () => {
  it('초대 코드는 XXXX-XXXX, 7일, 1회용이고 목록에서 상태가 보인다', async () => {
    const { d, clock, owner } = await setup();
    const a = await createInvite(d, owner.id);
    const b = await createInvite(d, owner.id);
    expect(a.code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/u);
    expect(a.code).not.toBe(b.code);
    expect(a.expiresAt - a.createdAt).toBe(7 * 86_400_000);
    await registerWithInvite(d, { code: a.code, email: 'm@ex.com', password: 'password2', displayName: 'M', locale: 'ko' });
    clock.advance(8 * 86_400_000);
    const list = await listInvites(d);
    expect(list.find((i) => i.code === a.code)).toMatchObject({ state: 'used', usedByEmail: 'm@ex.com' });
    expect(list.find((i) => i.code === b.code)?.state).toBe('expired');
  });
  it('정지하면 세션이 끊기고 로그인이 안 된다, 해제하면 다시 된다', async () => {
    const { d, owner } = await setup();
    const inv = await createInvite(d, owner.id);
    const r = await registerWithInvite(d, { code: inv.code, email: 'm@ex.com', password: 'password2', displayName: 'M', locale: 'ko' });
    if (!r.ok) throw new Error();
    expect((await setMemberStatus(d, r.value.user.id, 'suspended')).ok).toBe(true);
    expect(await authenticate(d, r.value.token)).toBeNull();
    expect((await login(d, { email: 'm@ex.com', password: 'password2', ip: 'x' })).ok).toBe(false);
    await setMemberStatus(d, r.value.user.id, 'active');
    expect((await login(d, { email: 'm@ex.com', password: 'password2', ip: 'x' })).ok).toBe(true);
    expect((await listMembers(d)).map((m) => m.status)).toEqual(['active', 'active']);
  });
  it('소유자는 정지할 수 없고, 없는 회원은 not_found', async () => {
    const { d, owner } = await setup();
    expect(await setMemberStatus(d, owner.id, 'suspended')).toEqual({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(await setMemberStatus(d, asUserId('nope'), 'suspended')).toEqual({ ok: false, error: { code: 'not_found' } });
  });
  it('가입 막기·AI 끄기 설정 (기본은 켜짐)', async () => {
    const { d } = await setup();
    expect(await getAdminSettings(d)).toEqual({ signupOpen: true, aiEnabled: true });
    expect(await setAdminSettings(d, { signupOpen: false })).toEqual({ signupOpen: false, aiEnabled: true });
  });
});

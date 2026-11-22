import type { PublicUserDto } from '@dmi/api-contract';
import type { ApiClient } from './client';
import { ApiError } from './client';

/** 화면 테스트와 서버 없는 시연용 가짜 API. 실제 API와 같은 오류 코드를 낸다 */
export function mockApiClient(opts: { signedIn?: boolean; delayMs?: number } = {}): ApiClient & { users: (PublicUserDto & { password: string })[] } {
  const users: (PublicUserDto & { password: string })[] = [
    { id: 'u_owner', email: 'doyun@hoseo.ac.kr', displayName: '오도윤', role: 'owner', locale: 'ko', createdAt: Date.UTC(2026, 10, 1), password: 'password1' },
  ];
  const invites = new Map([['HOSEO-7K2F', false]]);
  let current: string | null = opts.signedIn ? 'u_owner' : null;
  const wait = () => new Promise((r) => setTimeout(r, opts.delayMs ?? 0));
  const pub = ({ password: _p, ...u }: PublicUserDto & { password: string }): PublicUserDto => u;
  return {
    users,
    async me() { await wait(); const u = users.find((x) => x.id === current); return u ? pub(u) : null; },
    async login(email, password) {
      await wait();
      const u = users.find((x) => x.email === email.trim().toLowerCase());
      if (!u || u.password !== password) throw new ApiError('INVALID_CREDENTIALS', {}, 401);
      current = u.id;
      return pub(u);
    },
    async signup(b) {
      await wait();
      const code = b.code.trim().toUpperCase();
      if (!invites.has(code)) throw new ApiError('INVITE_INVALID', {}, 404);
      if (invites.get(code)) throw new ApiError('INVITE_USED', {}, 409);
      if (b.password.length < 8) throw new ApiError('WEAK_PASSWORD', { min: 8 }, 400);
      const email = b.email.trim().toLowerCase();
      if (users.some((u) => u.email === email)) throw new ApiError('EMAIL_TAKEN', {}, 409);
      invites.set(code, true);
      const u = { id: `u_${users.length + 1}`, email, displayName: b.displayName || email.split('@')[0]!, role: 'member' as const, locale: b.locale ?? 'ko', createdAt: Date.now(), password: b.password };
      users.push(u);
      current = u.id;
      return pub(u);
    },
    async logout() { await wait(); current = null; },
    async patchMe(b) {
      await wait();
      const u = users.find((x) => x.id === current);
      if (!u) throw new ApiError('UNAUTHENTICATED', {}, 401);
      Object.assign(u, Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)));
      return pub(u);
    },
  };
}

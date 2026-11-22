import type { ApiClient } from './client';
import { ApiError } from './client';

export function httpApiClient(base = ''): ApiClient {
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        ...init,
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-dmi-csrf': '1', ...(init.headers ?? {}) },
      });
    } catch {
      throw new ApiError('NETWORK');
    }
    if (res.status === 204) return undefined as T;
    const data = (await res.json().catch(() => null)) as { error?: { code: string; params?: Record<string, string | number | boolean> } } | null;
    if (!res.ok) throw new ApiError(data?.error?.code ?? 'INTERNAL', data?.error?.params ?? {}, res.status);
    return data as T;
  }
  return {
    async me() {
      try { return (await call<{ user: Awaited<ReturnType<ApiClient['login']>> }>('/api/me')).user; }
      catch (e) { if (e instanceof ApiError && e.code === 'UNAUTHENTICATED') return null; throw e; }
    },
    async login(email, password) { return (await call<{ user: Awaited<ReturnType<ApiClient['login']>> }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })).user; },
    async signup(b) { return (await call<{ user: Awaited<ReturnType<ApiClient['login']>> }>('/api/auth/signup', { method: 'POST', body: JSON.stringify(b) })).user; },
    async logout() { await call<void>('/api/auth/logout', { method: 'POST' }); },
    async patchMe(b) { return (await call<{ user: Awaited<ReturnType<ApiClient['login']>> }>('/api/me', { method: 'PATCH', body: JSON.stringify(b) })).user; },
  };
}

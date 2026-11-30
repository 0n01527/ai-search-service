import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { authenticate, LIMITS } from '@dmi/core';
import type { AppEnv } from './env';
import { fail } from './http';

export const SESSION_COOKIE = '__Host-sid';
/** HTTPS가 아닌 주소(같은 와이파이의 휴대폰 → http://192.168.x.x)용: __Host- 접두어는 Secure가 있어야만 받아 주므로 이름을 바꾼다 */
export const PLAIN_SESSION_COOKIE = 'dmi-sid';
export const CSRF_HEADER = 'x-dmi-csrf';

/** 브라우저가 Secure 쿠키를 받아 주는 주소인가: https, 또는 브라우저가 안전한 주소로 보는 localhost */
export function isSecureOrigin(url: string): boolean {
  const u = new URL(url);
  return u.protocol === 'https:' || u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
}

export function setSessionCookie(c: Context<AppEnv>, token: string) {
  const secure = isSecureOrigin(c.req.url);
  setCookie(c, secure ? SESSION_COOKIE : PLAIN_SESSION_COOKIE, token, { path: '/', httpOnly: true, secure, sameSite: 'Lax', maxAge: LIMITS.sessionTtlMs / 1000 });
}
export function clearSessionCookie(c: Context<AppEnv>) {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
  if (!isSecureOrigin(c.req.url)) deleteCookie(c, PLAIN_SESSION_COOKIE, { path: '/' });
}

/**
 * CSRF 방어: 상태를 바꾸는 요청은 사용자 정의 헤더가 있어야 하고 (다른 사이트 form은 못 붙인다),
 * Origin이 있으면 같은 호스트여야 한다. 러너는 Bearer 토큰이라 예외.
 */
export const csrf: MiddlewareHandler<AppEnv> = async (c, next) => {
  const m = c.req.method;
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return next();
  if (c.req.path.startsWith('/api/runner/') || c.req.path.startsWith('/api/s/')) return next();
  if (c.req.header(CSRF_HEADER) !== '1') return fail(c, { code: 'CSRF_REJECTED' });
  const origin = c.req.header('origin');
  if (origin) {
    let host = '';
    try { host = new URL(origin).host; } catch { /* 잘못된 Origin */ }
    if (host !== new URL(c.req.url).host) return fail(c, { code: 'CSRF_REJECTED' });
  }
  return next();
};

export const session: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE) ?? (isSecureOrigin(c.req.url) ? undefined : getCookie(c, PLAIN_SESSION_COOKIE));
  if (token) {
    const a = await authenticate(c.get('deps'), token);
    if (a) {
      c.set('user', a.user);
      c.set('token', token);
      if (a.renewed) setSessionCookie(c, token);
    }
  }
  return next();
};

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => (c.get('user') ? next() : fail(c, { code: 'UNAUTHENTICATED' }));
export const requireOwner: MiddlewareHandler<AppEnv> = async (c, next) => {
  const u = c.get('user');
  if (!u) return fail(c, { code: 'UNAUTHENTICATED' });
  return u.role === 'owner' ? next() : fail(c, { code: 'FORBIDDEN' });
};

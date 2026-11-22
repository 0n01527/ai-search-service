import type { Clock, Hasher, IdGenerator, PasswordHasher, TokenGenerator } from '@dmi/core';

export const systemClock = (): Clock => ({ now: () => Date.now() });

/** 시간 순으로 정렬되는 ID: 밀리초(36진수) + 무작위 */
export const randomIds = (): IdGenerator => ({
  next: () => `${Date.now().toString(36).padStart(9, '0')}${b64url(crypto.getRandomValues(new Uint8Array(9)))}`,
});

export const randomTokens = (): TokenGenerator => ({ token: (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(Math.max(16, bytes)))) });

export const webCryptoHasher = (): Hasher => ({
  async sha256Hex(d) {
    const data = typeof d === 'string' ? new TextEncoder().encode(d) : d;
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
  },
});

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/u, '');
}
export function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/**
 * PBKDF2-SHA256 (D-37). 형식: pbkdf2-sha256$<반복>$<salt>$<hash>.
 * 반복 수를 문자열에 남겨, 설정을 올리면 로그인 때 다시 해시한다.
 */
export function pbkdf2Hasher(iterations = 50_000): PasswordHasher {
  const derive = async (pw: string, salt: Uint8Array, iter: number) => {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
  };
  return {
    async hash(pw) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      return `pbkdf2-sha256$${iterations}$${b64url(salt)}$${b64url(await derive(pw, salt, iterations))}`;
    },
    async verify(pw, stored) {
      const [alg, it, salt, hash] = stored.split('$');
      const iter = Number(it);
      if (alg !== 'pbkdf2-sha256' || !salt || !hash || !Number.isInteger(iter) || iter < 1 || iter > 1_000_000) return { ok: false, needsRehash: false };
      const got = await derive(pw, fromB64url(salt), iter);
      const want = fromB64url(hash);
      let diff = got.length ^ want.length;
      for (let i = 0; i < Math.min(got.length, want.length); i++) diff |= (got[i] ?? 0) ^ (want[i] ?? 0);
      const ok = diff === 0;
      return { ok, needsRehash: ok && iter < iterations };
    },
  };
}

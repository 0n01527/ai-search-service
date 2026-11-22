/** 조립 루트: 구체 어댑터를 아는 유일한 곳 (P3). 설정(env)으로 어댑터를 고른다 */
import { d1Invites, d1RateLimiter, d1Sessions, d1Settings, d1Users, pbkdf2Hasher, randomIds, randomTokens, systemClock, webCryptoHasher } from '@dmi/adapters-cloudflare';
import type { Deps } from './deps';

export interface WorkerEnv {
  DB: D1Database;
  BLOBS: KVNamespace;
  PBKDF2_ITERATIONS?: string;
  [k: string]: unknown;
}

export function buildDeps(raw: Record<string, unknown>): Deps {
  const env = raw as WorkerEnv;
  return {
    users: d1Users(env.DB),
    sessions: d1Sessions(env.DB),
    invites: d1Invites(env.DB),
    settings: d1Settings(env.DB),
    rateLimiter: d1RateLimiter(env.DB),
    passwords: pbkdf2Hasher(Number(env.PBKDF2_ITERATIONS ?? 50_000)),
    hasher: webCryptoHasher(),
    tokens: randomTokens(),
    ids: randomIds(),
    clock: systemClock(),
  };
}

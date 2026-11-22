import type { Deps } from '../src/deps';
import { fakeHasher, fixedClock, plainPasswordHasher, sequentialIds, sequentialTokens } from '@dmi/core/testing';
import { memoryInvites, memoryRateLimiter, memorySessions, memorySettings, memoryUsers } from '@dmi/adapters-local';

/** 노드에서 도는 빠른 API 테스트용 메모리 조립 */
export function memoryDeps() {
  const clock = fixedClock(Date.UTC(2026, 10, 21));
  const deps: Deps = { users: memoryUsers(), sessions: memorySessions(), invites: memoryInvites(), settings: memorySettings(), rateLimiter: memoryRateLimiter(), passwords: plainPasswordHasher(), hasher: fakeHasher(), tokens: sequentialTokens(), ids: sequentialIds('u'), clock };
  return { deps, clock };
}

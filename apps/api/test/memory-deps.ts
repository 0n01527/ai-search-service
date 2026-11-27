import type { Deps } from '../src/deps';
import { fakeHasher, fixedClock, plainPasswordHasher, sequentialIds, sequentialTokens } from '@dmi/core/testing';
import { memoryCareer, memoryComments, memoryInbox, memoryAnswers, memoryShares, memoryItemLinks, memoryPresence, rulesModel, memoryCategories, hashEmbedder, memoryUsage, memoryVectorIndex, memoryBlobs, memoryChunks, memoryDailyCounters, memoryInvites, memoryItems, memoryJobs, memoryKeywordIndex, memoryRateLimiter, memorySessions, memorySettings, memoryUsers } from '@dmi/adapters-local';
import { createQuotaPolicy } from '@dmi/core';

/** 노드에서 도는 빠른 API 테스트용 메모리 조립 */
export function memoryDeps() {
  const clock = fixedClock(Date.UTC(2026, 10, 21));
  const items = memoryItems();
  const deps: Deps = { users: memoryUsers(), sessions: memorySessions(), invites: memoryInvites(), settings: memorySettings(), rateLimiter: memoryRateLimiter(), passwords: plainPasswordHasher(), hasher: fakeHasher(), tokens: sequentialTokens(), ids: sequentialIds('u'), clock, items, chunks: memoryChunks(), keywordIndex: memoryKeywordIndex(), blobs: memoryBlobs(), jobs: memoryJobs(), counters: memoryDailyCounters(), quota: createQuotaPolicy(), pages: { fetchPage: async () => { throw new Error('offline'); } }, vectors: memoryVectorIndex(), embedder: hashEmbedder(256), usage: memoryUsage(), categories: memoryCategories(items), links: memoryItemLinks(), shares: memoryShares(), answers: memoryAnswers(), inbox: memoryInbox(), comments: memoryComments(), minVectorScore: 0.1, presence: memoryPresence(), memberModel: rulesModel(), career: memoryCareer() };
  return { deps, clock };
}

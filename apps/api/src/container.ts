/** 조립 루트: 구체 어댑터를 아는 유일한 곳 (P3). 설정(env)으로 어댑터를 고른다 */
import { d1Career, d1Comments, d1Inbox, d1Answers, d1Shares, d1ItemLinks, d1Categories, d1Chunks, d1DailyCounters, d1Invites, d1Items, d1Jobs, d1KeywordIndex, d1RateLimiter, d1Sessions, d1Settings, d1Users, d1Usage, d1RunnerPresence, workersAiModel, d1BruteForceIndex, htmlRewriterFetcher, youtubeFetcher, githubFetcher, alioFetcher, meterD1, kvBlobs, vectorizeIndex, workersAiEmbedder, pbkdf2Hasher, randomIds, randomTokens, systemClock, webCryptoHasher } from '@dmi/adapters-cloudflare';
import { createQuotaPolicy } from '@dmi/core';
import type { Embedder, LanguageModel, VectorIndex } from '@dmi/core';
import { hashEmbedder, rulesModel } from '@dmi/adapters-local';
import type { AiBinding, VectorizeLike } from '@dmi/adapters-cloudflare';
import type { Deps } from './deps';

export interface WorkerEnv {
  DB: D1Database;
  BLOBS: KVNamespace;
  AI?: AiBinding;
  VECTORS?: VectorizeLike;
  /** 'workers-ai:<모델>:<차원>' 또는 로컬 'hash:<차원>' */
  EMBEDDER?: string;
  /** 'vectorize' 또는 로컬 'd1-brute' */
  VECTOR_INDEX?: string;
  /** 의미 검색 최소 유사도 (모델마다 다름) */
  MIN_VECTOR_SCORE?: string;
  /** 회원 LLM: 'workers-ai:<모델>' 또는 로컬 'fake'(규칙) */
  MEMBER_LLM?: string;
  PBKDF2_ITERATIONS?: string;
  [k: string]: unknown;
}

/** 설정 문자열로 임베더를 고른다: 모델을 바꾸려면 wrangler.jsonc의 EMBEDDER만 바꾼다 (P6) */
export function pickEmbedder(env: WorkerEnv): Embedder {
  const [kind, a, b] = (env.EMBEDDER ?? 'hash:256').split(':');
  if (kind === 'workers-ai') {
    if (!env.AI) throw new Error('AI 바인딩 없음');
    return workersAiEmbedder(env.AI, a, Number(b ?? 256));
  }
  return hashEmbedder(Number(a ?? 256));
}
export function pickMemberModel(env: WorkerEnv): LanguageModel {
  const v = env.MEMBER_LLM ?? 'fake';
  if (v.startsWith('workers-ai')) {
    if (!env.AI) throw new Error('AI 바인딩 없음');
    return workersAiModel(env.AI, v.split(':').slice(1).join(':') || undefined);
  }
  return rulesModel();
}
export function pickVectorIndex(env: WorkerEnv): VectorIndex {
  if (env.VECTOR_INDEX === 'vectorize') {
    if (!env.VECTORS) throw new Error('VECTORS 바인딩 없음');
    return vectorizeIndex(env.VECTORS, env.DB);
  }
  return d1BruteForceIndex(env.DB);
}

export function buildDeps(raw: Record<string, unknown>): Deps {
  // 호출마다 D1 질의를 센다: 무료 플랜 50번을 넘기 전에 남은 일은 Cron으로 (Day 58)
  const m = (raw as WorkerEnv).DB && raw.D1_METER !== 'off' ? meterD1((raw as WorkerEnv).DB) : null;
  const env = (m ? { ...raw, DB: m.db } : raw) as WorkerEnv;
  return {
    d1: m?.meter,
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
    items: d1Items(env.DB),
    chunks: d1Chunks(env.DB),
    keywordIndex: d1KeywordIndex(env.DB),
    blobs: kvBlobs(env.BLOBS),
    jobs: d1Jobs(env.DB),
    counters: d1DailyCounters(env.DB),
    quota: createQuotaPolicy(),
    pages: htmlRewriterFetcher(),
    // 유튜브 제목·설명·자막 (VIDEO_FETCH=off면 보통 페이지처럼)
    videos: env.VIDEO_FETCH === 'off' ? undefined : youtubeFetcher(),
    // GitHub 공개 저장소 (포트폴리오 분석). GITHUB_FETCH=off면 끈다
    github: env.GITHUB_FETCH === 'off' ? undefined : githubFetcher(),
    // 공공기관 실제 공고 (공공데이터포털 인증키가 있을 때만)
    publicJobs: typeof env.DATA_GO_KR_KEY === 'string' && env.DATA_GO_KR_KEY.trim() ? alioFetcher(env.DATA_GO_KR_KEY.trim()) : undefined,
    vectors: pickVectorIndex(env),
    embedder: pickEmbedder(env),
    usage: d1Usage(env.DB),
    categories: d1Categories(env.DB),
    links: d1ItemLinks(env.DB),
    shares: d1Shares(env.DB),
    answers: d1Answers(env.DB),
    inbox: d1Inbox(env.DB),
    comments: d1Comments(env.DB),
    presence: d1RunnerPresence(env.DB),
    career: d1Career(env.DB),
    memberModel: pickMemberModel(env),
    // 로컬 해시 임베딩은 유사도 분포가 낮아 하한을 낮춘다
    minVectorScore: Number(env.MIN_VECTOR_SCORE ?? ((env.EMBEDDER ?? 'hash').startsWith('hash') ? 0.1 : 0.3)),
  };
}

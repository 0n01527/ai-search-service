/**
 * 내 PC(Docker)판 조립 루트 (설계서 7장): 구체 어댑터를 아는 곳은 여기와 apps/api/src/container.ts뿐.
 * D1 → node:sqlite + D1 호환 층, KV → 디스크 폴더, Cron → 서버 안 작업 루프, 임베딩 → e5(컨테이너 안).
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { applyMigrations, blobDir, e5Embedder, fsKv, sqliteD1, transformersLoader, tuneSqlite } from '@dmi/adapters-node';
import { buildDeps } from '../../api/src/container';
import type { Deps } from '../../api/src/deps';
import type { ServerConfig } from './config';

export interface Runtime { deps: () => Deps; env: Record<string, unknown>; db: DatabaseSync; migrations: string[] }

export function openRuntime(cfg: ServerConfig): Runtime {
  mkdirSync(cfg.dataDir, { recursive: true });
  const db = new DatabaseSync(join(cfg.dataDir, 'dmi.sqlite'));
  tuneSqlite(db);
  const migrations = applyMigrations(db, cfg.migrationsDir);
  const env: Record<string, unknown> = {
    DB: sqliteD1(db),
    BLOBS: fsKv(blobDir(cfg.dataDir)),
    VECTOR_INDEX: 'd1-brute',
    // e5는 이미지에 모델이 있을 때만. 없으면(개발·테스트) 해시 임베딩
    EMBEDDER: cfg.embedder === 'e5' ? 'e5' : 'hash:256',
    MIN_VECTOR_SCORE: cfg.embedder === 'e5' ? '0.8' : '0.1',
    // 회원 LLM 자리는 규칙 분류: Claude가 없거나 한도일 때의 대체 (FR-12)
    MEMBER_LLM: 'fake',
    RUNNER_TOKEN: cfg.runnerToken,
    PBKDF2_ITERATIONS: String(cfg.pbkdf2Iterations),
    D1_METER: 'off',
    VIDEO_FETCH: cfg.videoFetch ? 'on' : 'off',
    GITHUB_FETCH: cfg.githubFetch ? 'on' : 'off',
    DATA_GO_KR_KEY: cfg.dataGoKrKey,
  };
  const e5 = cfg.embedder === 'e5' ? e5Embedder(transformersLoader(cfg.modelDir)) : null;
  // 요청마다 새로 만들 필요가 없다: 한 번 만들어 재사용 (Worker와 달리 프로세스가 계속 산다)
  const base = buildDeps(env);
  const deps: Deps = e5 ? { ...base, embedder: e5 } : base;
  return { deps: () => deps, env, db, migrations };
}

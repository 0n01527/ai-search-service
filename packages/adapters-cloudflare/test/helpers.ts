import { env } from 'cloudflare:workers';
import { applyD1Migrations } from 'cloudflare:test';
import type { D1Migration } from 'cloudflare:test';

export interface TestEnv { DB: D1Database; BLOBS: KVNamespace; TEST_MIGRATIONS: D1Migration[] }
export const testEnv = env as unknown as TestEnv;

let migrated: Promise<void> | null = null;
/** 마이그레이션을 한 번 적용하고, 계약 테스트마다 테이블을 비운다 */
export async function freshDb(tables: string[]): Promise<D1Database> {
  migrated ??= applyD1Migrations(testEnv.DB, testEnv.TEST_MIGRATIONS);
  await migrated;
  await testEnv.DB.batch(tables.map((t) => testEnv.DB.prepare(`DELETE FROM ${t}`)));
  return testEnv.DB;
}

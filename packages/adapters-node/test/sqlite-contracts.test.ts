/** 내 PC(Docker)판 저장소: D1 SQL 어댑터를 node:sqlite 위에서 돌려 같은 계약을 통과시킨다 (설계서 10장) */
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  answerStoreContract, blobStorageContract, categoryRepositoryContract, chunkRepositoryContract, dailyCountersContract,
  itemLinksContract, itemRepositoryContract, jobQueueContract, keywordIndexContract, rateLimiterContract,
  sessionRepositoryContract, settingsStoreContract, usageLedgerContract, userRepositoryContract, vectorIndexContract,
} from '@dmi/contracts';
import {
  d1Answers, d1BruteForceIndex, d1Categories, d1Chunks, d1DailyCounters, d1ItemLinks, d1Items, d1Jobs, d1KeywordIndex,
  d1RateLimiter, d1Sessions, d1Settings, d1Usage, d1Users, kvBlobs,
} from '@dmi/adapters-cloudflare';
import { asUserId } from '@dmi/core';
import { aUser } from '@dmi/core/testing';
import { applyMigrations, fsKv, sqliteD1 } from '@dmi/adapters-node';

const MIGRATIONS = fileURLToPath(new URL('../../../apps/api/migrations', import.meta.url));

/** 계약마다 새 DB (메모리) + 마이그레이션 전부 */
function fresh() {
  const raw = new DatabaseSync(':memory:');
  applyMigrations(raw, MIGRATIONS);
  return sqliteD1(raw) as unknown as D1Database;
}
type D1Database = Parameters<typeof d1Items>[0];

userRepositoryContract('sqlite', async () => d1Users(fresh()));
sessionRepositoryContract('sqlite', async () => {
  const db = fresh();
  const users = d1Users(db);
  for (const id of ['u_a', 'u_b']) await users.create(aUser({ id: asUserId(id), email: `${id}@x.com` }));
  return d1Sessions(db);
});
rateLimiterContract('sqlite', async () => d1RateLimiter(fresh()));
settingsStoreContract('sqlite', async () => d1Settings(fresh()));
itemRepositoryContract('sqlite', async () => d1Items(fresh()));
chunkRepositoryContract('sqlite', async () => d1Chunks(fresh()));
categoryRepositoryContract('sqlite', async () => { const db = fresh(); return { items: d1Items(db), categories: d1Categories(db) }; });
keywordIndexContract('sqlite-fts5', async () => d1KeywordIndex(fresh()));
jobQueueContract('sqlite', async () => d1Jobs(fresh()));
usageLedgerContract('sqlite', async () => d1Usage(fresh()));
dailyCountersContract('sqlite', async () => d1DailyCounters(fresh()));
itemLinksContract('sqlite', async () => d1ItemLinks(fresh()));
answerStoreContract('sqlite', async () => d1Answers(fresh()));
vectorIndexContract('sqlite-brute', async () => d1BruteForceIndex(fresh()));
blobStorageContract('fs', async () => kvBlobs(fsKv(mkdtempSync(join(tmpdir(), 'dmi-blobs-'))) as never));

describe('마이그레이션', () => {
  it('두 번 적용해도 한 번만 (재시작 안전)', () => {
    const raw = new DatabaseSync(':memory:');
    expect(applyMigrations(raw, MIGRATIONS).length).toBeGreaterThan(5);
    expect(applyMigrations(raw, MIGRATIONS)).toEqual([]);
  });
});

describe('fsKv', () => {
  it('폴더 밖으로 나가는 키는 거부', async () => {
    const kv = fsKv(mkdtempSync(join(tmpdir(), 'dmi-blobs-')));
    await expect(kv.put('../../etc/x', 'a')).rejects.toThrow('bad_key');
  });
});

describe('e5 임베더', () => {
  it('문서·검색어 접두어를 붙이고, 배치로 나눠 384차원으로 돌려준다', async () => {
    const seen: string[][] = [];
    const fake = async () => async (texts: string[]) => {
      seen.push(texts);
      const data = new Float32Array(texts.length * 384).fill(0.5);
      return { data, dims: [texts.length, 384] };
    };
    const { e5Embedder } = await import('@dmi/adapters-node');
    const e = e5Embedder(fake, 2);
    const r = await e.embed(['a', 'b', 'c'], 'document', { titles: ['T', undefined as never, 'U'] });
    expect(r.vectors).toHaveLength(3);
    expect(r.vectors[0]!.length).toBe(384);
    expect(seen).toEqual([['passage: T\na', 'passage: b'], ['passage: U\nc']]);
    await e.embed(['q'], 'query');
    expect(seen.at(-1)).toEqual(['query: q']);
    expect(e.space.dimensions).toBe(384);
  });
});

import { careerRepositoryContract } from '@dmi/contracts';
import { d1Career } from '@dmi/adapters-cloudflare';
careerRepositoryContract('sqlite', async () => d1Career(fresh()));

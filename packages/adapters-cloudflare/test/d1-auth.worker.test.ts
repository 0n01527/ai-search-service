import { inviteRepositoryContract, rateLimiterContract, sessionRepositoryContract, settingsStoreContract, userRepositoryContract } from '@dmi/contracts';
import { asUserId } from '@dmi/core';
import { aUser } from '@dmi/core/testing';
import { d1Invites, d1RateLimiter, d1Sessions, d1Settings, d1Users, pbkdf2Hasher, randomIds, randomTokens, webCryptoHasher } from '@dmi/adapters-cloudflare';
import { freshDb } from './helpers';

userRepositoryContract('d1', async () => d1Users(await freshDb(['sessions', 'users'])));
sessionRepositoryContract('d1', async () => {
  const db = await freshDb(['sessions', 'users']);
  const users = d1Users(db);
  for (const id of ['u_a', 'u_b']) await users.create(aUser({ id: asUserId(id), email: `${id}@x.com` }));
  return d1Sessions(db);
});
inviteRepositoryContract('d1', async () => d1Invites(await freshDb(['invites'])));
rateLimiterContract('d1', async () => d1RateLimiter(await freshDb(['rate_limits'])));
settingsStoreContract('d1', async () => d1Settings(await freshDb(['settings'])));

describe('PBKDF2 해시 (D-37)', () => {
  it('맞는 비밀번호만 통과, 형식에 반복 수가 남는다', async () => {
    const h = pbkdf2Hasher(1000);
    const s = await h.hash('비밀번호123');
    expect(s).toMatch(/^pbkdf2-sha256\$1000\$[\w-]+\$[\w-]+$/u);
    expect(await h.verify('비밀번호123', s)).toEqual({ ok: true, needsRehash: false });
    expect((await h.verify('틀림', s)).ok).toBe(false);
    expect((await h.verify('x', 'garbage')).ok).toBe(false);
  });
  it('반복 수를 올리면 다시 해시하라고 알린다', async () => {
    const s = await pbkdf2Hasher(1000).hash('pw12345678');
    expect(await pbkdf2Hasher(2000).verify('pw12345678', s)).toEqual({ ok: true, needsRehash: true });
  });
});

describe('시스템 어댑터', () => {
  it('ID는 시간순, 토큰은 128비트 이상, sha256은 표준값', async () => {
    const ids = randomIds();
    const a = ids.next();
    await new Promise((r) => setTimeout(r, 2));
    expect(ids.next() > a).toBe(true);
    expect(randomTokens().token(8).length).toBeGreaterThanOrEqual(22);
    expect(await webCryptoHasher().sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

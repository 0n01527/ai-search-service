import { ACCOUNT, asChunkId, asItemId, asShareId, asUserId, changePassword, deleteAccount, runPurgeJob } from '@dmi/core';
import type { AccountDeps } from '@dmi/core';
import { aCategory, aChunk, anItem, aUser, fixedClock, plainPasswordHasher } from '@dmi/core/testing';
import {
  memoryAnswers, memoryBlobs, memoryCategories, memoryChunks, memoryComments, memoryDailyCounters, memoryInbox, memoryItemLinks, memoryItems, memoryJobs,
  memoryInvites, memoryKeywordIndex, memorySessions, memorySettings, memoryShares, memoryUsage, memoryUsers, memoryVectorIndex,
} from '@dmi/adapters-local';

const NOW = Date.UTC(2026, 10, 24, 3);
const owner = aUser({ id: asUserId('u_o'), role: 'owner', email: 'o@ex.com' });
const mina = aUser({ id: asUserId('u_m'), role: 'member', email: 'Mina@ex.com', passwordHash: 'plain$password2' });

function setup() {
  const items = memoryItems();
  const d: AccountDeps = {
    users: memoryUsers(), invites: memoryInvites(), sessions: memorySessions(), passwords: plainPasswordHasher(), items, chunks: memoryChunks(), categories: memoryCategories(items),
    keywordIndex: memoryKeywordIndex(), vectors: memoryVectorIndex(), links: memoryItemLinks(), blobs: memoryBlobs(), jobs: memoryJobs(), usage: memoryUsage(),
    counters: memoryDailyCounters(), shares: memoryShares(), answers: memoryAnswers(), inbox: memoryInbox(), comments: memoryComments(), settings: memorySettings(), clock: fixedClock(NOW),
  };
  return d;
}

/** 한 사람의 자료를 모든 저장소에 골고루 넣는다 */
async function fill(d: AccountDeps, u: typeof owner, files: number) {
  await d.users.create(u);
  await d.sessions.create({ idHash: `s-${u.id}`, userId: u.id, createdAt: NOW, expiresAt: NOW + 1e9 });
  await d.categories.create(aCategory({ id: `c-${u.id}` as never, userId: u.id, name: '네트워크' }));
  for (let k = 0; k < files; k++) {
    const id = asItemId(`${u.id}-i${k}`);
    const blobKey = `blob/${u.id}/${String(k).padStart(4, '0')}`;
    await d.items.create(anItem({ id, userId: u.id, blobKey, sha256: `${k}`.padEnd(64, '0') }));
    await d.blobs.put(blobKey, new Uint8Array([k]), { mime: 'text/plain' });
    const c = aChunk({ id: asChunkId(`${id}:0`), itemId: id, userId: u.id, text: `UDP 소켓 ${k}` });
    await d.chunks.insertMany([c]);
    await d.keywordIndex.index(u.id, [{ id: c.id, itemId: id, text: c.text }]);
    await d.vectors.upsert(u.id, [{ id: `item:${id}`, itemId: id, vector: new Float32Array([1, k]), kind: 'item' }]);
  }
  const first = asItemId(`${u.id}-i0`);
  await d.links.set(u.id, first, [{ otherId: asItemId(`${u.id}-i1`), score: 0.9 }]);
  await d.comments.add({ id: `cm-${u.id}`, userId: u.id, itemId: first, authorKind: 'owner', authorName: u.displayName, authorUserId: u.id, shareId: null, body: '메모', createdAt: NOW });
  await d.inbox.add({ itemId: first, userId: u.id, shareId: asShareId('sh'), guestName: '손님', note: '', needsExtraction: false, filePending: false, createdAt: NOW });
  await d.answers.put({ key: `ans-${u.id}`, userId: u.id, answer: 'a', citations: [], chunkIds: [], locale: 'ko', provider: 'runner', model: 'm', inputTokens: 1, outputTokens: 1, createdAt: NOW });
  await d.usage.record({ userId: u.id, provider: 'runner', model: 'm', purpose: 'classify', inputTokens: 1, outputTokens: 1, neurons: 0, ms: 1, at: NOW });
  await d.counters.add('2026-11-24', u.id, { uploads: files });
  await d.settings.set(`ai_mode:${u.id}`, 'off');
  await d.jobs.enqueue({ id: `${first}:embed:0` as never, userId: u.id, itemId: first, kind: 'embed', status: 'queued', attempts: 0, runAfter: NOW, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: NOW });
  await d.shares.create({ id: asShareId(`sh-${u.id}`), token: `tok-${u.id}`.padEnd(24, 'x'), ownerId: u.id, scope: 'item', targetId: first, access: 'link', memberIds: [], canUpload: false, expiresAt: null, createdAt: NOW, revokedAt: null });
}

/** 그 사용자 것이 몇 개 남았나 (저장소마다) */
async function leftovers(d: AccountDeps, u: typeof owner, files: number) {
  const first = asItemId(`${u.id}-i0`);
  const blobs = (await Promise.all(Array.from({ length: files }, (_, k) => d.blobs.get(`blob/${u.id}/${String(k).padStart(4, '0')}`)))).filter(Boolean).length;
  return {
    user: (await d.users.findById(u.id)) ? 1 : 0,
    session: (await d.sessions.find(`s-${u.id}`)) ? 1 : 0,
    items: (await d.items.stats(u.id)).count,
    blobs,
    chunks: (await d.chunks.listByItem(u.id, first)).length,
    keyword: (await d.keywordIndex.search(u.id, ['UDP'], 100)).length,
    vectors: await d.vectors.count(u.id),
    categories: (await d.categories.list(u.id)).length,
    links: (await d.links.list(u.id)).length,
    comments: (await d.comments.list(u.id, first)).length,
    inbox: (await d.inbox.list(u.id)).length,
    answers: (await d.answers.get(u.id, `ans-${u.id}`)) ? 1 : 0,
    usage: (await d.usage.range(u.id, '2026-11-01', '2026-11-30')).length,
    counters: (await d.counters.range(u.id, '2026-11-01', '2026-11-30')).length,
    settings: (await d.settings.get(`ai_mode:${u.id}`)) ? 1 : 0,
    jobs: (await d.jobs.list(u.id, 100)).length,
    shares: (await d.shares.listByOwner(u.id)).length,
  };
}
const zero = (o: Record<string, number>) => Object.fromEntries(Object.keys(o).map((k) => [k, 0]));

describe('회원 탈퇴 (FR-37, P9)', () => {
  it('비밀번호·이메일이 맞으면 바로 로그인·공유가 끊기고, 원본이 많으면 Cron 작업이 이어서 모든 저장소에서 0건', async () => {
    const d = setup();
    const files = ACCOUNT.blobsPerRun + 5;
    await fill(d, owner, 3);
    await fill(d, mina, files);
    // 소유자가 민아에게 준 공유, 민아가 소유자 자료에 남긴 댓글
    await d.shares.create({ id: asShareId('to-mina'), token: 'tok-to-mina'.padEnd(24, 'x'), ownerId: owner.id, scope: 'item', targetId: `${owner.id}-i1`, access: 'members', memberIds: [mina.id], canUpload: false, expiresAt: null, createdAt: NOW, revokedAt: null });
    await d.comments.add({ id: 'cm-by-mina', userId: owner.id, itemId: asItemId(`${owner.id}-i1`), authorKind: 'member', authorName: '민아', authorUserId: mina.id, shareId: asShareId('to-mina'), body: '고마워요', createdAt: NOW });
    const ownerBefore = await leftovers(d, owner, 3);

    const r = await deleteAccount(d, mina, { password: 'password2', email: ' mina@EX.com ' });
    expect(r).toEqual({ ok: true, value: { finished: false } });
    // 바로 끊기는 것
    const mid = await leftovers(d, mina, files);
    expect([mid.user, mid.session, mid.shares]).toEqual([0, 0, 0]);
    expect(mid.blobs).toBe(5);
    expect((await d.shares.byToken('tok-to-mina'.padEnd(24, 'x')))!.memberIds).toEqual([]);
    // Cron이 이어서
    const jobs = await d.jobs.list(mina.id, 10);
    expect(jobs.map((j) => j.kind)).toEqual(['purge']);
    expect(await runPurgeJob(d, jobs[0]!)).toBe('done');
    const after = await leftovers(d, mina, files);
    expect(after).toEqual(zero(after));
    // 다른 사람 것은 그대로 (민아가 쓴 댓글만 빠진다)
    expect(await leftovers(d, owner, 3)).toEqual(ownerBefore);
    expect((await d.comments.list(owner.id, asItemId(`${owner.id}-i1`))).map((c) => c.id)).toEqual([]);
  });
  it('원본이 적으면 그 자리에서 끝난다', async () => {
    const d = setup();
    await fill(d, mina, 2);
    expect(await deleteAccount(d, mina, { password: 'password2', email: 'mina@ex.com' })).toEqual({ ok: true, value: { finished: true } });
    const after = await leftovers(d, mina, 2);
    expect(after).toEqual(zero(after));
  });
  it('틀린 비밀번호·다른 이메일·소유자는 거절하고 아무것도 지우지 않는다', async () => {
    const d = setup();
    await fill(d, owner, 1);
    await fill(d, mina, 1);
    expect(await deleteAccount(d, mina, { password: 'nope', email: 'mina@ex.com' })).toMatchObject({ ok: false, error: { code: 'WRONG_PASSWORD' } });
    expect(await deleteAccount(d, mina, { password: 'password2', email: 'other@ex.com' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(await deleteAccount(d, owner, { password: 'pw', email: 'o@ex.com' })).toMatchObject({ ok: false, error: { code: 'OWNER_CANNOT_LEAVE' } });
    expect((await leftovers(d, mina, 1)).items).toBe(1);
    expect((await leftovers(d, mina, 1)).user).toBe(1);
  });
  it('비밀번호 바꾸기: 현재 비밀번호가 틀리면 403 코드(로그아웃으로 오해하지 않게), 맞으면 다른 세션만 끊는다', async () => {
    const d = { ...setup(), hasher: { sha256Hex: async (s: string) => `h:${s}` } as never };
    await d.users.create(mina);
    await d.sessions.create({ idHash: 'h:this', userId: mina.id, createdAt: NOW, expiresAt: NOW + 1e9 });
    await d.sessions.create({ idHash: 'h:other', userId: mina.id, createdAt: NOW, expiresAt: NOW + 1e9 });
    expect(await changePassword(d, mina, { current: 'x', next: 'password9', token: 'this' })).toMatchObject({ ok: false, error: { code: 'WRONG_PASSWORD' } });
    expect((await changePassword(d, mina, { current: 'password2', next: 'password9', token: 'this' })).ok).toBe(true);
    expect([await d.sessions.find('h:this'), await d.sessions.find('h:other')].map(Boolean)).toEqual([true, false]);
  });
});

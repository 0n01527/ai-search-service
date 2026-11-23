import { asItemId, asJobId, asUserId } from '@dmi/core';
import type { BlobStorage, DailyCounters, Job, JobQueue, RateLimiter, SettingsStore, UsageLedger } from '@dmi/core';

const A = asUserId('u_a');
const B = asUserId('u_b');

export function blobStorageContract(name: string, make: () => Promise<BlobStorage>) {
  describe(`BlobStorage 계약: ${name}`, () => {
    let s: BlobStorage;
    beforeEach(async () => { s = await make(); });
    it('바이트와 MIME을 그대로 돌려주고 지운다', async () => {
      const bytes = new Uint8Array([0, 1, 2, 255]);
      await s.put('blob/u_a/abc', bytes, { mime: 'application/pdf' });
      const got = await s.get('blob/u_a/abc');
      expect(got?.mime).toBe('application/pdf');
      expect(Array.from(got?.data ?? [])).toEqual([0, 1, 2, 255]);
      await s.delete('blob/u_a/abc');
      expect(await s.get('blob/u_a/abc')).toBeNull();
      await s.delete('blob/none');
    });
    it('스트림으로도 넣을 수 있다', async () => {
      const bytes = new Uint8Array(70_000).map((_, i) => i % 251);
      const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(bytes.slice(0, 30_000)); c.enqueue(bytes.slice(30_000)); c.close(); } });
      await s.put('blob/u_a/stream', stream, { mime: 'text/plain', size: bytes.length });
      const got = await s.get('blob/u_a/stream');
      expect(got?.data.length).toBe(70_000);
      expect(got?.data[69_999]).toBe(bytes[69_999]);
    });
  });
}

export function aJob(over: Partial<Job> = {}): Job {
  return { id: asJobId('j1'), userId: A, itemId: asItemId('i1'), kind: 'classify', status: 'queued', attempts: 0, runAfter: 0, leaseUntil: null, leasedBy: null, payload: {}, error: null, version: 0, createdAt: 0, ...over };
}

export function jobQueueContract(name: string, make: () => Promise<JobQueue>) {
  describe(`JobQueue 계약: ${name}`, () => {
    let q: JobQueue;
    beforeEach(async () => { q = await make(); });
    it('임대한 작업은 다른 이가 못 가져가고, 버전이 맞아야 끝낸다', async () => {
      await q.enqueue(aJob({ id: asJobId('j1'), createdAt: 1 }));
      await q.enqueue(aJob({ id: asJobId('j2'), createdAt: 2, kind: 'embed' }));
      const got = await q.lease({ kinds: ['classify'], now: 10, leaseMs: 100, by: 'r1', limit: 5 });
      expect(got.map((j) => j.id)).toEqual(['j1']);
      const j = got[0]!;
      expect(j.status).toBe('leased');
      expect(j.attempts).toBe(1);
      expect(await q.lease({ kinds: ['classify'], now: 20, leaseMs: 100, by: 'r2', limit: 5 })).toEqual([]);
      expect(await q.complete(j.id, j.version - 1)).toBe(false);
      expect(await q.complete(j.id, j.version)).toBe(true);
      expect((await q.get(j.id))?.status).toBe('done');
    });
    it('runAfter 전에는 안 나오고, 오래된 순서로 나온다', async () => {
      await q.enqueue(aJob({ id: asJobId('j1'), runAfter: 100, createdAt: 1 }));
      await q.enqueue(aJob({ id: asJobId('j2'), createdAt: 3 }));
      await q.enqueue(aJob({ id: asJobId('j3'), createdAt: 2 }));
      expect((await q.lease({ kinds: ['classify'], now: 10, leaseMs: 5, by: 'r', limit: 5 })).map((j) => j.id)).toEqual(['j3', 'j2']);
    });
    it('사용자로 거를 수 있다', async () => {
      await q.enqueue(aJob({ id: asJobId('j1'), userId: A }));
      await q.enqueue(aJob({ id: asJobId('j2'), userId: B }));
      expect((await q.lease({ kinds: ['classify'], userIds: [B], now: 1, leaseMs: 5, by: 'r', limit: 5 })).map((j) => j.id)).toEqual(['j2']);
    });
    it('임대가 끝나면 풀려서 다시 나온다', async () => {
      await q.enqueue(aJob());
      await q.lease({ kinds: ['classify'], now: 0, leaseMs: 10, by: 'r1', limit: 1 });
      expect(await q.releaseExpired(5)).toBe(0);
      expect(await q.releaseExpired(11)).toBe(1);
      const again = await q.lease({ kinds: ['classify'], now: 12, leaseMs: 10, by: 'r2', limit: 1 });
      expect(again[0]?.attempts).toBe(2);
      expect(again[0]?.leasedBy).toBe('r2');
    });
    it('실패는 재시도 시각이 있으면 다시 줄을 서고, 없으면 failed', async () => {
      await q.enqueue(aJob({ id: asJobId('j1') }));
      let [j] = await q.lease({ kinds: ['classify'], now: 0, leaseMs: 10, by: 'r', limit: 1 });
      expect(await q.fail(j!.id, j!.version, 'x', 50)).toBe(true);
      expect((await q.get(j!.id))?.status).toBe('queued');
      expect(await q.lease({ kinds: ['classify'], now: 20, leaseMs: 10, by: 'r', limit: 1 })).toEqual([]);
      [j] = await q.lease({ kinds: ['classify'], now: 60, leaseMs: 10, by: 'r', limit: 1 });
      expect(await q.fail(j!.id, j!.version, '끝', null)).toBe(true);
      const f = await q.get(j!.id);
      expect(f?.status).toBe('failed');
      expect(f?.error).toBe('끝');
    });
    it('미루기는 다음 시각까지 숨긴다', async () => {
      await q.enqueue(aJob());
      const [j] = await q.lease({ kinds: ['classify'], now: 0, leaseMs: 10, by: 'r', limit: 1 });
      expect(await q.defer(j!.id, j!.version, 100)).toBe(true);
      expect((await q.get(j!.id))?.status).toBe('deferred');
      expect(await q.lease({ kinds: ['classify'], now: 50, leaseMs: 10, by: 'r', limit: 1 })).toEqual([]);
      expect(await q.lease({ kinds: ['classify'], now: 100, leaseMs: 10, by: 'r', limit: 1 })).toHaveLength(1);
    });
    it('claim은 기다리는 작업 하나만, 두 번째는 null', async () => {
      await q.enqueue(aJob({ id: asJobId('j1') }));
      const a = await q.claim(asJobId('j1'), { now: 5, leaseMs: 10, by: 'w' });
      expect(a).toMatchObject({ status: 'leased', attempts: 1, leasedBy: 'w', leaseUntil: 15 });
      expect(await q.claim(asJobId('j1'), { now: 6, leaseMs: 10, by: 'x' })).toBeNull();
      expect(await q.claim(asJobId('nope'), { now: 6, leaseMs: 10, by: 'x' })).toBeNull();
    });
    it('사용자별 목록은 최신순', async () => {
      await q.enqueue(aJob({ id: asJobId('j1'), createdAt: 1 }));
      await q.enqueue(aJob({ id: asJobId('j2'), createdAt: 2 }));
      await q.enqueue(aJob({ id: asJobId('j3'), userId: B, createdAt: 3 }));
      expect((await q.list(A, 10)).map((j) => j.id)).toEqual(['j2', 'j1']);
    });
  });
}

export function usageLedgerContract(name: string, make: () => Promise<UsageLedger>) {
  describe(`UsageLedger 계약: ${name}`, () => {
    let l: UsageLedger;
    beforeEach(async () => { l = await make(); });
    it('하루 합계와 기간 합계', async () => {
      const d1 = Date.UTC(2026, 10, 21, 3), d2 = Date.UTC(2026, 10, 22, 3);
      const base = { model: 'm', purpose: 'classify' as const, ms: 1 };
      await l.record({ ...base, userId: A, provider: 'workers-ai', inputTokens: 10, outputTokens: 5, neurons: 2, at: d1 });
      await l.record({ ...base, userId: A, provider: 'runner', inputTokens: 1, outputTokens: 1, neurons: 0, at: d1 + 1000 });
      await l.record({ ...base, userId: B, provider: 'workers-ai', inputTokens: 100, outputTokens: 50, neurons: 20, at: d1 });
      await l.record({ ...base, userId: A, provider: 'workers-ai', inputTokens: 7, outputTokens: 7, neurons: 7, at: d2 });
      expect(await l.daily('2026-11-21')).toEqual({ calls: 3, neurons: 22, inputTokens: 111, outputTokens: 56 });
      expect(await l.daily('2026-11-21', A)).toEqual({ calls: 2, neurons: 2, inputTokens: 11, outputTokens: 6 });
      const rows = await l.range(A, '2026-11-21', '2026-11-22');
      expect(rows).toEqual([
        { day: '2026-11-21', provider: 'runner', purpose: 'classify', calls: 1, inputTokens: 1, outputTokens: 1, neurons: 0 },
        { day: '2026-11-21', provider: 'workers-ai', purpose: 'classify', calls: 1, inputTokens: 10, outputTokens: 5, neurons: 2 },
        { day: '2026-11-22', provider: 'workers-ai', purpose: 'classify', calls: 1, inputTokens: 7, outputTokens: 7, neurons: 7 },
      ]);
      await l.record({ ...base, purpose: 'embed', userId: A, provider: 'workers-ai', inputTokens: 3, outputTokens: 0, neurons: 1, at: d2 });
      expect((await l.range(A, '2026-11-22', '2026-11-22')).map((r) => [r.purpose, r.calls])).toEqual([['classify', 1], ['embed', 1]]);
      expect((await l.range(null, '2026-11-21', '2026-11-21')).find((r) => r.provider === 'workers-ai')?.calls).toBe(2);
    });
  });
}

export function rateLimiterContract(name: string, make: () => Promise<RateLimiter>) {
  describe(`RateLimiter 계약: ${name}`, () => {
    it('창 안에서 max번까지 허용하고, 창이 지나면 풀린다', async () => {
      const r = await make();
      const o = { windowMs: 100, max: 2 };
      expect((await r.hit('k', { ...o, now: 0 })).allowed).toBe(true);
      expect((await r.hit('k', { ...o, now: 10 })).allowed).toBe(true);
      const third = await r.hit('k', { ...o, now: 20 });
      expect(third.allowed).toBe(false);
      expect(third.retryAfterMs).toBe(80);
      expect((await r.hit('other', { ...o, now: 20 })).allowed).toBe(true);
      expect((await r.hit('k', { ...o, now: 100 })).allowed).toBe(true);
    });
    it('reset하면 처음부터', async () => {
      const r = await make();
      const o = { windowMs: 100, max: 1, now: 0 };
      await r.hit('k', o);
      await r.reset('k');
      expect((await r.hit('k', o)).allowed).toBe(true);
    });
  });
}

export function settingsStoreContract(name: string, make: () => Promise<SettingsStore>) {
  describe(`SettingsStore 계약: ${name}`, () => {
    it('없으면 null, 쓰면 읽히고 덮인다', async () => {
      const s = await make();
      expect(await s.get('signup_open')).toBeNull();
      await s.set('signup_open', 'false');
      await s.set('signup_open', 'true');
      expect(await s.get('signup_open')).toBe('true');
    });
  });
}

export function dailyCountersContract(name: string, make: () => Promise<DailyCounters>) {
  describe(`DailyCounters 계약: ${name}`, () => {
    it('날짜·사용자별로 더하고, 없으면 0', async () => {
      const c = await make();
      expect(await c.get('2026-11-21', '*')).toEqual({ neurons: 0, aiCalls: 0, kvWrites: 0, uploads: 0, dupSaves: 0, cacheHits: 0, searches: 0 });
      await c.add('2026-11-21', '*', { uploads: 1, kvWrites: 1 });
      await c.add('2026-11-21', '*', { uploads: 2, neurons: 1.5 });
      await c.add('2026-11-21', A, { aiCalls: 1 });
      await c.add('2026-11-22', '*', { uploads: 9 });
      expect(await c.get('2026-11-21', '*')).toEqual({ neurons: 1.5, aiCalls: 0, kvWrites: 1, uploads: 3, dupSaves: 0, cacheHits: 0, searches: 0 });
      expect((await c.get('2026-11-21', A)).aiCalls).toBe(1);
    });
    it('기간으로 읽기: 사용자 하나, 서비스 전체, 모든 사용자', async () => {
      const c = await make();
      await c.add('2026-11-20', A, { searches: 1 });
      await c.add('2026-11-21', A, { dupSaves: 2, cacheHits: 1 });
      await c.add('2026-11-21', B, { aiCalls: 3 });
      await c.add('2026-11-21', '*', { aiCalls: 3 });
      await c.add('2026-11-23', A, { uploads: 1 });
      const a = await c.range(A, '2026-11-20', '2026-11-22');
      expect(a.map((r) => [r.day, r.searches, r.dupSaves, r.cacheHits])).toEqual([['2026-11-20', 1, 0, 0], ['2026-11-21', 0, 2, 1]]);
      expect((await c.range('*', '2026-11-21', '2026-11-21')).map((r) => r.aiCalls)).toEqual([3]);
      expect((await c.range(null, '2026-11-21', '2026-11-21')).map((r) => [r.userId, r.aiCalls])).toEqual([[A, 0], [B, 3]].sort((x, y) => String(x[0]).localeCompare(String(y[0]))));
    });
  });
}

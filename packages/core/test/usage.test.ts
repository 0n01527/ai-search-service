import { asUserId, createItem, createQuotaPolicy, getUsage, lastDays, memberUsage, searchItems, utcDay } from '@dmi/core';
import { aUser, fixedClock, hashEmbedder, sequentialIds } from '@dmi/core/testing';
import { memoryBlobs, memoryCategories, memoryChunks, memoryDailyCounters, memoryItems, memoryJobs, memoryKeywordIndex, memoryUsage, memoryUsers, memoryVectorIndex } from '@dmi/adapters-local';

const NOW = Date.UTC(2026, 10, 24, 5);
const DAY = 86_400_000;
const owner = aUser({ id: asUserId('u_o'), role: 'owner' });
const member = aUser({ id: asUserId('u_m'), role: 'member', email: 'm@ex.com' });

function setup() {
  const items = memoryItems();
  const clock = fixedClock(NOW);
  return {
    items, chunks: memoryChunks(), categories: memoryCategories(items), keywordIndex: memoryKeywordIndex(), vectors: memoryVectorIndex(), embedder: hashEmbedder(256),
    counters: memoryDailyCounters(), quota: createQuotaPolicy(), clock, users: memoryUsers(), jobs: memoryJobs(), usage: memoryUsage(), blobs: memoryBlobs(), ids: sequentialIds('x'),
  };
}
const meta = (sha: string, name: string) => ({ fileName: name, mime: 'text/plain', size: 100, sha256: sha.repeat(64), kind: 'text' as const, textLength: 10 });

describe('사용량 대시보드 (FR-29)', () => {
  it('7일 막대·공급자별·저장 1건당 평균·검색당 LLM 0·아낀 호출이 기록 합계와 같다', async () => {
    const d = setup();
    await d.users.create(owner);
    const base = { userId: owner.id, model: 'm', ms: 1 };
    // 엿새 전: Workers AI 분류 1 + 임베딩 1 / 오늘: 구독 분류 1, 답변 1
    await d.usage.record({ ...base, provider: 'workers-ai', purpose: 'classify', inputTokens: 800, outputTokens: 100, neurons: 30, at: NOW - 6 * DAY });
    await d.usage.record({ ...base, provider: 'workers-ai', purpose: 'embed', inputTokens: 500, outputTokens: 0, neurons: 0.1, at: NOW - 6 * DAY });
    await d.usage.record({ ...base, provider: 'runner', purpose: 'classify', inputTokens: 900, outputTokens: 120, neurons: 0, at: NOW });
    await d.usage.record({ ...base, provider: 'runner', purpose: 'answer', inputTokens: 2000, outputTokens: 300, neurons: 0, at: NOW });
    // 8일 전은 창 밖
    await d.usage.record({ ...base, provider: 'workers-ai', purpose: 'classify', inputTokens: 1, outputTokens: 1, neurons: 1, at: NOW - 8 * DAY });

    // 실제 경로: 저장 2건, 같은 파일 다시 저장 1번, 검색 2번
    await createItem(d, owner, { meta: meta('a', 'udp.txt'), chunks: [{ text: 'UDP 소켓', locator: {} }], storeOriginal: false });
    await createItem(d, owner, { meta: meta('b', 'tcp.txt'), chunks: [{ text: 'TCP 소켓', locator: {} }], storeOriginal: false });
    expect((await createItem(d, owner, { meta: meta('a', 'udp-copy.txt'), chunks: [{ text: 'UDP 소켓', locator: {} }], storeOriginal: false })).ok).toBe(true);
    await searchItems(d, owner, '소켓');
    await searchItems(d, owner, 'UDP 경계');
    await d.counters.add(utcDay(NOW), owner.id, { cacheHits: 1 });

    const r = await getUsage(d, owner);
    expect(r.days.map((x) => x.day)).toEqual(lastDays(NOW, 7));
    expect([r.from, r.to]).toEqual(['2026-11-18', '2026-11-24']);
    expect(r.days[0]).toMatchObject({ calls: 2, inputTokens: 1300, outputTokens: 100, neurons: 30.1 });
    expect(r.days[6]).toMatchObject({ calls: 2, inputTokens: 2900, outputTokens: 420, neurons: 0, saves: 2, searches: 2 });
    expect(r.days.slice(1, 6).every((x) => x.calls === 0)).toBe(true);
    expect(r.totals).toEqual({ calls: 4, inputTokens: 4200, outputTokens: 520, neurons: 30.1, saves: 2, searches: 2, dupSaves: 1, cacheHits: 1 });
    expect(r.providers).toEqual([
      { provider: 'runner', calls: 2, inputTokens: 2900, outputTokens: 420, neurons: 0 },
      { provider: 'workers-ai', calls: 2, inputTokens: 1300, outputTokens: 100, neurons: 30.1 },
    ]);
    expect(r.purposes.map((p) => [p.purpose, p.calls])).toEqual([['classify', 2], ['answer', 1], ['embed', 1]]);
    // 저장 1건당: 분류·임베딩 3번 / 저장 2건 = 1.5번, (800+100+500+900+120)/2 = 1210 토큰
    expect(r.perSave).toEqual({ calls: 1.5, tokens: 1210 });
    expect(r.perSearchLlmCalls).toBe(0);
    expect([r.items, r.bytes]).toEqual([2, 200]);
  });
  it('남의 사용량은 섞이지 않고, 기록이 없으면 평균은 비어 있다', async () => {
    const d = setup();
    await d.usage.record({ userId: member.id, provider: 'workers-ai', model: 'm', purpose: 'classify', inputTokens: 5, outputTokens: 5, neurons: 5, ms: 1, at: NOW });
    const r = await getUsage(d, owner, { days: 3 });
    expect(r.days).toHaveLength(3);
    expect(r.totals.calls).toBe(0);
    expect([r.perSave, r.perSearchLlmCalls]).toEqual([null, null]);
    expect((await getUsage(d, owner, { days: 999 })).days).toHaveLength(31);
  });
  it('관리자 회원 표: 자료 수·용량·오늘 AI 호출', async () => {
    const d = setup();
    await d.users.create(owner);
    await d.users.create(member);
    await createItem(d, member, { meta: meta('c', 'm.txt'), chunks: [{ text: '메모', locator: {} }], storeOriginal: false });
    await d.counters.add(utcDay(NOW), member.id, { aiCalls: 4 });
    await d.counters.add(utcDay(NOW - DAY), member.id, { aiCalls: 9 });
    const m = await memberUsage(d);
    expect(m.get(member.id)).toEqual({ items: 1, bytes: 100, storageCap: 20 * 1024 * 1024, aiCallsToday: 4, aiCallsCap: 30 });
    expect(m.get(owner.id)).toMatchObject({ items: 0, aiCallsToday: 0, aiCallsCap: null });
  });
});

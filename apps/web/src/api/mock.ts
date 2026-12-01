import type { CommentDto, AnswerDto, GuestItemDto, ShareDto, UniverseDto, CategoryNodeDto, AiModeDto, JobDto, UsageSummaryDto, UsageReportDto, ExportManifestDto, AdminSettingsDto, InviteDto, ItemDto, MemberDto, PublicUserDto, SearchResponse } from '@dmi/api-contract';
import { cosine, getUsage, utcDay, getUniverse, hashUnit, highlight, keywordScoreText, nearNeighbours, parseQuery, plainForSnippet, quantize, spherePoint, UNIVERSE } from '@dmi/core';
import type { CategoryId, DailyField, ItemId, Layout, UniverseDeps, UsageDeps, UsageRow, UserId } from '@dmi/core';
import type { ApiClient } from './client';
import { readBytes } from '../features/ingest/extract';
import { ApiError } from './client';
import type { CareerApi } from './client';
import { mockCareer } from './mock-career';
import type { CareerDeps, User } from '@dmi/core';

/** 화면 테스트와 서버 없는 시연용 가짜 API. 실제 API와 같은 오류 코드를 낸다 */
export function mockApiClient(opts: { signedIn?: boolean; delayMs?: number; processMs?: number; career?: CareerDeps } = {}): ApiClient & { users: (PublicUserDto & { password: string })[]; _items: unknown[]; seedUniverse(n: number): void } {
  const users: (PublicUserDto & { password: string })[] = [
    { id: 'u_owner', email: 'doyun@hoseo.ac.kr', displayName: '오도윤', role: 'owner', locale: 'ko', createdAt: Date.UTC(2026, 10, 1), password: 'password1' },
  ];
  const invites = new Map([['HOSEO-7K2F', false]]);
  const inviteRows: InviteDto[] = [{ code: 'HOSEO-7K2F', createdAt: Date.UTC(2026, 10, 20), expiresAt: Date.UTC(2026, 10, 27), usedAt: null, state: 'open', usedByEmail: null }];
  const status = new Map<string, MemberDto['status']>();
  let settings: AdminSettingsDto = { signupOpen: true, aiEnabled: true };
  let aiMode: AiModeDto = 'auto';
  const cats: { id: string; name: string; parentId: string | null; color: string }[] = [];
  const items: (ItemDto & { owner: string; sha256: string; readyAt: number; chunks: { text: string; locator: Record<string, unknown> }[]; file?: Blob })[] = [];
  const me = () => { if (!current) throw new ApiError('UNAUTHENTICATED', {}, 401); return current; };
  /** 가짜 처리: processMs가 지나면 분류가 끝난 것으로 */
  const view = (i: (typeof items)[number]): ItemDto => {
    const { owner: _o, sha256: _s, readyAt, chunks: _c, file: _f, ...dto } = i;
    if (dto.status === 'processing' && Date.now() >= readyAt) {
      Object.assign(i, { status: 'ready', summaryShort: `${dto.title}의 요약`, tags: ['예시'], aiProvider: 'fake' });
      return view(i);
    }
    return dto;
  };
  const owner = () => { const u = users.find((x) => x.id === current); if (!u) throw new ApiError('UNAUTHENTICATED', {}, 401); if (u.role !== 'owner') throw new ApiError('FORBIDDEN', {}, 403); };
  let current: string | null = opts.signedIn ? 'u_owner' : null;
  // 취업 준비: 저장소를 받으면 서버와 같은 core 규칙으로, 없으면 빈 화면
  const career = opts.career ? mockCareer(opts.career, () => { const u = users.find((x) => x.id === me())!; return { ...u, status: 'active' } as unknown as User; }) : null;
  const wait = () => new Promise((r) => setTimeout(r, opts.delayMs ?? 0));
  // ── 지식 우주 가짜 데이터: 글자 3개 해시 벡터로 실제와 같은 core 배치 규칙을 돌린다 ──
  const comments: { id: string; itemId: string; authorKind: CommentDto['authorKind']; authorName: string; authorId: string | null; body: string; createdAt: number }[] = [];
  const commentView = (c: (typeof comments)[number], me: string | null): CommentDto => ({ id: c.id, authorKind: c.authorKind, authorName: c.authorName, body: c.body, createdAt: c.createdAt, mine: !!me && c.authorId === me });
  // 사용량: 서버와 같은 getUsage로 계산한다 (ai_usage 한 줄씩 + 하루 합계)
  const ledger: (UsageRow & { userId: string })[] = [];
  const daily = new Map<string, Record<DailyField, number>>();
  const bump = (u: string, inc: Partial<Record<DailyField, number>>, at = Date.now()) => {
    const k = `${utcDay(at)}|${u}`;
    const r = daily.get(k) ?? { neurons: 0, aiCalls: 0, kvWrites: 0, uploads: 0, dupSaves: 0, cacheHits: 0, searches: 0 };
    for (const [f, v] of Object.entries(inc) as [DailyField, number][]) r[f] += v;
    daily.set(k, r);
  };
  const logAi = (u: string, provider: string, purpose: string, inputTokens: number, outputTokens: number, neurons: number, at = Date.now()) => {
    ledger.push({ userId: u, day: utcDay(at), provider, purpose, calls: 1, inputTokens, outputTokens, neurons });
    if (purpose !== 'embed') bump(u, { aiCalls: 1, neurons }, at);
  };
  const inboxEntries: { itemId: string; shareId: string; guestName: string; note: string; filePending: boolean; createdAt: number }[] = [];
  const answers = new Map<string, Extract<AnswerDto, { status: 'done' }>>();
  const answerJobs = new Map<string, { at: number; result: Extract<AnswerDto, { status: 'done' }> }>();
  const shares: (ShareDto & { owner: string; token: string; members: string[] })[] = [];
  const shareDto = ({ owner: _o, token: _t, members: _m, ...s }: (typeof shares)[number]): ShareDto => ({ ...s, state: s.revokedAt ? 'revoked' : s.expiresAt !== null && s.expiresAt <= Date.now() ? 'expired' : 'active' });
  /** 공유 범위 안 항목 (실제 서버의 resolveShare + inShare와 같은 규칙) */
  const sharedItems = async (token: string) => {
    const head = await api.shares.open(token);
    void head;
    const s = shares.find((x) => x.token === token)!;
    const ids = s.scope === 'category' ? [s.targetId, ...cats.filter((c) => c.parentId === s.targetId).map((c) => c.id)] : [];
    return items.filter((i) => i.owner === s.owner && !i.trashedAt && i.status !== 'inbox' && (s.scope === 'item' ? i.id === s.targetId : !!i.categoryId && ids.includes(i.categoryId))).sort((a, b) => b.createdAt - a.createdAt);
  };
  const guest = (i: (typeof items)[number]): GuestItemDto => {
    const c = cats.find((x) => x.id === i.categoryId);
    return { id: i.id, kind: i.kind, title: i.title, fileName: i.fileName, mime: i.mime, size: i.size, summaryShort: view(i).summaryShort, summaryLong: i.summaryLong, docType: i.docType, tags: i.tags, docDate: i.docDate, createdAt: i.createdAt, hasFile: !!i.file, sourceUrl: i.sourceUrl, categoryName: c?.name ?? null, categoryColor: c?.color ?? null };
  };
  const layouts = new Map<string, Layout>();
  const fileUrls = new Map<string, string>();
  const mockSettings = new Map<string, string>();
  const vecCache = new Map<string, Float32Array>();
  const vecOf = (i: (typeof items)[number]) => {
    let v = vecCache.get(i.id);
    if (!v) { v = mockVector(`${i.title} ${i.chunks.map((c) => c.text).join(' ')}`); vecCache.set(i.id, v); }
    return v;
  };
  /** 아직 자리가 없는 항목을 실제 서버처럼 비슷한 5개 평균 근처에 놓는다 (같은 카테고리 우선) */
  const layOut = (u: string) => {
    const live = items.filter((i) => i.owner === u && !i.trashedAt && i.status !== 'inbox' && view(i).status !== 'failed').sort((a, b) => a.createdAt - b.createdAt);
    const catIndex = new Map(cats.filter((c) => !c.parentId).map((c, k) => [c.id, k]));
    const root = (id: string | null) => { const c = cats.find((x) => x.id === id); return c?.parentId ?? c?.id ?? null; };
    for (const i of live) {
      if (layouts.has(i.id)) continue;
      const placed = live.filter((o) => o.id !== i.id && layouts.has(o.id) && root(o.categoryId) === root(i.categoryId)).slice(-200);
      const near = placed.map((o) => ({ o, s: cosine(vecOf(i), vecOf(o)) })).sort((a, b) => b.s - a.s).slice(0, UNIVERSE.neighbours);
      if (near.length) { layouts.set(i.id, nearNeighbours(i.id, near.map((n) => layouts.get(n.o.id)!))); continue; }
      const k = root(i.categoryId) ? (catIndex.get(root(i.categoryId)!) ?? 0) + 1 : 0;
      const c = spherePoint(k, Math.max(8, catIndex.size + 1), UNIVERSE.radius * 0.6);
      const [a = 0, b = 0, d = 0] = hashUnit(i.id, 3);
      layouts.set(i.id, { x: c.x + (a - 0.5) * 16, y: c.y + (b - 0.5) * 16, z: c.z + (d - 0.5) * 16, x2: c.x * 1.1 + (a - 0.5) * 16, y2: c.z * 1.1 + (b - 0.5) * 16 });
    }
    return live;
  };
  /** 해시 벡터는 실제 임베딩보다 유사도가 낮게 나와 0.6 + 0.4×코사인으로 늘려 연결선 규칙(0.75)을 그대로 쓴다.
   *  후보는 같은 성단에서 저장 순서가 가까운 60개만 (가짜 데이터 수천 개에서도 빠르게) */
  const mockLinks = (live: (typeof items)) => {
    const root = (id: string | null) => { const c = cats.find((x) => x.id === id); return c?.parentId ?? c?.id ?? null; };
    const groups = new Map<string | null, typeof items>();
    for (const i of live) { const k = root(i.categoryId); const g = groups.get(k) ?? []; g.push(i); groups.set(k, g); }
    return [...groups.values()].flatMap((g) => g.flatMap((i, k) => g.slice(Math.max(0, k - 30), k + 31).filter((o) => o.id !== i.id)
      .map((o) => ({ itemId: i.id as ItemId, otherId: o.id as ItemId, score: 0.6 + 0.4 * cosine(vecOf(i), vecOf(o)) }))
      .sort((a, b) => b.score - a.score).slice(0, UNIVERSE.linkTop)));
  };
  const pub = ({ password: _p, ...u }: PublicUserDto & { password: string }): PublicUserDto => u;
  const api: ReturnType<typeof mockApiClient> = {
    users,
    /** 화면 E2E가 저장된 조각을 들여다보는 용도 */
    _items: items,
    /** 시연·성능 측정용: 분류가 끝난 가짜 자료 n개를 한 번에 (지식 우주 5,000개 측정) */
    seedUniverse(n: number) {
      const topics: [string, string[]][] = [
        ['네트워크', ['소켓', 'TCP', 'UDP', '라우팅', '패킷', '포트']], ['운영체제', ['프로세스', '스레드', '스케줄링', '메모리', '파이프']],
        ['데이터베이스', ['SQL', '정규화', '인덱스', '트랜잭션', '조인']], ['기계학습', ['회귀', '분류', '경사하강', '과적합', '신경망']],
        ['소프트웨어공학', ['요구사항', 'UML', '테스트', '애자일', '설계']], ['수학', ['미분', '적분', '행렬', '확률', '증명']],
        ['요리', ['파스타', '김치찌개', '레시피', '소스', '굽기']], ['여행', ['일정', '숙소', '항공권', '지도', '맛집']],
        ['영수증', ['카드', '결제', '금액', '부가세', '가맹점']], ['공지', ['일정', '학과', '제출', '마감', '안내']],
        ['취업', ['자기소개서', '면접', '포트폴리오', '공고', '인턴']], ['교양', ['역사', '철학', '인물', '사건', '연도']],
      ];
      const u = current ?? 'u_owner';
      for (const [name] of topics) if (!cats.some((c) => c.name === name)) cats.push({ id: `cat_${cats.length + 1}`, name, parentId: null, color: ['#3B5590', '#0E5E59', '#9A5B13', '#7A3E8E', '#2F6F3E', '#A33A3A', '#B07A1E', '#2C6E8F', '#5A5A5A', '#8C4A2F', '#3D7A75', '#6B4FA0'][cats.length % 12]! });
      let seed = items.length * 7919 + 1;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let k = 0; k < n; k++) {
        const [name, words] = topics[Math.floor(rnd() * topics.length)]!;
        const w = Array.from({ length: 4 }, () => words[Math.floor(rnd() * words.length)]!);
        const id = `it_seed_${items.length + 1}`;
        const at = Date.now() - Math.floor(rnd() * 60) * 86_400_000;
        const text = `${name} ${w.join(' ')} 정리 노트 ${k}`;
        items.push({
          id, owner: u, sha256: id.padEnd(64, '0'), readyAt: 0, chunks: [{ text: text.repeat(1 + Math.floor(rnd() * 20)), locator: {} }],
          kind: 'text', title: `${w[0]} ${w[1]} ${name} 자료 ${k + 1}`, fileName: `${id}.txt`, mime: 'text/plain', size: text.length, status: 'ready',
          summaryShort: `${name}: ${w.join(', ')}에 관한 자료`, summaryLong: '', docType: '노트', categoryId: cats.find((c) => c.name === name)!.id, tags: w.slice(0, 2), docDate: null, entities: [], memo: '',
          sourceUrl: null, hasFile: false, aiProvider: 'fake', createdAt: at, updatedAt: at, trashedAt: null,
        } as (typeof items)[number]);
      }
    },
    async me() { await wait(); const u = users.find((x) => x.id === current); return u ? pub(u) : null; },
    async login(email, password) {
      await wait();
      const u = users.find((x) => x.email === email.trim().toLowerCase());
      if (!u || u.password !== password) throw new ApiError('INVALID_CREDENTIALS', {}, 401);
      if (status.get(u.id) === 'suspended') throw new ApiError('ACCOUNT_SUSPENDED', {}, 403);
      current = u.id;
      return pub(u);
    },
    async signup(b) {
      await wait();
      const code = b.code.trim().toUpperCase();
      if (!settings.signupOpen) throw new ApiError('SIGNUP_CLOSED', {}, 403);
      if (!invites.has(code)) throw new ApiError('INVITE_INVALID', {}, 404);
      if (invites.get(code)) throw new ApiError('INVITE_USED', {}, 409);
      if (b.password.length < 8) throw new ApiError('WEAK_PASSWORD', { min: 8 }, 400);
      const email = b.email.trim().toLowerCase();
      if (users.some((u) => u.email === email)) throw new ApiError('EMAIL_TAKEN', {}, 409);
      invites.set(code, true);
      const row = inviteRows.find((r) => r.code === code);
      if (row) Object.assign(row, { state: 'used', usedAt: Date.now(), usedByEmail: email });
      const u = { id: `u_${users.length + 1}`, email, displayName: b.displayName || email.split('@')[0]!, role: 'member' as const, locale: b.locale ?? 'ko', createdAt: Date.now(), password: b.password };
      users.push(u);
      current = u.id;
      return pub(u);
    },
    async logout() { await wait(); current = null; },
    async changePassword(cur, next) {
      await wait();
      const u = users.find((x) => x.id === me())!;
      if (u.password !== cur) throw new ApiError('WRONG_PASSWORD', {}, 403);
      if (next.length < 8) throw new ApiError('WEAK_PASSWORD', { min: 8 }, 400);
      u.password = next;
    },
    async deleteAccount(b) {
      await wait();
      const id = me();
      const u = users.find((x) => x.id === id)!;
      if (u.role === 'owner') throw new ApiError('OWNER_CANNOT_LEAVE', {}, 403);
      if (b.email.trim().toLowerCase() !== u.email.toLowerCase()) throw new ApiError('VALIDATION', { field: 'email' }, 400);
      if (b.password !== u.password) throw new ApiError('WRONG_PASSWORD', {}, 403);
      users.splice(users.indexOf(u), 1);
      for (let i = items.length - 1; i >= 0; i--) if (items[i]!.owner === id) items.splice(i, 1);
      for (let i = shares.length - 1; i >= 0; i--) if (shares[i]!.owner === id) shares.splice(i, 1);
      for (const s of shares) s.members = s.members.filter((m) => m !== id);
      for (let i = comments.length - 1; i >= 0; i--) if (comments[i]!.authorId === id) comments.splice(i, 1);
      current = null;
      return { finished: true };
    },
    async patchMe(b) {
      await wait();
      const u = users.find((x) => x.id === current);
      if (!u) throw new ApiError('UNAUTHENTICATED', {}, 401);
      Object.assign(u, Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)));
      return pub(u);
    },
    items: {
      async precheck(a) { await wait(); const u = me(); const d = items.find((i) => i.owner === u && i.sha256 === a.sha256); return { duplicate: d ? view(d) : null, error: null }; },
      async create(a) {
        await wait();
        const u = me();
        const d = items.find((i) => i.owner === u && i.sha256 === a.meta.sha256);
        if (d) { bump(u, { dupSaves: 1 }); return { item: view(d), duplicate: true, needsFile: false }; }
        if (a.storeOriginal && a.meta.size > 25 * 1024 * 1024) throw new ApiError('FILE_TOO_LARGE', { limit: 25 * 1024 * 1024 }, 413);
        const now = Date.now();
        const it = {
          id: `it_${items.length + 1}`, kind: a.meta.kind, title: a.meta.title || a.meta.fileName, fileName: a.meta.fileName, mime: a.meta.mime, size: a.meta.size,
          status: (a.meta.needsExtraction ? 'awaiting_extract' : 'processing') as ItemDto['status'], summaryShort: '', summaryLong: '', docType: '', categoryId: null, tags: [], docDate: null, entities: [], memo: '',
          sourceUrl: a.meta.sourceUrl ?? null, hasFile: a.storeOriginal, aiProvider: null, createdAt: now, updatedAt: now, trashedAt: null, owner: u, sha256: a.meta.sha256, readyAt: now + (opts.processMs ?? 4000), chunks: a.chunks.map((c) => ({ text: c.text, locator: { ...(c.locator ?? {}) } })),
        };
        if (a.restore) {
          // 복원: 내보낸 메타데이터 그대로, AI 요약이 있으면 바로 정리 끝
          const r = a.restore;
          Object.assign(it, { title: r.title || it.title, summaryShort: r.summaryShort, summaryLong: r.summaryLong, docType: r.docType, tags: r.tags, docDate: r.docDate, entities: r.entities, memo: r.memo, aiProvider: r.aiProvider, createdAt: Math.min(r.createdAt, now) });
          if (r.aiProvider || r.summaryShort) it.status = 'ready';
        }
        items.push(it);
        if (a.restore?.category.length) await api.items.update(it.id, { newCategory: a.restore.category.slice(0, 2).join('/') });
        bump(u, { uploads: 1 });
        await career?.added({ id: it.id, title: it.title, fileName: it.fileName, createdAt: it.createdAt, chunks: it.chunks.map((c) => c.text), purpose: a.purpose });
        const own = users.find((x) => x.id === u)?.role === 'owner' && aiMode !== 'workers-ai';
        if (aiMode !== 'off') logAi(u, own ? 'runner' : 'workers-ai', 'classify', 900, 120, own ? 0 : 33.4);
        logAi(u, 'workers-ai', 'embed', 40 * Math.max(1, a.chunks.length), 0, 0.1);
        return { item: view(it), duplicate: false, needsFile: a.storeOriginal };
      },
      async appendChunks(id, _start, cs) { await wait(); me(); items.find((i) => i.id === id)?.chunks.push(...cs.map((c) => ({ text: c.text, locator: { ...(c.locator ?? {}) } }))); await career?.appended(id, cs.map((c) => c.text)); },
      async uploadFile(id, file) { await wait(); me(); const it = items.find((i) => i.id === id); if (it) it.file = file; },
      async list(q = {}) { await wait(); const u = me(); return { items: items.filter((i) => i.owner === u && !i.trashedAt && i.status !== 'inbox').sort((a, b) => b.createdAt - a.createdAt).slice(0, q.limit ?? 30).map(view), nextCursor: null }; },
      async comments(id) { await wait(); const u = me(); if (!items.some((i) => i.id === id && i.owner === u)) throw new ApiError('not_found', {}, 404); return comments.filter((c) => c.itemId === id).map((c) => commentView(c, u)); },
      async addComment(id, body) {
        await wait(); const u = me();
        if (!items.some((i) => i.id === id && i.owner === u)) throw new ApiError('not_found', {}, 404);
        const text = body.trim().slice(0, 1000);
        if (!text) throw new ApiError('VALIDATION', { field: 'body' }, 400);
        const who = users.find((x) => x.id === u)!;
        const c = { id: `cm_${comments.length + 1}`, itemId: id, authorKind: who.role === 'owner' ? 'owner' as const : 'member' as const, authorName: who.displayName, authorId: u, body: text, createdAt: Date.now() };
        comments.push(c);
        return commentView(c, u);
      },
      async deleteComment(id, cid) { await wait(); const u = me(); const k = comments.findIndex((c) => c.id === cid && c.itemId === id && items.some((i) => i.id === id && i.owner === u)); if (k < 0) throw new ApiError('not_found', {}, 404); comments.splice(k, 1); },
      async chunks(id) { await wait(); const u = me(); const i = items.find((x) => x.id === id && x.owner === u); if (!i) throw new ApiError('not_found', {}, 404); return i.chunks.map((c, k) => ({ id: `${id}:${k}`, ord: k, text: c.text, locator: c.locator as Record<string, string | number> })); },
      async related(id) {
        await wait(); const u = me();
        const base = items.find((x) => x.id === id && x.owner === u);
        if (!base) return [];
        const words = base.title.split(/\s+/u).concat(base.chunks.map((c) => c.text).join(' ').split(/\s+/u).slice(0, 30));
        return items.filter((x) => x.owner === u && x.id !== id && !x.trashedAt).map((x) => ({ item: view(x), score: keywordScoreText(x.chunks.map((c) => c.text).join(' '), words) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);
      },
      async update(id, p) {
        await wait(); const u = me();
        const i = items.find((x) => x.id === id && x.owner === u);
        if (!i) throw new ApiError('not_found', {}, 404);
        if (p.title !== undefined) { i.title = p.title.trim(); (i as { edited?: boolean }).edited = true; }
        if (p.categoryId !== undefined || p.newCategory) (i as { edited?: boolean }).edited = true;
        if (p.tags !== undefined) i.tags = [...new Set(p.tags.map((t) => t.replace(/^#/u, '').trim()).filter(Boolean))];
        if (p.memo !== undefined) i.memo = p.memo;
        if (p.categoryId !== undefined) i.categoryId = p.categoryId;
        if (p.newCategory) {
          // "부모/자식"은 두 단계로, 같은 이름이 있으면 그것을 쓴다
          let parentId: string | null = null;
          for (const name of p.newCategory.split('/').map((x) => x.trim()).filter(Boolean).slice(0, 2)) {
            let c = cats.find((x) => x.name === name && x.parentId === parentId);
            if (!c) { c = { id: `cat_${cats.length + 1}`, name, parentId, color: '#3B5590' }; cats.push(c); }
            parentId = c.id;
          }
          i.categoryId = parentId;
        }
        return view(i);
      },
      async trash(id) { await wait(); const i = items.find((x) => x.id === id && x.owner === me()); if (i) { i.trashedAt = Date.now(); await career?.trashed(id, i.trashedAt); } },
      async restore(id) { await wait(); const i = items.find((x) => x.id === id && x.owner === me()); if (i) { i.trashedAt = null; await career?.trashed(id, null); } },
      async purge(id) { await wait(); const k = items.findIndex((x) => x.id === id && x.owner === me()); if (k >= 0) { items.splice(k, 1); await career?.purged(id); } },
      async listTrash() { await wait(); const u = me(); return items.filter((i) => i.owner === u && i.trashedAt).map(view); },
      fileUrl(id) { const f = items.find((x) => x.id === id)?.file; return f ? URL.createObjectURL(f) : ''; },
      async fileBytes(id) {
        await wait(); const u = me();
        const f = items.find((x) => x.id === id && x.owner === u)?.file;
        if (!f) throw new ApiError('not_found', {}, 404);
        return new Uint8Array(await readBytes(f));
      },
      async get(id) { await wait(); const u = me(); const i = items.find((x) => x.id === id && x.owner === u); if (!i) throw new ApiError('not_found', {}, 404); return view(i); },
    },
    /** 가짜 검색: core의 검색어 해석·형광펜을 그대로 쓰고 점수는 낱말 일치로 */
    inbox: {
      async list() {
        await wait(); const u = me();
        return inboxEntries.flatMap((e) => {
          const it = items.find((i) => i.id === e.itemId && i.owner === u && i.status === 'inbox');
          const s = shares.find((x) => x.id === e.shareId);
          return it ? [{ item: view(it), guestName: e.guestName, note: e.note, shareTitle: s?.targetName ?? null, filePending: e.filePending, createdAt: e.createdAt }] : [];
        });
      },
      async approve(id) {
        await wait(); const u = me();
        const it = items.find((i) => i.id === id && i.owner === u && i.status === 'inbox');
        if (!it) throw new ApiError('not_found', {}, 404);
        Object.assign(it, { status: 'processing', readyAt: Date.now() + (opts.processMs ?? 4000) });
        inboxEntries.splice(inboxEntries.findIndex((e) => e.itemId === id), 1);
      },
      async reject(id) {
        await wait(); const u = me();
        const k = items.findIndex((i) => i.id === id && i.owner === u && i.status === 'inbox');
        if (k < 0) throw new ApiError('not_found', {}, 404);
        items.splice(k, 1);
        inboxEntries.splice(inboxEntries.findIndex((e) => e.itemId === id), 1);
      },
    },
    async reclassify(ids) {
      await wait(); const u = me();
      if (!ids.length || ids.length > 100) throw new ApiError('VALIDATION', { field: 'ids' }, 400);
      let queued = 0;
      for (const id of new Set(ids)) {
        const i = items.find((x) => x.id === id && x.owner === u && !x.trashedAt);
        if (!i || view(i).status !== 'ready') continue;
        // 가짜 처리: 잠깐 '처리 중'이었다가 다시 준비됨
        i.readyAt = Date.now() + (opts.processMs ?? 4000);
        queued++;
      }
      return { queued, skipped: new Set(ids).size - queued };
    },
    async answer(b) {
      await wait(); const u = me();
      const res = await api.search({ q: b.q, kind: b.kind, from: b.from, to: b.to, category: b.category, tag: b.tag });
      const hits = res.results.filter((h) => h.evidence).slice(0, 3);
      if (!hits.length) return { status: 'no_sources', sources: [] };
      const sources = hits.map((h, i) => ({ n: i + 1, chunkId: h.evidence!.chunkId, itemId: h.item.id, title: h.item.title, locator: h.evidence!.locator, snippet: h.evidence!.snippet.slice(0, 160) }));
      const key = `${b.q.replace(/[\s?？!.]+/gu, ' ').trim()}|${sources.map((s) => s.chunkId).join(',')}`;
      const text = (lang: string) => (lang === 'en' ? `Based on ${hits.length} saved files: ` : `저장한 자료 ${hits.length}건을 근거로 정리했어요. `) + hits.map((h, i) => `${h.evidence!.snippet.replace(/^… |…$/gu, '').slice(0, 90).replace(/[.。]?\s*$/u, '')} [${i + 1}]`).join('. ') + '.';
      const owner = users.find((x) => x.id === u)?.role === 'owner';
      const hit = answers.get(key);
      if (hit) { bump(u, { cacheHits: 1 }); return { ...hit, sources, cached: true }; }
      const done = { status: 'done' as const, answer: text(b.locale ?? users.find((x) => x.id === u)!.locale), citations: sources.map((s) => s.n), sources, provider: owner && b.prefer !== 'workers-ai' ? 'runner' : 'workers-ai', model: owner && b.prefer !== 'workers-ai' ? 'claude-sonnet' : '@cf/qwen/qwen3-30b-a3b-fp8', cached: false, inputTokens: 1240, outputTokens: 180 };
      answers.set(key, done);
      logAi(u, done.provider, 'answer', done.inputTokens, done.outputTokens, done.provider === 'runner' ? 0 : 52.6);
      // 소유자는 구독 러너에 맡겨진 것처럼 잠깐 기다리게 (화면의 기다림 상태를 보이려고)
      if (owner && b.prefer !== 'workers-ai') { const id = `ans_${answerJobs.size + 1}`; answerJobs.set(id, { at: Date.now() + (opts.processMs === 0 ? 0 : 1200), result: done }); return { status: 'pending', jobId: id, sources }; }
      return done;
    },
    async answerJob(id) {
      await wait(); me();
      const j = answerJobs.get(id);
      if (!j) throw new ApiError('not_found', {}, 404);
      if (Date.now() < j.at) return { status: 'pending' };
      const { sources: _s, ...rest } = j.result;
      return rest;
    },
    async search(q): Promise<SearchResponse> {
      await wait();
      const u = me();
      bump(u, { searches: 1 });
      const t0 = Date.now();
      const p = parseQuery(q.q, { locale: users.find((x) => x.id === u)?.locale ?? 'ko', now: Date.now() });
      const kinds = q.kind ? q.kind.split(',') : p.kinds;
      const from = q.from ?? p.from, to = q.to ?? p.to;
      const results = items.filter((i) => i.owner === u && !i.trashedAt && i.status !== 'inbox' && (!kinds?.length || kinds.includes(i.kind)) && (from === undefined || i.createdAt >= from) && (to === undefined || i.createdAt <= to))
        .map((i) => {
          const best = i.chunks.map((c, k) => ({ c, k, s: keywordScoreText(c.text, p.words) })).sort((a, b) => b.s - a.s)[0];
          const title = keywordScoreText(`${i.title} ${i.tags.join(' ')}`, p.words);
          return { i, best, s: (best?.s ?? 0) + title * 1.2 };
        })
        .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 20)
        .map(({ i, best, s }) => ({
          item: view(i), score: s, matched: best && best.s ? { keyword: 1 } : { title: 1 },
          evidence: best ? { chunkId: `${i.id}:${best.k}`, locator: best.c.locator as Record<string, never>, ...highlight(plainForSnippet(best.c.text), p.words, 180) } : null,
        }));
      return { parsed: { words: p.words, semantic: p.semantic, from: p.from, to: p.to, kinds: p.kinds }, results, semantic: 'used', tookMs: Date.now() - t0 };
    },
    async categories() { await wait(); const u = me(); return cats.map((c) => ({ ...c, count: items.filter((i) => i.owner === u && !i.trashedAt && i.status !== 'inbox' && i.categoryId === c.id).length })); },
    async categoryTree() {
      await wait(); const u = me();
      const live = items.filter((i) => i.owner === u && !i.trashedAt && i.status !== 'inbox');
      const node = (c: (typeof cats)[number]): CategoryNodeDto => {
        const children = cats.filter((x) => x.parentId === c.id).map(node);
        const count = live.filter((i) => i.categoryId === c.id).length;
        return { id: c.id, name: c.name, color: c.color, count, total: count + children.reduce((s, x) => s + x.total, 0), children };
      };
      return { tree: cats.filter((c) => !c.parentId).map(node), uncategorized: live.filter((i) => !i.categoryId).length, all: live.length };
    },
    async renameCategory(id, name) { await wait(); me(); const c = cats.find((x) => x.id === id); if (c) c.name = name; },
    async mergeCategory(id, into) { await wait(); const u = me(); let moved = 0; for (const i of items) if (i.owner === u && i.categoryId === id) { i.categoryId = into; moved++; } cats.splice(cats.findIndex((c) => c.id === id), 1); return { moved }; },
    async library(q) {
      await wait(); const u = me();
      const ids = q.category && q.category !== 'none' ? cats.filter((c) => c.id === q.category || c.parentId === q.category).map((c) => c.id) : null;
      const all = items.filter((i) => i.owner === u && !i.trashedAt && i.status !== 'inbox' && (q.category === 'none' ? !i.categoryId : !ids || (i.categoryId && ids.includes(i.categoryId)))).sort((a, b) => b.createdAt - a.createdAt);
      const start = Number(q.cursor ?? 0);
      const limit = q.limit ?? 40;
      return { items: all.slice(start, start + limit).map(view), nextCursor: start + limit < all.length ? String(start + limit) : null };
    },
    async universe(q) {
      await wait(); const u = me();
      const live = layOut(u);
      const deps = {
        items: { universeRows: async () => live.map((i) => ({ id: i.id as ItemId, title: i.title, kind: i.kind, categoryId: i.categoryId as CategoryId | null, textLength: i.chunks.reduce((s, c) => s + c.text.length, 0), createdAt: i.createdAt, layout: layouts.get(i.id) ?? null })) },
        categories: { list: async () => cats.map((c) => ({ ...c, id: c.id as CategoryId, parentId: c.parentId as CategoryId | null, userId: u as UserId, createdAt: 0 })) },
        links: { list: async () => mockLinks(live) },
        settings: { get: async (k: string) => mockSettings.get(k) ?? null, set: async (k: string, v: string) => { mockSettings.set(k, v); } },
        clock: { now: () => Date.now() },
      } as unknown as UniverseDeps;
      const v = await getUniverse(deps, { id: u } as never, q.level === 'cluster' ? { level: 'cluster', clusterId: q.id } : { level: q.level });
      if (!v) throw new ApiError('not_found', {}, 404);
      return v as UniverseDto;
    },
    async saveLayout(b) {
      await wait(); const u = me();
      let saved = 0;
      for (const l of b.layouts) if (items.some((i) => i.id === l.id && i.owner === u)) { layouts.set(l.id, { ...l.layout }); saved++; }
      if (saved) mockSettings.set(`universe_layout:${u}`, JSON.stringify({ basedOn: b.basedOn, method: b.method, at: Date.now() }));
      return { saved };
    },
    async universeVectors(q) {
      await wait(); const u = me();
      const live = layOut(u).sort((a, b) => a.createdAt - b.createdAt);
      const start = q.cursor ?? 0, limit = Math.min(q.limit ?? 200, 400);
      const page = live.slice(start, start + limit);
      const b64 = (x: Int8Array) => btoa(String.fromCharCode(...new Uint8Array(x.buffer)));
      return { dim: MOCK_DIM, nextCursor: start + limit < live.length ? start + limit : null, items: page.map((i) => ({ id: i.id, layout: layouts.get(i.id) ?? null, q8: b64(quantize(vecOf(i))) })) };
    },
    shares: {
      async create(b) {
        await wait(); const u = me();
        const target = b.scope === 'item' ? items.find((i) => i.id === b.targetId && i.owner === u && !i.trashedAt && i.status !== 'inbox') : cats.find((c) => c.id === b.targetId);
        if (!target) throw new ApiError('not_found', {}, 404);
        if (shares.filter((s) => s.owner === u && s.state === 'active').length >= 50) throw new ApiError('SHARE_LIMIT', { limit: 50 }, 429);
        const recipients: ShareDto['recipients'] = [];
        if (b.access === 'members') {
          const emails = [...new Set((b.emails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean))];
          if (!emails.length) throw new ApiError('VALIDATION', { field: 'emails' }, 400);
          for (const e of emails) {
            const m = users.find((x) => x.email === e);
            if (!m || m.id === u || status.get(m.id) === 'suspended') throw new ApiError('SHARE_MEMBER_NOT_FOUND', { email: e }, 404);
            recipients.push({ email: m.email, displayName: m.displayName });
          }
        }
        const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
        const token = Array.from(crypto.getRandomValues(new Uint8Array(22)), (x) => A[x % 64]).join('');
        const now = Date.now();
        const s = { owner: u, token, members: recipients.map((r) => r.email), id: `sh_${shares.length + 1}`, path: `/s/${token}`, scope: b.scope, targetId: b.targetId, targetName: 'title' in target ? target.title : target.name, access: b.access, recipients, canUpload: !!b.canUpload && b.scope === 'category', expiresAt: b.expires === 'never' ? null : now + (b.expires === '7d' ? 7 : 30) * 86_400_000, createdAt: now, revokedAt: null, state: 'active' as const };
        shares.unshift(s);
        return shareDto(s);
      },
      async list() { await wait(); const u = me(); return shares.filter((s) => s.owner === u).map(shareDto); },
      async revoke(id) { await wait(); const u = me(); const s = shares.find((x) => x.id === id && x.owner === u); if (!s) throw new ApiError('not_found', {}, 404); if (!s.revokedAt) s.revokedAt = Date.now(); },
      async open(token) {
        await wait();
        const s = shares.find((x) => x.token === token);
        if (!s) throw new ApiError('not_found', {}, 404);
        const st = shareDto(s).state;
        if (st === 'revoked') throw new ApiError('SHARE_REVOKED', {}, 410);
        if (st === 'expired') throw new ApiError('SHARE_EXPIRED', {}, 410);
        const viewer = users.find((x) => x.id === current);
        if (s.access === 'members' && viewer?.id !== s.owner) {
          if (!viewer) throw new ApiError('SHARE_LOGIN_REQUIRED', {}, 401);
          if (!s.members.includes(viewer.email)) throw new ApiError('not_found', {}, 404);
        }
        const o = users.find((x) => x.id === s.owner)!;
        return { scope: s.scope, title: s.targetName ?? '', ownerName: o.displayName, access: s.access, expiresAt: s.expiresAt, canUpload: s.canUpload, isOwner: viewer?.id === s.owner };
      },
      async inbox(token, b) {
        await wait();
        const head = await api.shares.open(token);
        const s = shares.find((x) => x.token === token)!;
        if (!head.canUpload) throw new ApiError('INBOX_CLOSED', {}, 403);
        const n = inboxEntries.filter((e) => e.shareId === s.id && e.createdAt > Date.now() - 86_400_000).length;
        if (n >= 20) throw new ApiError('INBOX_DAILY_LIMIT', { limit: 20 }, 429);
        if (b.meta.size > 10 * 1024 * 1024) throw new ApiError('FILE_TOO_LARGE', { maxMB: 10 }, 413);
        if (items.some((i) => i.owner === s.owner && i.sha256 === b.meta.sha256)) return { itemId: null, needsFile: false };
        const now = Date.now();
        const id = `it_${items.length + 1}`;
        items.push({
          id, kind: b.meta.kind, title: b.meta.title?.trim() || b.meta.fileName, fileName: b.meta.fileName, mime: b.meta.mime, size: b.meta.size, status: 'inbox', summaryShort: '', summaryLong: '', docType: '',
          categoryId: s.targetId, tags: [], docDate: b.meta.docDate ?? null, entities: [], memo: '', sourceUrl: null, hasFile: b.storeOriginal, aiProvider: null, createdAt: now, updatedAt: now, trashedAt: null,
          owner: s.owner, sha256: b.meta.sha256, readyAt: Infinity, chunks: b.chunks.map((c) => ({ text: c.text, locator: { ...(c.locator ?? {}) } })),
        } as (typeof items)[number]);
        inboxEntries.unshift({ itemId: id, shareId: s.id, guestName: b.guestName, note: b.note ?? '', filePending: b.storeOriginal, createdAt: now });
        return { itemId: id, needsFile: b.storeOriginal };
      },
      async comments(token, id) {
        if (!(await sharedItems(token)).some((i) => i.id === id)) throw new ApiError('not_found', {}, 404);
        return comments.filter((c) => c.itemId === id).map((c) => commentView(c, current));
      },
      async addComment(token, id, b) {
        if (!(await sharedItems(token)).some((i) => i.id === id)) throw new ApiError('not_found', {}, 404);
        const text = b.body.trim().slice(0, 1000);
        const viewer = users.find((x) => x.id === current);
        const name = viewer?.displayName ?? (b.name ?? '').trim().slice(0, 40);
        if (!text) throw new ApiError('VALIDATION', { field: 'body' }, 400);
        if (!name) throw new ApiError('VALIDATION', { field: 'name' }, 400);
        const s = shares.find((x) => x.token === token)!;
        const c = { id: `cm_${comments.length + 1}`, itemId: id, authorKind: viewer?.id === s.owner ? 'owner' as const : viewer ? 'member' as const : 'guest' as const, authorName: name, authorId: viewer?.id ?? null, body: text, createdAt: Date.now() };
        comments.push(c);
        return commentView(c, current);
      },
      async inboxFile(token, id, file) {
        await wait();
        const e = inboxEntries.find((x) => x.itemId === id && shares.find((s) => s.id === x.shareId)?.token === token);
        const it = items.find((i) => i.id === id);
        if (!e || !it || !e.filePending) throw new ApiError('not_found', {}, 404);
        it.file = file; e.filePending = false;
      },
      async items(token, cursor) {
        const live = await sharedItems(token);
        const start = Number(cursor ?? 0);
        return { items: live.slice(start, start + 30).map(guest), nextCursor: start + 30 < live.length ? String(start + 30) : null };
      },
      async item(token, id) {
        const it = (await sharedItems(token)).find((i) => i.id === id);
        if (!it) throw new ApiError('not_found', {}, 404);
        return { item: guest(it), chunks: it.chunks.map((c, k) => ({ id: `${it.id}:${k}`, ord: k, text: c.text, locator: c.locator as Record<string, string | number> })) };
      },
      async search(token, q) {
        const live = await sharedItems(token);
        const p = parseQuery(q, { locale: 'ko', now: Date.now(), categories: [] });
        const results = live.map((i) => {
          const best = i.chunks.map((c, k) => ({ c, k, s: keywordScoreText(c.text, p.words) })).sort((a, b) => b.s - a.s)[0];
          const s = (best?.s ?? 0) + (p.words.some((w) => i.title.toLowerCase().includes(w.toLowerCase())) ? 1 : 0);
          return { i, best, s };
        }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 20)
          .map(({ i, best }) => ({ item: guest(i), evidence: best && best.s ? { chunkId: `${i.id}:${best.k}`, locator: best.c.locator as Record<string, never>, ...highlight(plainForSnippet(best.c.text), p.words, 180) } : null }));
        return { words: p.words, results };
      },
      fileUrl: (token, id) => { const it = items.find((i) => i.id === id); return it?.file ? (fileUrls.get(id) ?? (fileUrls.set(id, URL.createObjectURL(it.file)), fileUrls.get(id)!)) : `/api/s/${token}/items/${id}/file`; },
    },
    async usage(): Promise<UsageSummaryDto> {
      await wait();
      const u = me();
      const mine = items.filter((i) => i.owner === u);
      const owner = users.find((x) => x.id === u)?.role === 'owner';
      return { items: mine.length, bytes: mine.reduce((s, i) => s + i.size, 0), storageCap: (owner ? 600 : 20) * 1024 * 1024, vectors: mine.length * 3, vectorCap: owner ? 12000 : 300, aiCallsToday: 0, aiCallsCap: owner ? null : 30, serviceNeuronsToday: 0, neuronBudget: 9000, extraCostKrw: 0, aiMode, runnerOnline: false };
    },
    async exportManifest(): Promise<ExportManifestDto> {
      await wait(); const u = me();
      const who = users.find((x) => x.id === u)!;
      const list = await api.categories();
      const byId = new Map(list.map((c) => [c.id, c]));
      const pathTo = (id: string): string[] => { const c = byId.get(id); return c ? [...(c.parentId ? pathTo(c.parentId) : []), c.name] : []; };
      const flat = list.map((c) => ({ id: c.id, path: pathTo(c.id), color: c.color }));
      const pathOf = new Map(flat.map((c) => [c.id, c.path]));
      return {
        format: 'dropmyinfo-export', version: 1, exportedAt: Date.now(), owner: { displayName: who.displayName, locale: who.locale },
        categories: flat.map(({ path, color }) => ({ path, color })),
        items: items.filter((i) => i.owner === u && !i.trashedAt && i.status !== 'inbox').sort((a, b) => b.createdAt - a.createdAt).map((i) => {
          const v = view(i);
          return { id: i.id, title: v.title, fileName: i.fileName, mime: i.mime, size: i.size, sha256: i.sha256, kind: i.kind, hasFile: !!i.file, sourceUrl: i.sourceUrl,
            summaryShort: v.summaryShort, summaryLong: v.summaryLong, docType: v.docType, category: v.categoryId ? pathOf.get(v.categoryId) ?? [] : [], tags: v.tags, docDate: v.docDate,
            entities: v.entities, memo: v.memo, userEdited: {}, aiProvider: v.aiProvider, createdAt: i.createdAt, updatedAt: v.updatedAt };
        }),
      };
    },
    async usageReport(days = 7): Promise<UsageReportDto> {
      await wait();
      const u = me();
      const mine = items.filter((i) => i.owner === u);
      const deps = {
        clock: { now: () => Date.now() },
        items: {
          stats: async () => ({ count: mine.length, bytes: mine.reduce((s, i) => s + i.size, 0) }),
          correctionStats: async () => { const ai = mine.filter((i) => i.status === 'ready'); return { classified: ai.length, edited: ai.filter((i) => (i as { edited?: boolean }).edited).length }; },
        },
        usage: { range: async (_u: string, from: string, to: string) => ledger.filter((r) => r.userId === u && r.day >= from && r.day <= to) },
        counters: { range: async (_u: string, from: string, to: string) => [...daily.entries()].map(([k, v]) => { const [day, userId] = k.split('|') as [string, string]; return { day, userId, ...v }; }).filter((r) => r.userId === u && r.day >= from && r.day <= to) },
      } as unknown as UsageDeps;
      return getUsage(deps, users.find((x) => x.id === u) as never, { days });
    },
    async setAiMode(m) { await wait(); me(); aiMode = m; return m; },
    async jobs(): Promise<JobDto[]> { await wait(); const u = me(); return items.filter((i) => i.owner === u).slice(-10).reverse().map((i) => ({ id: `${i.id}:classify:0`, kind: 'classify', status: view(i).status === 'ready' ? 'done' : 'queued', attempts: 1, error: null, itemId: i.id, itemTitle: i.title, createdAt: i.createdAt, runAfter: i.createdAt })); },
    async retryJob() { await wait(); me(); },
    career: career?.api ?? emptyCareer,
    admin: {
      async invites() { await wait(); owner(); return inviteRows.map((r) => ({ ...r })); },
      async createInvite() {
        await wait(); owner();
        const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const pick = () => Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
        const code = `${pick()}-${pick()}`;
        const r: InviteDto = { code, createdAt: Date.now(), expiresAt: Date.now() + 7 * 86_400_000, usedAt: null, state: 'open', usedByEmail: null };
        invites.set(code, false);
        inviteRows.unshift(r);
        return { ...r };
      },
      async members() {
        await wait(); owner();
        return users.map((u) => {
          const mine = items.filter((i) => i.owner === u.id);
          const usage = { items: mine.length, bytes: mine.reduce((s, i) => s + i.size, 0), storageCap: (u.role === 'owner' ? 600 : 20) * 1024 * 1024, aiCallsToday: daily.get(`${utcDay(Date.now())}|${u.id}`)?.aiCalls ?? 0, aiCallsCap: u.role === 'owner' ? null : 30 };
          return { ...pub(u), status: status.get(u.id) ?? 'active', usage };
        });
      },
      async setMemberStatus(id, st) {
        await wait(); owner();
        const u = users.find((x) => x.id === id);
        if (!u) throw new ApiError('not_found', {}, 404);
        if (u.role === 'owner') throw new ApiError('FORBIDDEN', {}, 403);
        status.set(id, st);
        return { ...pub(u), status: st };
      },
      async settings() { await wait(); owner(); return { ...settings }; },
      async patchSettings(p) { await wait(); owner(); settings = { ...settings, ...p }; return { ...settings }; },
    },
  };
  return api;
}

const MOCK_DIM = 64;
/** 글자 3개 단위 해시 → 단위 벡터 (가짜 API 전용) */
function mockVector(text: string): Float32Array {
  const v = new Float32Array(MOCK_DIM);
  const t = text.toLowerCase().replace(/\s+/gu, ' ');
  for (let i = 0; i + 3 <= t.length; i++) {
    let h = 0;
    for (const ch of t.slice(i, i + 3)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    v[h % MOCK_DIM] = (v[h % MOCK_DIM] ?? 0) + 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

const none = async () => { throw new ApiError('not_found', {}, 404); };
/** 취업 저장소 없이 만든 가짜 API: 목록은 비어 있고 하나를 열면 없다 */
const emptyCareer: CareerApi = {
  postings: async () => [], posting: none, patchPosting: none, patchRequirement: none, gap: none, setMatch: none, interview: none, refreshInterview: none, githubRepos: none, githubReport: none, publicJobs: none, answer: none, move: none,
  experiences: async () => [], experience: none, createExperience: none, patchExperience: none, deleteExperience: none,
  competencies: async () => [], map: async () => [], trends: async () => [], doc: async () => null, setPurpose: none, essay: none, mergeCompetency: none, today: async () => [], recommend: none, drill: none, practice: async () => [], notes: async () => [], addNote: none, deleteNote: none,
};

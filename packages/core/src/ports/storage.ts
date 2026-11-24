import type { Category, CategoryId, Chunk, ChunkId, Item, ItemId, ItemKind, Job, JobId, JobKind, Layout, Share, ShareId, UsageRecord, User, UserId } from '../domain/types';

/** 저장소는 바꾸기 쉬워야 한다: 원본 파일 포트 (KV ↔ R2 ↔ 메모리) */
export interface BlobStorage {
  /** 스트림이면 Worker가 본문을 메모리에 다 올리지 않고 바로 흘려 넣는다 (CPU 10ms 한도) */
  put(key: string, data: Uint8Array | ReadableStream<Uint8Array>, meta: { mime: string; size?: number }): Promise<void>;
  get(key: string): Promise<{ data: Uint8Array; mime: string } | null>;
  delete(key: string): Promise<void>;
}

/** 모든 조회는 userId 범위 안에서만 한다 (P9) */
export interface UserRepository {
  create(user: User): Promise<void>;
  findByEmail(email: string): Promise<User | null>;
  findById(id: UserId): Promise<User | null>;
  update(id: UserId, patch: Partial<Omit<User, 'id' | 'createdAt'>>): Promise<void>;
  list(): Promise<User[]>;
  count(): Promise<number>;
  delete(id: UserId): Promise<void>;
}

export interface Session {
  idHash: string;
  userId: UserId;
  createdAt: number;
  expiresAt: number;
}
export interface SessionRepository {
  create(s: Session): Promise<void>;
  find(idHash: string): Promise<Session | null>;
  delete(idHash: string): Promise<void>;
  deleteForUser(userId: UserId, exceptIdHash?: string): Promise<void>;
}

export interface Invite {
  code: string;
  createdBy: UserId;
  createdAt: number;
  expiresAt: number;
  usedBy: UserId | null;
  usedAt: number | null;
}
export interface InviteRepository {
  create(i: Invite): Promise<void>;
  find(code: string): Promise<Invite | null>;
  markUsed(code: string, userId: UserId, at: number): Promise<boolean>;
  list(): Promise<Invite[]>;
  /** 탈퇴: 쓴 사람 자리를 DELETED_USER로 바꾼다 (코드는 계속 '사용됨'이라 다시 쓸 수 없다) */
  forgetUser(userId: UserId): Promise<void>;
}
export const DELETED_USER = 'deleted' as UserId;

export interface ItemQuery {
  categoryId?: CategoryId | null;
  /** 여러 카테고리 중 하나 (부모를 고르면 자식까지) */
  categoryIds?: CategoryId[];
  kinds?: Item['kind'][];
  from?: number;
  to?: number;
  tag?: string;
  trashed?: boolean;
  limit?: number;
  cursor?: string | null;
}
export interface ItemRepository {
  create(item: Item): Promise<void>;
  get(userId: UserId, id: ItemId): Promise<Item | null>;
  getMany(userId: UserId, ids: ItemId[]): Promise<Item[]>;
  findBySha(userId: UserId, sha256: string): Promise<Item | null>;
  update(userId: UserId, id: ItemId, patch: Partial<Omit<Item, 'id' | 'userId' | 'createdAt'>>): Promise<void>;
  delete(userId: UserId, id: ItemId): Promise<void>;
  list(userId: UserId, q: ItemQuery): Promise<{ items: Item[]; nextCursor: string | null }>;
  /** 용량 계산용: 휴지통 항목도 비울 때까지 용량을 차지한다 */
  stats(userId: UserId): Promise<{ count: number; bytes: number }>;
  /** 성공 지표 (Day 58): AI가 정리한 항목 수와 그중 사람이 제목·카테고리를 고친 수 */
  correctionStats(userId: UserId): Promise<{ classified: number; edited: number }>;
  /** 관리자 회원 표: 사용자별 항목 수·용량 (한 번에) */
  statsAll(): Promise<Map<string, { count: number; bytes: number }>>;
  trashedBefore(at: number, limit: number): Promise<Item[]>;
  /** 제목·파일 이름·태그·요약에 낱말이 든 항목 (짧은 검색어 보완, 휴지통 제외). 담은 낱말 수 순 */
  matchMeta(userId: UserId, words: string[], limit: number): Promise<ItemId[]>;
  /** 지식 우주용 가벼운 행 (휴지통 제외). categoryIds를 주면 그 카테고리만 */
  universeRows(userId: UserId, categoryIds?: (CategoryId | null)[]): Promise<UniverseRow[]>;
  /** 좌표만 바꾼다 (updatedAt은 그대로: 우주 재배치는 사용자 편집이 아니다) */
  setLayouts(userId: UserId, layouts: { id: ItemId; layout: Layout }[]): Promise<number>;
  /** 탈퇴 (Day 47): 그 사용자의 것을 모두 지운다 */
  removeUser(userId: UserId): Promise<void>;
  /** 탈퇴: 원본이 있는 항목의 blob 키를 키 순서로 조금씩 (after 다음부터) */
  blobKeys(userId: UserId, after: string, limit: number): Promise<string[]>;
}

export interface UniverseRow {
  id: ItemId;
  title: string;
  kind: ItemKind;
  categoryId: CategoryId | null;
  textLength: number;
  createdAt: number;
  layout: Layout | null;
}

export interface ChunkRepository {
  insertMany(chunks: Chunk[]): Promise<void>;
  listByItem(userId: UserId, itemId: ItemId): Promise<Chunk[]>;
  getMany(userId: UserId, ids: ChunkId[]): Promise<Chunk[]>;
  deleteByItem(userId: UserId, itemId: ItemId): Promise<void>;
  /** 탈퇴 (Day 47): 그 사용자의 것을 모두 지운다 */
  removeUser(userId: UserId): Promise<void>;
}

export interface CategoryRepository {
  list(userId: UserId): Promise<Category[]>;
  create(c: Category): Promise<void>;
  rename(userId: UserId, id: CategoryId, name: string): Promise<void>;
  delete(userId: UserId, id: CategoryId): Promise<void>;
  counts(userId: UserId): Promise<Map<CategoryId, number>>;
  moveItems(userId: UserId, from: CategoryId, to: CategoryId): Promise<number>;
  /** 탈퇴 (Day 47): 그 사용자의 것을 모두 지운다 */
  removeUser(userId: UserId): Promise<void>;
}

/** 작업 큐 포트: 임대(lease) 방식, 버전으로 동시 갱신을 막는다 */
export interface JobQueue {
  enqueue(job: Job): Promise<void>;
  lease(opts: { kinds: JobKind[]; userIds?: UserId[]; now: number; leaseMs: number; by: string; limit: number }): Promise<Job[]>;
  /** 특정 작업 하나를 임대 (드롭 직후 바로 처리할 때). 이미 누가 가져갔으면 null */
  claim(id: JobId, opts: { now: number; leaseMs: number; by: string }): Promise<Job | null>;
  complete(id: JobId, version: number): Promise<boolean>;
  fail(id: JobId, version: number, error: string, retryAt: number | null): Promise<boolean>;
  defer(id: JobId, version: number, runAfter: number): Promise<boolean>;
  releaseExpired(now: number): Promise<number>;
  get(id: JobId): Promise<Job | null>;
  list(userId: UserId, limit: number): Promise<Job[]>;
  /** 탈퇴: 그 사용자의 작업을 지운다 (지우는 작업 자신은 빼고) */
  removeUser(userId: UserId, except?: JobId): Promise<void>;
}

export interface UsageLedger {
  record(r: UsageRecord): Promise<void>;
  /** 하루(UTC) 합계 */
  daily(day: string, userId?: UserId): Promise<{ calls: number; neurons: number; inputTokens: number; outputTokens: number }>;
  /** 날짜·공급자·용도별 합계 (날짜, 공급자, 용도 순) */
  range(userId: UserId | null, fromDay: string, toDay: string): Promise<UsageRow[]>;
  /** 탈퇴 (Day 47): 그 사용자의 것을 모두 지운다 */
  removeUser(userId: UserId): Promise<void>;
}

export interface UsageRow { day: string; provider: string; purpose: string; calls: number; inputTokens: number; outputTokens: number; neurons: number }

/** 고정 창 횟수 제한 (로그인 등) */
export interface RateLimiter {
  hit(key: string, opts: { windowMs: number; max: number; now: number }): Promise<{ allowed: boolean; retryAfterMs: number }>;
  reset(key: string): Promise<void>;
}

/** 서비스 설정 (새 가입 받기, AI 켜기 등) */
export interface SettingsStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** 앞부분이 같은 키를 한 번에 (Cron이 모든 사용자의 처리 방식을 한 질의로) */
  listPrefix(prefix: string): Promise<Record<string, string>>;
}

/** 하루 합계 (usage_daily). userId '*'는 서비스 전체 */
export type DailyField = 'neurons' | 'aiCalls' | 'kvWrites' | 'uploads' | 'dupSaves' | 'cacheHits' | 'searches';
export const DAILY_FIELDS: readonly DailyField[] = ['neurons', 'aiCalls', 'kvWrites', 'uploads', 'dupSaves', 'cacheHits', 'searches'];
export interface DailyCounters {
  add(day: string, userId: UserId | '*', inc: Partial<Record<DailyField, number>>): Promise<void>;
  get(day: string, userId: UserId | '*'): Promise<Record<DailyField, number>>;
  /** 기간 안의 있는 날만 (날짜순). userId null이면 모든 사용자('*' 제외) */
  range(userId: UserId | '*' | null, fromDay: string, toDay: string): Promise<({ day: string; userId: string } & Record<DailyField, number>)[]>;
  /** 탈퇴 (Day 47): 그 사용자의 것을 모두 지운다 */
  removeUser(userId: UserId): Promise<void>;
}

/** 공유 링크 저장소. 주인은 자기 것만, 여는 쪽은 토큰으로만 찾는다 */
export interface ShareRepository {
  create(s: Share): Promise<void>;
  byToken(token: string): Promise<Share | null>;
  get(ownerId: UserId, id: ShareId): Promise<Share | null>;
  listByOwner(ownerId: UserId): Promise<Share[]>;
  revoke(ownerId: UserId, id: ShareId, at: number): Promise<boolean>;
  /** 탈퇴 (Day 47) */
  deleteByOwner(ownerId: UserId): Promise<void>;
  /** 탈퇴: 남의 공유 받는 사람 목록에서 뺀다 */
  removeMember(userId: UserId): Promise<void>;
}

/** 요약 답변 캐시 (FR-20): 같은 질문·근거·언어·모델이면 AI를 다시 부르지 않는다 */
export interface StoredAnswer {
  key: string;
  userId: UserId;
  answer: string;
  citations: number[];
  chunkIds: string[];
  locale: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  createdAt: number;
}
export interface AnswerStore {
  get(userId: UserId, key: string): Promise<StoredAnswer | null>;
  put(a: StoredAnswer): Promise<void>;
  deleteByUser(userId: UserId): Promise<void>;
}

/** 받은 자료함 (FR-27) */
export interface InboxEntry {
  itemId: ItemId;
  userId: UserId;
  shareId: ShareId;
  guestName: string;
  note: string;
  needsExtraction: boolean;
  /** 원본이 아직 안 올라왔는지 */
  filePending: boolean;
  createdAt: number;
}
export interface InboxRepository {
  add(e: InboxEntry): Promise<void>;
  get(userId: UserId, itemId: ItemId): Promise<InboxEntry | null>;
  list(userId: UserId): Promise<InboxEntry[]>;
  setFilePending(userId: UserId, itemId: ItemId, pending: boolean): Promise<void>;
  remove(userId: UserId, itemId: ItemId): Promise<void>;
  /** 탈퇴 (Day 47): 그 사용자의 것을 모두 지운다 */
  removeUser(userId: UserId): Promise<void>;
}

/** 댓글 (FR-28) */
export interface Comment {
  id: string;
  /** 항목 주인 */
  userId: UserId;
  itemId: ItemId;
  authorKind: 'owner' | 'member' | 'guest';
  authorName: string;
  authorUserId: UserId | null;
  shareId: ShareId | null;
  body: string;
  createdAt: number;
}
export interface CommentRepository {
  add(c: Comment): Promise<void>;
  list(userId: UserId, itemId: ItemId): Promise<Comment[]>;
  remove(userId: UserId, id: string): Promise<boolean>;
  removeByItem(userId: UserId, itemId: ItemId): Promise<void>;
  /** 탈퇴: 그 사람 항목의 댓글과, 그 사람이 남의 항목에 쓴 댓글 */
  removeUser(userId: UserId): Promise<void>;
}

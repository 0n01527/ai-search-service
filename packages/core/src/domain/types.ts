/** 도메인 타입. 바깥 라이브러리를 모른다 (P1). 시간은 epoch 밀리초 숫자다. */

declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type UserId = Brand<string, 'UserId'>;
export type ItemId = Brand<string, 'ItemId'>;
export type ChunkId = Brand<string, 'ChunkId'>;
export type CategoryId = Brand<string, 'CategoryId'>;
export type JobId = Brand<string, 'JobId'>;
export type ShareId = Brand<string, 'ShareId'>;
export type CommentId = Brand<string, 'CommentId'>;

export const asUserId = (s: string) => s as UserId;
export const asItemId = (s: string) => s as ItemId;
export const asChunkId = (s: string) => s as ChunkId;
export const asCategoryId = (s: string) => s as CategoryId;
export const asJobId = (s: string) => s as JobId;
export const asShareId = (s: string) => s as ShareId;
export const asCommentId = (s: string) => s as CommentId;

export type Locale = 'ko' | 'en';
export type Role = 'owner' | 'member';

export interface User {
  id: UserId;
  email: string;
  displayName: string;
  role: Role;
  locale: Locale;
  status: 'active' | 'suspended';
  passwordHash: string;
  createdAt: number;
}

export type ItemKind = 'pdf' | 'doc' | 'hwp' | 'ppt' | 'xls' | 'text' | 'img' | 'url' | 'chat' | 'mail' | 'video';
/** inbox: 공유 링크로 받은 자료, 소유자가 승인하기 전 (검색·우주·라이브러리에 안 보임) */
export type ItemStatus = 'processing' | 'awaiting_extract' | 'awaiting_ai' | 'ready' | 'failed' | 'inbox';
export type AiProvider = 'runner' | 'workers-ai' | 'rules' | 'fake';

/** 원문 안의 위치: 근거를 보여줄 때 쓴다 */
export interface Locator {
  page?: number;
  slide?: number;
  sheet?: string;
  row?: number;
  section?: string;
  time?: string;
  offset?: number;
}

export interface Layout {
  x: number;
  y: number;
  z: number;
  x2: number;
  y2: number;
}

export interface Item {
  id: ItemId;
  userId: UserId;
  kind: ItemKind;
  title: string;
  fileName: string;
  mime: string;
  size: number;
  sha256: string;
  blobKey: string | null;
  sourceUrl: string | null;
  status: ItemStatus;
  summaryShort: string;
  summaryLong: string;
  docType: string;
  categoryId: CategoryId | null;
  tags: string[];
  docDate: string | null;
  entities: string[];
  memo: string;
  /** 사용자가 직접 고친 필드는 재처리로 덮지 않는다 (FR-21) */
  userEdited: { title?: boolean; category?: boolean; tags?: boolean };
  aiProvider: AiProvider | null;
  textLength: number;
  layout: Layout | null;
  createdAt: number;
  updatedAt: number;
  trashedAt: number | null;
}

export interface Chunk {
  id: ChunkId;
  itemId: ItemId;
  userId: UserId;
  ord: number;
  text: string;
  locator: Locator;
}

export interface Category {
  id: CategoryId;
  userId: UserId;
  name: string;
  parentId: CategoryId | null;
  color: string;
  createdAt: number;
}

/** fetch = 링크 받기(클라우드), extract = 브라우저가 못 읽은 파일(러너) */
export type JobKind = 'embed' | 'classify' | 'extract' | 'fetch' | 'answer' | 'reclassify' | 'purge' | 'career' | 'career_ai' | 'career_gap' | 'career_interview';
export type JobStatus = 'queued' | 'leased' | 'done' | 'failed' | 'deferred';

export interface Job {
  id: JobId;
  userId: UserId;
  itemId: ItemId | null;
  kind: JobKind;
  status: JobStatus;
  attempts: number;
  runAfter: number;
  leaseUntil: number | null;
  leasedBy: string | null;
  payload: Record<string, unknown>;
  error: string | null;
  version: number;
  createdAt: number;
}

export type UsagePurpose = 'classify' | 'answer' | 'embed' | 'search' | 'career';

export interface UsageRecord {
  userId: UserId;
  provider: AiProvider;
  model: string;
  purpose: UsagePurpose;
  inputTokens: number;
  outputTokens: number;
  neurons: number;
  ms: number;
  at: number;
}

/** 공유 링크 (FR-26). 토큰이 가리키는 범위만 읽기 전용으로 연다 (설계서 8장: 격리의 예외가 아니라 별도 유스케이스) */
export type ShareScope = 'category' | 'item';
/** members: 지정한 회원만(로그인 필요), link: 링크가 있는 누구나 읽기 */
export type ShareAccess = 'members' | 'link';
export interface Share {
  id: ShareId;
  /** 128비트 이상 난수. 다시 복사할 수 있어야 해서 그대로 저장한다 (D-40) */
  token: string;
  ownerId: UserId;
  scope: ShareScope;
  /** 카테고리 id 또는 항목 id */
  targetId: string;
  access: ShareAccess;
  memberIds: UserId[];
  /** 받은 자료함 (Day 44) */
  canUpload: boolean;
  expiresAt: number | null;
  createdAt: number;
  revokedAt: number | null;
}

/** 프론트와 백엔드가 같이 쓰는 요청·응답 스키마 (9장). 한쪽이 바뀌면 다른 쪽이 컴파일에서 깨진다 */
import { z } from 'zod';

export const locale = z.enum(['ko', 'en']);
export const role = z.enum(['owner', 'member']);

export const signupBody = z.object({
  code: z.string().trim().min(4).max(40),
  email: z.string().trim().max(254),
  password: z.string().max(200),
  displayName: z.string().max(40).default(''),
  locale: locale.default('ko'),
});
export const loginBody = z.object({ email: z.string().trim().max(254), password: z.string().max(200) });
export const patchMeBody = z.object({ displayName: z.string().max(40).optional(), locale: locale.optional() }).strict();
export const changePasswordBody = z.object({ current: z.string().max(200), next: z.string().max(200) });
/** 탈퇴: 되돌릴 수 없어서 비밀번호와 이메일을 다시 받는다 */
export const deleteAccountBody = z.object({ password: z.string().max(200), email: z.string().max(320) }).strict();

export const publicUser = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string(),
  role,
  locale,
  createdAt: z.number(),
});
export const meResponse = z.object({ user: publicUser });

export type SignupBody = z.input<typeof signupBody>;
export type LoginBody = z.infer<typeof loginBody>;
export type PatchMeBody = z.infer<typeof patchMeBody>;
export type PublicUserDto = z.infer<typeof publicUser>;

/** 서버가 돌려주는 오류 코드. 문장은 화면이 카탈로그(errors.<code>)에서 만든다 */
export const ERROR_CODES = [
  'not_found', 'VALIDATION', 'UNAUTHENTICATED', 'FORBIDDEN', 'CSRF_REJECTED', 'INTERNAL',
  'INVITE_INVALID', 'INVITE_USED', 'INVITE_EXPIRED', 'EMAIL_TAKEN', 'INVALID_EMAIL', 'WEAK_PASSWORD', 'UNSUPPORTED_LOCALE', 'INVALID_NAME',
  'SIGNUP_CLOSED', 'INVALID_CREDENTIALS', 'RATE_LIMITED', 'ACCOUNT_SUSPENDED', 'OWNER_EXISTS',
  'JOB_CONFLICT', 'CATEGORY_EXISTS', 'FILE_TOO_LARGE', 'STORAGE_QUOTA_EXCEEDED', 'DAILY_UPLOAD_LIMIT', 'TOO_MANY_CHUNKS', 'VECTOR_QUOTA_EXCEEDED',
  'SHARE_MEMBER_NOT_FOUND', 'SHARE_LIMIT', 'SHARE_EXPIRED', 'SHARE_REVOKED', 'SHARE_LOGIN_REQUIRED',
  'AI_DISABLED', 'SERVICE_BUDGET', 'MEMBER_DAILY_LIMIT', 'AI_FAILED',
  'INBOX_CLOSED', 'INBOX_DAILY_LIMIT', 'INBOX_FULL', 'INBOX_FILE_MISSING',
  'WRONG_PASSWORD', 'OWNER_CANNOT_LEAVE',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export interface ApiError { error: { code: string; params?: Record<string, string | number | boolean> } }

export const inviteDto = z.object({
  code: z.string(), createdAt: z.number(), expiresAt: z.number(), usedAt: z.number().nullable(),
  state: z.enum(['open', 'used', 'expired']), usedByEmail: z.string().nullable(),
});
export const memberUsageDto = z.object({ items: z.number(), bytes: z.number(), storageCap: z.number(), aiCallsToday: z.number(), aiCallsCap: z.number().nullable() });
/** 목록에는 usage가 있고, 정지·해제 응답에는 없다 */
export const memberDto = publicUser.extend({ status: z.enum(['active', 'suspended']), usage: memberUsageDto.optional() });
export const patchMemberBody = z.object({ status: z.enum(['active', 'suspended']) });
export const adminSettings = z.object({ signupOpen: z.boolean(), aiEnabled: z.boolean() });
export const patchAdminSettingsBody = adminSettings.partial().strict();
export type InviteDto = z.infer<typeof inviteDto>;
export type MemberDto = z.infer<typeof memberDto>;
export type AdminSettingsDto = z.infer<typeof adminSettings>;

export const itemKind = z.enum(['pdf', 'doc', 'hwp', 'ppt', 'xls', 'text', 'img', 'url', 'chat', 'mail', 'video']);
export const locator = z.object({
  page: z.number().int().min(0).optional(), slide: z.number().int().min(0).optional(), sheet: z.string().max(100).optional(), row: z.number().int().min(0).optional(),
  section: z.string().max(200).optional(), time: z.string().max(20).optional(), offset: z.number().int().min(0).optional(),
}).strict();
export const chunkInput = z.object({ text: z.string().min(1).max(4000), locator: locator.default({}) });
export const itemMeta = z.object({
  fileName: z.string().trim().min(1).max(255),
  mime: z.string().max(150),
  size: z.number().int().min(0).max(1_000_000_000),
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
  kind: itemKind,
  title: z.string().max(200).optional(),
  sourceUrl: z.string().url().max(2000).nullable().optional(),
  textLength: z.number().int().min(0),
  docDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).nullable().optional(),
  needsExtraction: z.boolean().optional(),
  chunkCount: z.number().int().min(0).max(100_000).optional(),
});
export const precheckBody = z.object({ sha256: itemMeta.shape.sha256, size: itemMeta.shape.size, storeOriginal: z.boolean().default(true) });
/** 복원(Day 49): 내보낸 메타데이터를 그대로 */
export const restoreMeta = z.object({
  category: z.array(z.string().max(30)).max(5), title: z.string().max(200), summaryShort: z.string().max(500), summaryLong: z.string().max(4000), docType: z.string().max(40),
  tags: z.array(z.string().max(30)).max(30), docDate: z.string().max(20).nullable(), entities: z.array(z.string().max(60)).max(40), memo: z.string().max(5000),
  userEdited: z.record(z.string(), z.boolean()), aiProvider: z.string().max(20).nullable(), createdAt: z.number().int().min(0),
});
export type RestoreMetaDto = z.infer<typeof restoreMeta>;
/** 취업 준비: 자료의 용도. 주지 않으면 본문으로 추정 */
export const purpose = z.enum(['posting', 'experience', 'other']);
export const createItemBody = z.object({ meta: itemMeta, chunks: z.array(chunkInput).max(200), storeOriginal: z.boolean().default(true), restore: restoreMeta.optional(), purpose: purpose.optional() });
export const appendChunksBody = z.object({ start: z.number().int().min(0), chunks: z.array(chunkInput).max(200), total: z.number().int().min(0).optional() });
export const itemStatus = z.enum(['processing', 'awaiting_extract', 'awaiting_ai', 'ready', 'failed', 'inbox']);
export const itemDto = z.object({
  id: z.string(), kind: itemKind, title: z.string(), fileName: z.string(), mime: z.string(), size: z.number(), status: itemStatus,
  summaryShort: z.string(), summaryLong: z.string(), docType: z.string(), categoryId: z.string().nullable(), tags: z.array(z.string()), docDate: z.string().nullable(),
  entities: z.array(z.string()), memo: z.string(), sourceUrl: z.string().nullable(), hasFile: z.boolean(), aiProvider: z.string().nullable(),
  createdAt: z.number(), updatedAt: z.number(), trashedAt: z.number().nullable(),
});
export type ItemDto = z.infer<typeof itemDto>;
export type ItemMetaDto = z.infer<typeof itemMeta>;
export type ChunkInputDto = z.input<typeof chunkInput>;

export const searchQuery = z.object({
  q: z.string().trim().min(1).max(300),
  kind: z.string().optional(),
  from: z.coerce.number().int().optional(),
  to: z.coerce.number().int().optional(),
  category: z.string().max(64).optional(),
  tag: z.string().max(60).optional(),
  locale: locale.optional(),
});
export const searchHitDto = z.object({
  item: itemDto,
  score: z.number(),
  matched: z.object({ keyword: z.number().optional(), vector: z.number().optional(), title: z.number().optional() }),
  evidence: z.object({
    chunkId: z.string(), locator: locator, snippet: z.string(),
    ranges: z.array(z.object({ start: z.number(), end: z.number() })), prefix: z.boolean(), suffix: z.boolean(),
  }).nullable(),
});
export const searchResponse = z.object({
  parsed: z.object({ words: z.array(z.string()), semantic: z.string(), from: z.number().optional(), to: z.number().optional(), kinds: z.array(itemKind).optional(), categoryHint: z.string().optional() }),
  results: z.array(searchHitDto),
  semantic: z.enum(['used', 'budget', 'error', 'empty']),
  tookMs: z.number(),
});
export type SearchResponse = z.infer<typeof searchResponse>;
export type SearchHitDto = z.infer<typeof searchHitDto>;

export const categoryDto = z.object({ id: z.string(), name: z.string(), parentId: z.string().nullable(), color: z.string(), count: z.number() });
export type CategoryDto = z.infer<typeof categoryDto>;

/** 노트북 러너 API (러너 토큰) */
export const runnerLeaseBody = z.object({ runnerId: z.string().min(1).max(64), limit: z.number().int().min(1).max(5).default(2) });
export const runnerCompleteBody = z.object({
  runnerId: z.string().min(1).max(64),
  version: z.number().int().min(0),
  result: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('classify'), text: z.string().max(20_000), inputTokens: z.number().int().min(0).optional(), outputTokens: z.number().int().min(0).optional(), model: z.string().max(80).optional(), ms: z.number().int().min(0).optional() }),
    z.object({ kind: z.literal('answer'), text: z.string().max(20_000), inputTokens: z.number().int().min(0).optional(), outputTokens: z.number().int().min(0).optional(), model: z.string().max(80).optional(), ms: z.number().int().min(0).optional() }),
    z.object({ kind: z.literal('career'), text: z.string().max(20_000), inputTokens: z.number().int().min(0).optional(), outputTokens: z.number().int().min(0).optional(), model: z.string().max(80).optional(), ms: z.number().int().min(0).optional() }),
    z.object({ kind: z.literal('extract'), title: z.string().max(300).optional(), blocks: z.array(z.object({ text: z.string().max(20_000), locator: locator.default({}) })).max(5000) }),
  ]),
});
export const runnerFailBody = z.object({ runnerId: z.string().min(1).max(64), version: z.number().int().min(0), error: z.string().max(1000) });

export const aiMode = z.enum(['auto', 'workers-ai', 'off']);
export const putAiModeBody = z.object({ mode: aiMode });
export const jobDto = z.object({ id: z.string(), kind: z.string(), status: z.string(), attempts: z.number(), error: z.string().nullable(), itemId: z.string().nullable(), itemTitle: z.string().nullable(), createdAt: z.number(), runAfter: z.number() });
export const usageSummaryDto = z.object({
  items: z.number(), bytes: z.number(), storageCap: z.number(), vectors: z.number(), vectorCap: z.number(), aiCallsToday: z.number(), aiCallsCap: z.number().nullable(),
  serviceNeuronsToday: z.number(), neuronBudget: z.number(), extraCostKrw: z.literal(0), aiMode: aiMode, runnerOnline: z.boolean(),
});
export type AiModeDto = z.infer<typeof aiMode>;
export type JobDto = z.infer<typeof jobDto>;
export type UsageSummaryDto = z.infer<typeof usageSummaryDto>;

/** 사용량 대시보드 (FR-29) */
const usageNums = { calls: z.number(), inputTokens: z.number(), outputTokens: z.number() };
export const usageReportDto = z.object({
  from: z.string(), to: z.string(),
  days: z.array(z.object({ day: z.string(), ...usageNums, neurons: z.number(), saves: z.number(), searches: z.number() })),
  providers: z.array(z.object({ provider: z.string(), ...usageNums, neurons: z.number() })),
  purposes: z.array(z.object({ purpose: z.string(), ...usageNums })),
  totals: z.object({ ...usageNums, neurons: z.number(), saves: z.number(), searches: z.number(), dupSaves: z.number(), cacheHits: z.number() }),
  perSave: z.object({ calls: z.number(), tokens: z.number() }).nullable(),
  perSearchLlmCalls: z.number().nullable(),
  items: z.number(), bytes: z.number(),
  corrections: z.object({ classified: z.number(), edited: z.number() }),
});
export type UsageReportDto = z.infer<typeof usageReportDto>;

export const patchItemBody = z.object({
  title: z.string().max(200).optional(),
  categoryId: z.string().max(64).nullable().optional(),
  newCategory: z.string().max(61).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  memo: z.string().max(5000).optional(),
}).strict();

export interface CategoryNodeDto { id: string; name: string; color: string; count: number; total: number; children: CategoryNodeDto[] }
export const renameCategoryBody = z.object({ name: z.string().min(1).max(30) });
export const mergeCategoryBody = z.object({ into: z.string().min(1).max(64) });

// ── 지식 우주 (FR-23) ──
export const universeLevel = z.enum(['universe', 'cluster', 'stars']);
export interface Vec3Dto { x: number; y: number; z: number }
export interface ClusterDto { id: string; name: string | null; color: string; center: Vec3Dto; center2: { x: number; y: number }; radius: number; count: number }
export interface StarDto { id: string; title: string; kind: string; clusterId: string; color: string; pos: Vec3Dto; pos2: { x: number; y: number }; size: number; brightness: number; provisional: boolean; createdAt: number }
export interface LinkDto { a: string; b: string; score: number }
export interface RelayoutDto { basedOn: number | null; at: number | null; method: 'umap' | 'pca' | null; suggested: boolean }
export type UniverseDto =
  | { level: 'universe'; clusters: ClusterDto[]; total: number; laidOut: number; relayout: RelayoutDto }
  | { level: 'cluster' | 'stars'; clusters: ClusterDto[]; stars: StarDto[]; links: LinkDto[]; total: number; truncated: boolean };
/** 재배치용 벡터: int8 양자화를 base64로 (256차원이면 344글자) */
export interface UniverseVectorsDto { dim: number; items: { id: string; layout: { x: number; y: number; z: number; x2: number; y2: number } | null; q8: string }[]; nextCursor: number | null }
const coord = z.number().finite().min(-1000).max(1000);
export const layoutDto = z.object({ x: coord, y: coord, z: coord, x2: coord, y2: coord });
export const putLayoutBody = z.object({
  /** 몇 개 항목으로 계산했는지 (다음 재배치 시점 판단: 20% 늘면) */
  basedOn: z.number().int().min(0),
  method: z.enum(['umap', 'pca']),
  // 무료 플랜 CPU 10ms: 한 번에 1,000개까지 (브라우저가 나눠 보낸다)
  layouts: z.array(z.object({ id: z.string().min(1).max(64), layout: layoutDto })).min(1).max(1000),
});
export type PutLayoutBody = z.infer<typeof putLayoutBody>;

// ── 공유 링크 (FR-26) ──
export const shareScope = z.enum(['category', 'item']);
export const shareAccess = z.enum(['members', 'link']);
export const shareExpiry = z.enum(['7d', '30d', 'never']);
export const createShareBody = z.object({
  scope: shareScope,
  targetId: z.string().min(1).max(64),
  access: shareAccess,
  emails: z.array(z.string().trim().max(254)).max(20).optional(),
  expires: shareExpiry,
  /** 받은 사람이 자료를 보낼 수 있게 (카테고리 공유만, FR-27) */
  canUpload: z.boolean().optional(),
}).strict();
export type CreateShareBody = z.infer<typeof createShareBody>;
export interface ShareDto {
  id: string;
  /** 사이트 안 경로 (/s/<토큰>): 화면이 앞에 주소를 붙인다 */
  path: string;
  scope: 'category' | 'item';
  targetId: string;
  targetName: string | null;
  access: 'members' | 'link';
  recipients: { email: string; displayName: string }[];
  expiresAt: number | null;
  createdAt: number;
  revokedAt: number | null;
  state: 'active' | 'expired' | 'revoked';
  canUpload: boolean;
}
/** 공유로 연 화면의 머리 정보 (Day 34에서 항목 목록·검색이 붙는다) */
export interface OpenShareDto { scope: 'category' | 'item'; title: string; ownerName: string; access: 'members' | 'link'; expiresAt: number | null; canUpload: boolean; isOwner: boolean }

/** 공유로 보는 항목: 주인의 메모·편집 기록·AI 공급자는 빼고 */
export interface GuestItemDto {
  id: string; kind: string; title: string; fileName: string; mime: string; size: number;
  summaryShort: string; summaryLong: string; docType: string; tags: string[]; docDate: string | null;
  createdAt: number; hasFile: boolean; sourceUrl: string | null; categoryName: string | null; categoryColor: string | null;
}
export interface GuestSearchHitDto { item: GuestItemDto; evidence: z.infer<typeof searchHitDto>['evidence'] }

// ── 요약 답변 (FR-20) ──
export const answerBody = z.object({
  q: z.string().trim().min(1).max(500),
  locale: z.string().max(10).optional(),
  /** 구독 러너를 기다리지 않고 무료 AI로 바로 */
  prefer: z.literal('workers-ai').optional(),
  kind: z.string().max(80).optional(),
  from: z.number().int().optional(),
  to: z.number().int().optional(),
  category: z.string().max(64).optional(),
  tag: z.string().max(40).optional(),
}).strict();
export type AnswerBody = z.infer<typeof answerBody>;
export interface AnswerSourceDto { n: number; chunkId: string; itemId: string; title: string; locator: z.infer<typeof locator>; snippet: string }
export type AnswerDto =
  | { status: 'done'; answer: string; citations: number[]; sources: AnswerSourceDto[]; provider: string; model: string; cached: boolean; inputTokens: number; outputTokens: number }
  | { status: 'pending'; jobId: string; sources: AnswerSourceDto[] }
  | { status: 'no_sources'; sources: [] };
export type AnswerJobDto = { status: 'pending' | 'failed' } | Omit<Extract<AnswerDto, { status: 'done' }>, 'sources'>;

/** 고른 항목 다시 분류 (FR-22) */
export const reclassifyBody = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(100) }).strict();

// ── 받은 자료함 (FR-27) ──
export const inboxSendBody = z.object({
  meta: itemMeta,
  chunks: z.array(chunkInput).max(200),
  storeOriginal: z.boolean().default(true),
  guestName: z.string().trim().min(1).max(40),
  note: z.string().max(200).optional(),
}).strict();
export type InboxSendBody = z.infer<typeof inboxSendBody>;
export interface InboxItemDto { item: ItemDto; guestName: string; note: string; shareTitle: string | null; filePending: boolean; createdAt: number }

// ── 댓글 (FR-28) ──
export const commentBody = z.object({ body: z.string().min(1).max(1000), name: z.string().max(40).optional() }).strict();
export interface CommentDto { id: string; authorKind: 'owner' | 'member' | 'guest'; authorName: string; body: string; createdAt: number; mine: boolean }

/** 전체 내보내기 (FR-31). 복원(Day 49)도 이 형식을 검사해서 읽는다 */
export const exportItemDto = z.object({
  id: z.string(), title: z.string(), fileName: z.string(), mime: z.string(), size: z.number().int().min(0), sha256: z.string().regex(/^[0-9a-f]{64}$/u),
  kind: itemKind, hasFile: z.boolean(), sourceUrl: z.string().nullable(),
  summaryShort: z.string(), summaryLong: z.string(), docType: z.string(), category: z.array(z.string()).max(5),
  tags: z.array(z.string()), docDate: z.string().nullable(), entities: z.array(z.string()), memo: z.string(),
  userEdited: z.record(z.string(), z.boolean()), aiProvider: z.string().nullable(), createdAt: z.number(), updatedAt: z.number(),
});
export const exportManifestDto = z.object({
  format: z.literal('dropmyinfo-export'), version: z.literal(1), exportedAt: z.number(),
  owner: z.object({ displayName: z.string(), locale: z.string() }),
  categories: z.array(z.object({ path: z.array(z.string()).min(1), color: z.string() })),
  items: z.array(exportItemDto),
});
export type ExportItemDto = z.infer<typeof exportItemDto>;
export type ExportManifestDto = z.infer<typeof exportManifestDto>;
/** zip 안의 manifest.json: 목록 + 항목별 zip 경로 */
export const exportFileEntryDto = z.object({ path: z.string(), kind: z.enum(['original', 'text']), sha256: z.string(), size: z.number() });
export const exportZipManifestDto = exportManifestDto.extend({ files: z.record(z.string(), exportFileEntryDto) });
export type ExportFileEntryDto = z.infer<typeof exportFileEntryDto>;
export type ExportZipManifestDto = z.infer<typeof exportZipManifestDto>;
export * from './career';

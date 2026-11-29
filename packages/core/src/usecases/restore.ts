import type { Item, User } from '../domain/types';
import type { Result } from '../domain/result';
import { createItem, precheck } from './ingest';
import type { ChunkInput, IngestDeps, ItemMeta, RestoredMeta } from './ingest';
import { ensureCategory } from './edit';
import type { EditDeps } from './edit';

/**
 * zip 복원 한 건 (FR-31). 브라우저가 zip을 풀어 원본에서 본문을 다시 뽑고, 내보낸 메타데이터와 함께 보낸다.
 * - 같은 sha256이 이미 있으면 createItem이 중복으로 돌려준다 (건너뜀)
 * - 카테고리는 이름 경로로 찾거나 만든다
 * - AI가 만든 요약이 있으면 다시 분류하지 않는다 (임베딩만): 무료 한도를 아낀다
 */
export interface RestoreInput {
  category: string[];
  title: string;
  summaryShort: string;
  summaryLong: string;
  docType: string;
  tags: string[];
  docDate: string | null;
  entities: string[];
  memo: string;
  userEdited: Record<string, boolean>;
  aiProvider: string | null;
  createdAt: number;
}

const PROVIDERS = new Set<string>(['runner', 'workers-ai', 'rules', 'fake']);

export async function restoreFromExport(
  d: IngestDeps & Pick<EditDeps, 'categories'>, user: User,
  a: { meta: ItemMeta; chunks: ChunkInput[]; storeOriginal: boolean; restore: RestoreInput },
): Promise<Result<{ item: Item; duplicate: boolean; needsFile: boolean }>> {
  // 이미 있는 파일이면 카테고리를 만들지 않고 바로 중복으로
  const pre = await precheck(d, user, { sha256: a.meta.sha256, size: a.meta.size, storeOriginal: a.storeOriginal });
  if (pre.duplicate || pre.error) return createItem(d, user, a);
  const r = a.restore;
  const path = r.category.map((c) => c.trim()).filter(Boolean).slice(0, 2).join('/');
  const restored: RestoredMeta = {
    title: r.title, summaryShort: r.summaryShort, summaryLong: r.summaryLong, docType: r.docType,
    categoryId: path ? await ensureCategory(d, user, path) : null,
    tags: r.tags, docDate: r.docDate, entities: r.entities, memo: r.memo,
    userEdited: { title: !!r.userEdited.title, category: !!r.userEdited.category, tags: !!r.userEdited.tags },
    aiProvider: r.aiProvider && PROVIDERS.has(r.aiProvider) ? (r.aiProvider as Item['aiProvider']) : null,
    createdAt: r.createdAt,
  };
  return createItem(d, user, { ...a, restored });
}

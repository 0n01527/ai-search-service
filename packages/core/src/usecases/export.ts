import type { Category, Item, User } from '../domain/types';
import type { CategoryRepository, ItemRepository } from '../ports/storage';
import type { Clock } from '../ports/system';

/**
 * 전체 내보내기 목록 (FR-31, P12). 서버는 메타데이터 JSON만 만든다.
 * 원본은 브라우저가 `/api/items/:id/file`로 하나씩 받아 zip으로 묶는다: Worker CPU(10ms)를 쓰지 않는다.
 * 같은 형식을 복원(Day 49)이 그대로 읽는다.
 */
export const EXPORT_FORMAT = 'dropmyinfo-export';
export const EXPORT_VERSION = 1;

export interface ExportItem {
  id: string;
  title: string;
  fileName: string;
  mime: string;
  size: number;
  sha256: string;
  kind: Item['kind'];
  hasFile: boolean;
  sourceUrl: string | null;
  summaryShort: string;
  summaryLong: string;
  docType: string;
  /** 카테고리 이름 경로 (예: ['네트워크', 'UDP']). 없으면 [] */
  category: string[];
  tags: string[];
  docDate: string | null;
  entities: string[];
  memo: string;
  /** 사람이 고친 칸 (복원 뒤 AI가 덮어쓰지 않게) */
  userEdited: Record<string, boolean>;
  aiProvider: string | null;
  createdAt: number;
  updatedAt: number;
}
export interface ExportManifest {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  exportedAt: number;
  owner: { displayName: string; locale: string };
  categories: { path: string[]; color: string }[];
  items: ExportItem[];
}

export interface ExportDeps { items: ItemRepository; categories: CategoryRepository; clock: Clock }

/** 카테고리 id → 이름 경로 */
export function categoryPaths(cats: Category[]): Map<string, string[]> {
  const byId = new Map(cats.map((c) => [c.id as string, c]));
  const out = new Map<string, string[]>();
  const walk = (id: string, seen: Set<string>): string[] => {
    const hit = out.get(id);
    if (hit) return hit;
    const c = byId.get(id);
    if (!c || seen.has(id)) return [];
    seen.add(id);
    const p = [...(c.parentId ? walk(c.parentId, seen) : []), c.name];
    out.set(id, p);
    return p;
  };
  for (const c of cats) walk(c.id, new Set());
  return out;
}

export async function buildExportManifest(d: ExportDeps, user: User): Promise<ExportManifest> {
  const cats = await d.categories.list(user.id);
  const paths = categoryPaths(cats);
  const items: ExportItem[] = [];
  // 휴지통·받은 자료함(승인 전)은 빼고, 500개씩 (D1 한 번에 한 쪽)
  let cursor: string | null = null;
  for (let page = 0; page < 40; page++) {
    const r: { items: Item[]; nextCursor: string | null } = await d.items.list(user.id, { limit: 500, cursor });
    for (const i of r.items) {
      if (i.status === 'inbox') continue;
      items.push({
        id: i.id, title: i.title, fileName: i.fileName, mime: i.mime, size: i.size, sha256: i.sha256, kind: i.kind, hasFile: i.blobKey !== null, sourceUrl: i.sourceUrl,
        summaryShort: i.summaryShort, summaryLong: i.summaryLong, docType: i.docType, category: i.categoryId ? paths.get(i.categoryId) ?? [] : [],
        tags: i.tags, docDate: i.docDate, entities: i.entities, memo: i.memo, userEdited: { ...i.userEdited } as Record<string, boolean>, aiProvider: i.aiProvider,
        createdAt: i.createdAt, updatedAt: i.updatedAt,
      });
    }
    cursor = r.nextCursor;
    if (!cursor) break;
  }
  return {
    format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: d.clock.now(),
    owner: { displayName: user.displayName, locale: user.locale },
    categories: cats.map((c) => ({ path: paths.get(c.id) ?? [c.name], color: c.color })).sort((a, b) => a.path.join('/').localeCompare(b.path.join('/'))),
    items,
  };
}

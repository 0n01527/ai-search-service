import type { Category, CategoryId } from '../domain/types';
import { normalizeName } from '../search/query-parser';
import { LIMITS } from './limits';

export type CategoryDecision =
  | { action: 'use'; id: CategoryId }
  | { action: 'create'; name: string; parent: { action: 'use'; id: CategoryId } | { action: 'create'; name: string } | null };

function clean(s: string): string {
  return s.normalize('NFKC').replace(/\p{Cc}/gu, '').replace(/\s+/gu, ' ').trim().slice(0, LIMITS.categoryNameMax);
}

/**
 * AI가 낸 카테고리 이름을 기존 것과 맞춘다. "부모/자식" 형식은 최대 2단계.
 * 띄어쓰기·대소문자·구두점만 다르면 같은 것으로 본다.
 */
export function matchCategory(suggested: string, existing: Pick<Category, 'id' | 'name' | 'parentId'>[], fallback = '메모'): CategoryDecision {
  const parts = suggested.split(/[/>›»]/u).map(clean).filter(Boolean).slice(0, LIMITS.categoryDepth);
  if (!parts.length) parts.push(fallback);
  const find = (name: string, parentId: CategoryId | null) => existing.find((c) => c.parentId === parentId && normalizeName(c.name) === normalizeName(name));
  const anyLevel = (name: string) => existing.find((c) => normalizeName(c.name) === normalizeName(name));

  if (parts.length === 1) {
    const hit = anyLevel(parts[0]!);
    return hit ? { action: 'use', id: hit.id } : { action: 'create', name: parts[0]!, parent: null };
  }
  const [p, c] = parts as [string, string];
  const parent = find(p, null);
  if (parent) {
    const child = find(c, parent.id);
    return child ? { action: 'use', id: child.id } : { action: 'create', name: c, parent: { action: 'use', id: parent.id } };
  }
  // 부모가 없지만 자식 이름이 이미 어딘가 있으면 그것을 쓴다 (중복 방지)
  const existingChild = anyLevel(c);
  if (existingChild) return { action: 'use', id: existingChild.id };
  return { action: 'create', name: c, parent: { action: 'create', name: p } };
}

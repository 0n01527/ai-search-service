import type { ChunkId, ItemId, Locator, UserId } from '../domain/types';

/** 검색 엔진은 바꾸기 쉬워야 한다: 키워드 색인 포트 */
export interface KeywordHit {
  chunkId: ChunkId;
  itemId: ItemId;
  score: number;
}
export interface KeywordIndex {
  index(userId: UserId, chunks: { id: ChunkId; itemId: ItemId; text: string }[]): Promise<void>;
  remove(userId: UserId, itemId: ItemId): Promise<void>;
  search(userId: UserId, words: string[], limit: number): Promise<KeywordHit[]>;
  /** 탈퇴 (Day 47): 그 사용자의 것을 모두 지운다 */
  removeUser(userId: UserId): Promise<void>;
}

/** 벡터 색인 포트. 사용자별 namespace로 나뉜다 (P9) */
export interface VectorRecord {
  id: string;
  itemId: ItemId;
  vector: Float32Array;
  kind: 'chunk' | 'item';
}
export interface VectorHit {
  id: string;
  itemId: ItemId;
  score: number;
  kind: 'chunk' | 'item';
}
export interface VectorIndex {
  upsert(userId: UserId, records: VectorRecord[]): Promise<void>;
  removeItem(userId: UserId, itemId: ItemId, ids: string[]): Promise<void>;
  removeUser(userId: UserId): Promise<void>;
  query(userId: UserId, vector: Float32Array, opts: { topK: number; kind?: 'chunk' | 'item' }): Promise<VectorHit[]>;
  getItemVectors(userId: UserId, itemIds: ItemId[]): Promise<Map<ItemId, Float32Array>>;
  /** 사용자가 가진 벡터 수 (한도 계산) */
  count(userId: UserId): Promise<number>;
}

export type { Locator };

/** 지식 우주 연결선 (항목 → 가장 비슷한 항목들) */
export interface ItemLink {
  itemId: ItemId;
  otherId: ItemId;
  score: number;
}
export interface ItemLinks {
  set(userId: UserId, itemId: ItemId, links: { otherId: ItemId; score: number }[]): Promise<void>;
  list(userId: UserId): Promise<ItemLink[]>;
  removeItem(userId: UserId, itemId: ItemId): Promise<void>;
  /** 탈퇴 (Day 47): 그 사용자의 것을 모두 지운다 */
  removeUser(userId: UserId): Promise<void>;
}

/** 취업 도메인 저장소 포트 (설계서 7장). 모든 조회는 userId 범위 안에서 (P9). 계약 테스트: packages/contracts/src/career.ts */
import type { ItemId, UserId } from '../domain/types';
import type { Application, CareerDoc, Competency, Experience, GapMeta, InterviewQuestion, Match, Posting, Purpose, Requirement } from './types';

export interface CareerRepository {
  getDoc(u: UserId, itemId: ItemId): Promise<CareerDoc | null>;
  setDoc(doc: CareerDoc): Promise<void>;
  listDocs(u: UserId, purpose?: Purpose): Promise<CareerDoc[]>;

  listCompetencies(u: UserId): Promise<Competency[]>;
  upsertCompetency(c: Competency): Promise<void>;
  /** 합치기: from을 쓰던 요구 항목·경험 카드가 to를 가리키게 하고 from을 지운다 */
  mergeCompetency(u: UserId, from: string, to: string): Promise<void>;

  getPosting(u: UserId, itemId: ItemId): Promise<Posting | null>;
  listPostings(u: UserId): Promise<Posting[]>;
  /** 공고와 요구 항목을 통째로 바꾼다 (요구 항목이 바뀌면 그 공고의 판정·분석도 지운다) */
  savePosting(p: Posting, reqs: Requirement[]): Promise<void>;
  updatePosting(u: UserId, itemId: ItemId, patch: Partial<Pick<Posting, 'company' | 'role' | 'employment' | 'deadline'>>): Promise<void>;
  listRequirements(u: UserId, postingId: ItemId): Promise<Requirement[]>;
  updateRequirement(u: UserId, id: string, patch: Partial<Pick<Requirement, 'kind' | 'competencyId' | 'text'>>): Promise<void>;
  /** 모든 공고의 요구 항목 (직무 트렌드·역량 지도용) */
  allRequirements(u: UserId): Promise<Requirement[]>;

  listExperiences(u: UserId): Promise<Experience[]>;
  getExperience(u: UserId, id: string): Promise<Experience | null>;
  saveExperience(e: Experience): Promise<void>;
  deleteExperience(u: UserId, id: string): Promise<void>;

  listMatches(u: UserId, postingId: ItemId): Promise<Match[]>;
  saveMatches(u: UserId, ms: Match[]): Promise<void>;
  getGapMeta(u: UserId, postingId: ItemId): Promise<GapMeta | null>;
  saveGapMeta(m: GapMeta): Promise<void>;

  listApplications(u: UserId): Promise<Application[]>;
  saveApplication(a: Application): Promise<void>;

  listQuestions(u: UserId, postingId: ItemId): Promise<InterviewQuestion[]>;
  replaceQuestions(u: UserId, postingId: ItemId, qs: InterviewQuestion[]): Promise<void>;
  saveQuestion(q: InterviewQuestion): Promise<void>;

  /** 자료를 영구 삭제하거나 용도를 바꿀 때: 그 자료에서 나온 것을 모두 지운다 (직접 쓴 경험·다른 공고는 그대로) */
  removeItem(u: UserId, itemId: ItemId): Promise<void>;
}

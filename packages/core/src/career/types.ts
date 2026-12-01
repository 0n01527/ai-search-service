/** 취업 준비 도메인 (설계서 5장). 모든 것의 중심은 역량: 공고의 요구 항목과 내 경험 카드가 같은 역량 태그를 단다 */
import type { ChunkId, ItemId, UserId } from '../domain/types';

export type Purpose = 'posting' | 'experience' | 'other';
export type ReqKind = 'must' | 'pref';
export type Verdict = 'met' | 'partial' | 'missing';
export type DecidedBy = 'rules' | 'claude' | 'me';
export type Stage = 'interested' | 'applied' | 'document_passed' | 'aptitude' | 'interview' | 'final';
export const STAGES: Stage[] = ['interested', 'applied', 'document_passed', 'aptitude', 'interview', 'final'];

export interface Competency {
  id: string;
  userId: UserId;
  /** 화면 이름 (한국어 기준, 기본 사전은 영어 이름도) */
  name: string;
  nameEn?: string;
  kind: 'common' | 'job';
  aliases: string[];
}

export interface CareerDoc {
  itemId: ItemId;
  userId: UserId;
  purpose: Purpose;
  status: 'pending' | 'done' | 'failed';
  by: DecidedBy | null;
  updatedAt: number;
}

export interface Posting {
  itemId: ItemId;
  userId: UserId;
  company: string;
  role: string;
  employment: string;
  /** YYYY-MM-DD, 못 찾으면 null (내가 넣는다) */
  deadline: string | null;
  stages: string[];
  /** 실제로 하는 일 (3줄 안) */
  duties: string[];
  updatedAt: number;
}

export interface Requirement {
  id: string;
  userId: UserId;
  postingId: ItemId;
  ord: number;
  text: string;
  kind: ReqKind;
  competencyId: string | null;
  /** 원문 근거: 이 조각 안의 이 문장. 근거가 없는 항목은 만들지 않는다 */
  chunkId: ChunkId;
  quote: string;
}

export interface StarStory { s: string; t: string; a: string; r: string }
export interface Experience {
  id: string;
  userId: UserId;
  /** 직접 쓴 경험은 null */
  itemId: ItemId | null;
  ord: number;
  title: string;
  period: string;
  role: string;
  star: StarStory;
  skills: string[];
  competencyIds: string[];
  evidence: ChunkId[];
  /** 내가 고친 칸: AI가 다시 덮지 않는다 */
  edited: string[];
  updatedAt: number;
}

export interface Match {
  requirementId: string;
  userId: UserId;
  experienceId: string | null;
  verdict: Verdict;
  reason: string;
  by: DecidedBy;
  updatedAt: number;
}

export interface GapMeta {
  postingId: ItemId;
  userId: UserId;
  nextSteps: string[];
  by: DecidedBy;
  /** 이 분석이 본 공고·경험 상태. 바뀌면 다시 계산 */
  fingerprint: string;
  updatedAt: number;
}

export interface Application {
  postingId: ItemId;
  userId: UserId;
  stage: Stage;
  dates: Partial<Record<Stage, string>>;
  memo: string;
  updatedAt: number;
}

export interface InterviewQuestion {
  id: string;
  userId: UserId;
  postingId: ItemId;
  ord: number;
  text: string;
  kind: 'job' | 'experience' | 'attitude' | 'cs';
  /** csTopic: CS 기본기 질문이면 그 주제 (cs.ts) */
  source: { requirementId?: string; experienceId?: string; csTopic?: string };
  answer: string;
  feedback: string[];
  by: DecidedBy;
  updatedAt: number;
}

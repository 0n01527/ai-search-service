import type { AccountDeps, CommentDeps, InboxDeps, AnswerDeps, AuthDeps, EditDeps, LibraryDeps, ShareDeps, UniverseDeps, ClassifyDeps, EmbedDeps, IngestDeps, QueueDeps, RunnerDeps, SearchDeps, UrlDeps, CareerDeps } from '@dmi/core';

/** 유스케이스가 쓰는 의존성 묶음. container.ts가 env로부터 만든다 (P3) */
export type Deps = AuthDeps & IngestDeps & UrlDeps & EmbedDeps & SearchDeps & ClassifyDeps & RunnerDeps & QueueDeps & EditDeps & LibraryDeps & UniverseDeps & ShareDeps & AnswerDeps & InboxDeps & CommentDeps & AccountDeps & CareerDeps & {
  /** 이 호출에서 쓴 D1 질의 (메모리 어댑터에서는 없음) */
  d1?: { readonly used: number; left(limit?: number): number };
};

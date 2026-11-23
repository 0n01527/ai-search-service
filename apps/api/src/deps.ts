import type { AccountDeps, CommentDeps, InboxDeps, AnswerDeps, AuthDeps, EditDeps, LibraryDeps, ShareDeps, UniverseDeps, ClassifyDeps, EmbedDeps, IngestDeps, QueueDeps, RunnerDeps, SearchDeps, UrlDeps } from '@dmi/core';

/** 유스케이스가 쓰는 의존성 묶음. container.ts가 env로부터 만든다 (P3) */
export type Deps = AuthDeps & IngestDeps & UrlDeps & EmbedDeps & SearchDeps & ClassifyDeps & RunnerDeps & QueueDeps & EditDeps & LibraryDeps & UniverseDeps & ShareDeps & AnswerDeps & InboxDeps & CommentDeps & AccountDeps;

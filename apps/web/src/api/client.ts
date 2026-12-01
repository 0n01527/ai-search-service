import type { GithubRepoDto, PublicJobsDto, RepoReportDto, PracticeStyleDto, DrillBody, DrillDto, PracticeNoteBody, PracticeNoteDto, PracticeSegmentDto, RecommendDto, TodayActionDto, EssayBody, EssayDto, ApplicationDto, CareerDocDto, CompetencyDto, ExperienceBody, ExperienceDto, GapDto, InterviewDto, MapNodeDto, MatchDto, PostingCardDto, PostingDetailDto, PostingDto, PurposeDto, QuestionDto, RequirementDto, StageDto, TrendDto, VerdictDto } from '@dmi/api-contract';
import type { CommentDto, InboxItemDto, InboxSendBody, AnswerBody, AnswerDto, AnswerJobDto, GuestItemDto, GuestSearchHitDto, CreateShareBody, OpenShareDto, ShareDto, PutLayoutBody, UniverseDto, UniverseVectorsDto, CategoryNodeDto, AdminSettingsDto, AiModeDto, JobDto, UsageSummaryDto, UsageReportDto, ExportManifestDto, RestoreMetaDto, CategoryDto, ChunkInputDto, SearchResponse, InviteDto, ItemDto, ItemMetaDto, MemberDto, PatchMeBody, PublicUserDto, SignupBody } from '@dmi/api-contract';

/** 화면이 바깥 세계를 부르는 포트 (10장). HTTP 구현과 가짜 구현이 있다 */
export interface ApiClient {
  me(): Promise<PublicUserDto | null>;
  login(email: string, password: string): Promise<PublicUserDto>;
  signup(b: SignupBody): Promise<PublicUserDto>;
  logout(): Promise<void>;
  patchMe(b: PatchMeBody): Promise<PublicUserDto>;
  /** 다른 기기의 로그인은 끊기고 이 기기는 그대로 */
  changePassword(current: string, next: string): Promise<void>;
  /** 탈퇴 (FR-37). 되돌릴 수 없다 */
  deleteAccount(b: { password: string; email: string }): Promise<{ finished: boolean }>;
  items: {
    precheck(a: { sha256: string; size: number; storeOriginal: boolean }): Promise<{ duplicate: ItemDto | null; error: { code: string; params?: Record<string, string | number | boolean> } | null }>;
    create(a: { meta: ItemMetaDto; chunks: ChunkInputDto[]; storeOriginal: boolean; restore?: RestoreMetaDto; purpose?: PurposeDto }): Promise<{ item: ItemDto; duplicate: boolean; needsFile: boolean }>;
    appendChunks(id: string, start: number, chunks: ChunkInputDto[], total?: number): Promise<void>;
    uploadFile(id: string, file: Blob): Promise<void>;
    list(q?: { limit?: number; cursor?: string | null }): Promise<{ items: ItemDto[]; nextCursor: string | null }>;
    get(id: string): Promise<ItemDto>;
    chunks(id: string): Promise<{ id: string; ord: number; text: string; locator: Record<string, string | number> }[]>;
    comments(id: string): Promise<CommentDto[]>;
    addComment(id: string, body: string): Promise<CommentDto>;
    deleteComment(id: string, commentId: string): Promise<void>;
    related(id: string): Promise<{ item: ItemDto; score: number | null }[]>;
    /** 원본 주소 (미리보기·내려받기) */
    fileUrl(id: string, download?: boolean): string;
    /** 원본 바이트 (내보내기용). 없으면 not_found */
    fileBytes(id: string): Promise<Uint8Array>;
    update(id: string, p: { title?: string; categoryId?: string | null; newCategory?: string; tags?: string[]; memo?: string }): Promise<ItemDto>;
    trash(id: string): Promise<void>;
    restore(id: string): Promise<void>;
    purge(id: string): Promise<void>;
    listTrash(): Promise<ItemDto[]>;
  };
  /** 요약 답변 (FR-20): 러너에 맡겨졌으면 pending + jobId */
  inbox: {
    list(): Promise<InboxItemDto[]>;
    approve(id: string): Promise<void>;
    reject(id: string): Promise<void>;
  };
  reclassify(ids: string[]): Promise<{ queued: number; skipped: number }>;
  answer(b: AnswerBody): Promise<AnswerDto>;
  answerJob(id: string): Promise<AnswerJobDto>;
  search(q: { q: string; kind?: string; from?: number; to?: number; category?: string; tag?: string }): Promise<SearchResponse>;
  categories(): Promise<CategoryDto[]>;
  categoryTree(): Promise<{ tree: CategoryNodeDto[]; uncategorized: number; all: number }>;
  renameCategory(id: string, name: string): Promise<void>;
  mergeCategory(id: string, into: string): Promise<{ moved: number }>;
  library(q: { category?: string; kind?: string; cursor?: string | null; limit?: number }): Promise<{ items: ItemDto[]; nextCursor: string | null }>;
  universe(q: { level: 'universe' } | { level: 'stars' } | { level: 'cluster'; id: string }): Promise<UniverseDto>;
  universeVectors(q: { cursor?: number; limit?: number }): Promise<UniverseVectorsDto>;
  saveLayout(b: PutLayoutBody): Promise<{ saved: number }>;
  shares: {
    create(b: CreateShareBody): Promise<ShareDto>;
    list(): Promise<ShareDto[]>;
    revoke(id: string): Promise<void>;
    /** 공유 링크 열기 (로그인 없이도) */
    open(token: string): Promise<OpenShareDto>;
    /** 공유 범위 안에서만: 목록·항목·검색·원본 주소 (OpenShare) */
    items(token: string, cursor?: string | null): Promise<{ items: GuestItemDto[]; nextCursor: string | null }>;
    item(token: string, id: string): Promise<{ item: GuestItemDto; chunks: { id: string; ord: number; text: string; locator: Record<string, string | number> }[] }>;
    search(token: string, q: string): Promise<{ words: string[]; results: GuestSearchHitDto[] }>;
    fileUrl(token: string, id: string, download?: boolean): string;
    /** 받은 자료함으로 보내기 (게스트, FR-27) */
    inbox(token: string, b: InboxSendBody): Promise<{ itemId: string | null; needsFile: boolean }>;
    inboxFile(token: string, itemId: string, file: File): Promise<void>;
    comments(token: string, itemId: string): Promise<CommentDto[]>;
    addComment(token: string, itemId: string, b: { body: string; name?: string }): Promise<CommentDto>;
  };
  usage(): Promise<UsageSummaryDto>;
  /** 사용량 대시보드 (FR-29): 최근 며칠의 호출·토큰·뉴런 */
  usageReport(days?: number): Promise<UsageReportDto>;
  /** 전체 내보내기 목록 (FR-31) */
  exportManifest(): Promise<ExportManifestDto>;
  setAiMode(mode: AiModeDto): Promise<AiModeDto>;
  jobs(): Promise<JobDto[]>;
  retryJob(id: string): Promise<void>;
  /** 취업 준비 (설계서 8장) */
  career: CareerApi;
  admin: {
    invites(): Promise<InviteDto[]>;
    createInvite(): Promise<InviteDto>;
    members(): Promise<MemberDto[]>;
    setMemberStatus(id: string, status: MemberDto['status']): Promise<MemberDto>;
    settings(): Promise<AdminSettingsDto>;
    patchSettings(p: Partial<AdminSettingsDto>): Promise<AdminSettingsDto>;
  };
}

export interface CareerApi {
  postings(): Promise<PostingCardDto[]>;
  posting(id: string): Promise<PostingDetailDto>;
  patchPosting(id: string, p: Partial<Pick<PostingDto, 'company' | 'role' | 'employment' | 'deadline'>>): Promise<PostingDto>;
  patchRequirement(id: string, p: Partial<Pick<RequirementDto, 'kind' | 'competencyId' | 'text'>>): Promise<RequirementDto>;
  gap(postingId: string): Promise<GapDto>;
  setMatch(requirementId: string, verdict: VerdictDto, experienceId: string | null): Promise<MatchDto>;
  interview(postingId: string): Promise<InterviewDto>;
  /** 질문 다시 만들기 (답을 쓴 질문은 남긴다) */
  refreshInterview(postingId: string): Promise<InterviewDto>;
  /** GitHub 공개 저장소 목록·점검 (포트폴리오) */
  githubRepos(login: string): Promise<GithubRepoDto[]>;
  /** 공공기관 실제 공고 (인증키가 없으면 public_jobs_off) */
  publicJobs(q: { q?: string; it?: boolean; newcomer?: boolean; forMe?: boolean }): Promise<PublicJobsDto>;
  githubReport(owner: string, name: string, postingId?: string): Promise<RepoReportDto>;
  answer(questionId: string, answer: string): Promise<QuestionDto>;
  move(postingId: string, stage: StageDto, memo?: string): Promise<ApplicationDto>;
  experiences(): Promise<ExperienceDto[]>;
  experience(id: string): Promise<ExperienceDto>;
  createExperience(b: ExperienceBody & { title: string }): Promise<ExperienceDto>;
  patchExperience(id: string, b: ExperienceBody): Promise<ExperienceDto>;
  deleteExperience(id: string): Promise<void>;
  competencies(): Promise<CompetencyDto[]>;
  map(postingId?: string): Promise<MapNodeDto[]>;
  trends(role?: string): Promise<TrendDto[]>;
  /** 자료의 용도 (공고·경험·기타). 취업 준비에 안 쓰는 자료면 null */
  doc(itemId: string): Promise<CareerDocDto | null>;
  setPurpose(itemId: string, purpose: PurposeDto): Promise<CareerDocDto>;
  /** 자소서 도우미: 문항에 맞는 경험 카드와 초안 점검 (글을 대신 쓰지 않음) */
  essay(b: EssayBody): Promise<EssayDto>;
  mergeCompetency(id: string, into: string): Promise<CompetencyDto[]>;
  /** 오늘 할 일 추천 (이유와 함께) */
  today(): Promise<TodayActionDto[]>;
  /** 공고 맞춤 추천: 비슷한 공고, 부족한 역량을 메울 내 자료 */
  recommend(postingId: string): Promise<RecommendDto>;
  /** 꼬리질문 훈련: 지금까지 문답을 보내면 다음 꼬리질문과 디테일 점검 */
  drill(b: DrillBody): Promise<DrillDto>;
  /** 20분 모의 대화 순서 */
  practice(postingId?: string, style?: PracticeStyleDto): Promise<PracticeSegmentDto[]>;
  /** 대화 연습 메모 (최신순) */
  notes(): Promise<PracticeNoteDto[]>;
  addNote(b: PracticeNoteBody): Promise<PracticeNoteDto>;
  deleteNote(id: string): Promise<void>;
}

export class ApiError extends Error {
  constructor(public code: string, public params: Record<string, string | number | boolean> = {}, public status = 0) {
    super(code);
  }
}

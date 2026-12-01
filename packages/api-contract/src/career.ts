/** 취업 준비 API 계약 (설계서 8장). 요청 본문은 zod로 검사하고, 응답은 화면이 쓰는 모양 그대로 */
import { z } from 'zod';

export const stage = z.enum(['interested', 'applied', 'document_passed', 'aptitude', 'interview', 'final']);
export const verdict = z.enum(['met', 'partial', 'missing']);
export const reqKind = z.enum(['must', 'pref']);

const short = (n: number) => z.string().trim().max(n);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);

export const purposeBody = z.object({ purpose: z.enum(['posting', 'experience', 'other']) });
export const patchPostingBody = z.object({ company: short(80), role: short(80), employment: short(40), deadline: ymd.nullable() }).partial();
export const patchRequirementBody = z.object({ kind: reqKind, competencyId: z.string().max(80).nullable(), text: short(300).min(1) }).partial();
export const matchBody = z.object({ verdict, experienceId: z.string().max(200).nullable().default(null) });
export const answerQuestionBody = z.object({ answer: z.string().max(3000) });
export const applicationBody = z.object({ stage, memo: z.string().max(1000).optional() });
const starText = short(1500);
export const experienceBody = z.object({
  title: short(80).min(1), period: short(40), role: short(80), s: starText, t: starText, a: starText, r: starText,
  skills: z.array(short(40).min(1)).max(20), competencyIds: z.array(z.string().max(80)).max(10),
}).partial();
export const createExperienceBody = experienceBody.required({ title: true });
export const essayBody = z.object({ question: z.string().trim().min(1).max(1000), postingId: z.string().max(200).optional(), limit: z.number().int().min(50).max(5000).default(700), draft: z.string().max(10_000).optional() });
export const drillBody = z.object({ experienceId: z.string().max(200).optional(), chain: z.array(z.object({ q: z.string().max(300), a: z.string().max(3000) })).max(6).default([]) });
export type DrillBody = z.input<typeof drillBody>;
/** 대화 연습 메모 */
export const practiceNoteBody = z.object({ text: z.string().trim().min(1).max(1000), mode: z.enum(['drill', 'mock']), context: z.string().max(300).nullable().optional() });
export type PracticeNoteBody = z.input<typeof practiceNoteBody>;
export interface PracticeNoteDto { id: string; text: string; mode: 'drill' | 'mock'; context: string | null; createdAt: number }
export const mergeBody = z.object({ into: z.string().min(1).max(80) });
export type EssayBody = z.input<typeof essayBody>;

export type StageDto = z.infer<typeof stage>;
export type VerdictDto = z.infer<typeof verdict>;
export type ReqKindDto = z.infer<typeof reqKind>;
export type PurposeDto = z.infer<typeof purposeBody>['purpose'];
export type DecidedByDto = 'rules' | 'claude' | 'me';
export type ExperienceBody = z.infer<typeof experienceBody>;

export interface CompetencyDto { id: string; name: string; nameEn?: string; kind: 'common' | 'job'; aliases: string[] }
export interface ReadinessDto { score: number; must: { total: number; met: number; partial: number }; pref: { total: number; met: number; partial: number } }
export interface PostingDto { itemId: string; title: string; company: string; role: string; employment: string; deadline: string | null; stages: string[]; duties: string[]; updatedAt: number }
export interface RequirementDto { id: string; postingId: string; ord: number; text: string; kind: ReqKindDto; competencyId: string | null; chunkId: string; quote: string }
export interface ApplicationDto { postingId: string; stage: StageDto; dates: Partial<Record<StageDto, string>>; memo: string; updatedAt: number }
export interface PostingCardDto { posting: PostingDto; application: ApplicationDto; readiness: ReadinessDto; dDay: number | null; requirementCount: number }
export interface PostingDetailDto { posting: PostingDto; requirements: RequirementDto[]; application: ApplicationDto | null; doc: CareerDocDto | null }
export interface CareerDocDto { itemId: string; purpose: PurposeDto; status: 'pending' | 'done' | 'failed'; by: DecidedByDto | null }
export interface MatchDto { requirementId: string; experienceId: string | null; verdict: VerdictDto; reason: string; by: DecidedByDto; updatedAt: number }
export interface GapRowDto { requirement: RequirementDto; match: MatchDto | null; experience: { id: string; title: string } | null }
export interface GapDto { posting: PostingDto; rows: GapRowDto[]; readiness: ReadinessDto; nextSteps: string[]; by: DecidedByDto; refining: boolean; dDay: number | null }
export interface ExperienceDto {
  id: string; itemId: string | null; itemTitle: string | null; ord: number; title: string; period: string; role: string;
  star: { s: string; t: string; a: string; r: string }; skills: string[]; competencyIds: string[]; evidence: string[]; edited: string[]; updatedAt: number;
}
export interface QuestionDto { id: string; postingId: string; ord: number; text: string; kind: 'job' | 'experience' | 'attitude' | 'cs'; source: { requirementId?: string; experienceId?: string; csTopic?: string }; answer: string; feedback: string[]; by: DecidedByDto; updatedAt: number }
export interface InterviewDto { questions: QuestionDto[]; refining: boolean }
export interface MapNodeDto { competency: CompetencyDto; experiences: { id: string; title: string }[]; required: 'must' | 'pref' | null; demand: number }
export interface EssayDto { suggestions: { experience: { id: string; title: string; star: { s: string; t: string; a: string; r: string } }; score: number; competencyIds: string[]; forPosting: boolean }[]; feedback: string[] }
export type TodayKindDto = 'add_posting' | 'add_experience' | 'apply_deadline' | 'make_card' | 'fill_gap' | 'strengthen_card' | 'practice_interview';
export interface TodayActionDto { id: string; kind: TodayKindDto; score: number; target: { postingId?: string; experienceId?: string; itemId?: string }; params: Record<string, string | number> }
export interface RecommendDto {
  similar: { postingId: string; company: string; role: string; shared: string[]; score: number; dDay: number | null; readiness: number }[];
  materials: { itemId: string; title: string; competencyId: string; requirementId: string; requirement: string }[];
}
export type DetailKeyDto = 'self' | 'number' | 'tool' | 'why' | 'obstacle' | 'alternative' | 'lesson';
export interface DetailProfileDto { checks: Record<DetailKeyDto, boolean>; score: number; numbers: string[]; tools: string[] }
export interface DrillDto { next: string | null; start: string; level: number; profile: DetailProfileDto; gained: number; stuck: number; missing: DetailKeyDto[]; experienceId: string | null; cardMissing: DetailKeyDto[] }
export type PracticeStyleDto = 'standard' | 'tech' | 'personality' | 'executive';
export interface PracticeSegmentDto { key: 'life' | 'hardest' | 'role' | 'reverse' | 'design' | 'cs' | 'conflict' | 'failure' | 'value' | 'motive' | 'pressure' | 'assume' | 'future'; minutes: number; question: string; experienceId?: string; requirementId?: string }
export interface TrendDto { competencyId: string; name: string; count: number; postings: number }

/** GitHub 포트폴리오 (2026-12) */
/** 공공기관 실제 공고 (공공데이터포털 「재정경제부_공공기관 채용정보 조회서비스」) */
export interface PublicJobDto { id: string; institution: string; title: string; start: string | null; end: string | null; recruitType: string; hireTypes: string; regions: string; ncs: string; education: string; headcount: number | null; qualification: string; preference: string; process: string; url: string; homepage: string; ongoing: boolean; match?: { score: number; it: boolean; itTitle: boolean; shared: string[]; newcomer: boolean; degree: boolean } }
export interface PublicJobsDto { jobs: PublicJobDto[]; total: number; fetched: number; source: { name: string; portal: string; license: string; url: string }; forMe: boolean; experiences: number }
export interface GithubRepoDto { name: string; fullName: string; description: string; language: string | null; stars: number; fork: boolean; pushedAt: string; htmlUrl: string; topics: string[]; homepage: string | null }
export type RepoCheckIdDto = 'readme' | 'run' | 'stack' | 'visual' | 'story' | 'tests' | 'ci' | 'commits' | 'messages' | 'recent' | 'description' | 'own';
export interface RepoReportDto {
  repo: GithubRepoDto & { languages: Record<string, number>; readmeLength: number; commitCount: number };
  analysis: { checks: { id: RepoCheckIdDto; ok: boolean; detail?: string }[]; score: number; competencies: string[]; skills: string[]; languages: { name: string; pct: number }[] };
  posting: { id: string; title: string; shown: string[]; hidden: string[] } | null;
  draft: { title: string; period: string; role: string; star: { s: string; t: string; a: string; r: string }; skills: string[]; competencyIds: string[] };
}

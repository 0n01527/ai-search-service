import type { GithubRepoDto, PublicJobsDto, RepoReportDto, DrillDto, PracticeNoteDto, PracticeSegmentDto, RecommendDto, TodayActionDto, EssayDto, ApplicationDto, CareerDocDto, CompetencyDto, ExperienceDto, GapDto, InterviewDto, MapNodeDto, MatchDto, PostingCardDto, PostingDetailDto, PostingDto, QuestionDto, RequirementDto, TrendDto } from '@dmi/api-contract';
import type { CommentDto, InboxItemDto, AnswerDto, AnswerJobDto, OpenShareDto, ShareDto, UniverseDto, UniverseVectorsDto, CategoryNodeDto, AdminSettingsDto, AiModeDto, JobDto, UsageSummaryDto, UsageReportDto, ExportManifestDto, CategoryDto, InviteDto, ItemDto, MemberDto, SearchResponse } from '@dmi/api-contract';
import type { ApiClient } from './client';
import { ApiError } from './client';

const e = encodeURIComponent;

export function httpApiClient(base = ''): ApiClient {
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        ...init,
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-dmi-csrf': '1', ...(init.headers ?? {}) },
      });
    } catch {
      throw new ApiError('NETWORK');
    }
    if (res.status === 204) return undefined as T;
    const data = (await res.json().catch(() => null)) as { error?: { code: string; params?: Record<string, string | number | boolean> } } | null;
    if (!res.ok) throw new ApiError(data?.error?.code ?? 'INTERNAL', data?.error?.params ?? {}, res.status);
    return data as T;
  }
  return {
    async me() {
      try { return (await call<{ user: Awaited<ReturnType<ApiClient['login']>> }>('/api/me')).user; }
      catch (e) { if (e instanceof ApiError && e.code === 'UNAUTHENTICATED') return null; throw e; }
    },
    async login(email, password) { return (await call<{ user: Awaited<ReturnType<ApiClient['login']>> }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })).user; },
    async signup(b) { return (await call<{ user: Awaited<ReturnType<ApiClient['login']>> }>('/api/auth/signup', { method: 'POST', body: JSON.stringify(b) })).user; },
    async logout() { await call<void>('/api/auth/logout', { method: 'POST' }); },
    async changePassword(current, next) { await call<void>('/api/me/password', { method: 'POST', body: JSON.stringify({ current, next }) }); },
    deleteAccount: (b) => call<{ finished: boolean }>('/api/me/delete', { method: 'POST', body: JSON.stringify(b) }),
    async patchMe(b) { return (await call<{ user: Awaited<ReturnType<ApiClient['login']>> }>('/api/me', { method: 'PATCH', body: JSON.stringify(b) })).user; },
    items: {
      precheck: (a) => call('/api/items/precheck', { method: 'POST', body: JSON.stringify(a) }),
      create: (a) => call('/api/items', { method: 'POST', body: JSON.stringify(a) }),
      appendChunks: async (id, start, chunks, total) => { await call(`/api/items/${encodeURIComponent(id)}/chunks`, { method: 'POST', body: JSON.stringify({ start, chunks, total }) }); },
      uploadFile: async (id, file) => { await call<void>(`/api/items/${encodeURIComponent(id)}/file`, { method: 'PUT', body: file, headers: { 'content-type': file.type || 'application/octet-stream' } }); },
      list: (q = {}) => call(`/api/items?limit=${q.limit ?? 30}${q.cursor ? `&cursor=${encodeURIComponent(q.cursor)}` : ''}`),
      get: async (id) => (await call<{ item: ItemDto }>(`/api/items/${encodeURIComponent(id)}`)).item,
      comments: async (id) => (await call<{ comments: CommentDto[] }>(`/api/items/${encodeURIComponent(id)}/comments`)).comments,
      addComment: async (id, body) => (await call<{ comment: CommentDto }>(`/api/items/${encodeURIComponent(id)}/comments`, { method: 'POST', body: JSON.stringify({ body }) })).comment,
      deleteComment: async (id, cid) => { await call<void>(`/api/items/${encodeURIComponent(id)}/comments/${encodeURIComponent(cid)}`, { method: 'DELETE' }); },
      chunks: async (id) => (await call<{ chunks: { id: string; ord: number; text: string; locator: Record<string, string | number> }[] }>(`/api/items/${encodeURIComponent(id)}/chunks`)).chunks,
      related: async (id) => (await call<{ related: { item: ItemDto; score: number | null }[] }>(`/api/items/${encodeURIComponent(id)}/related`)).related,
      update: async (id, p) => (await call<{ item: ItemDto }>(`/api/items/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(p) })).item,
      trash: async (id) => { await call<void>(`/api/items/${encodeURIComponent(id)}/trash`, { method: 'POST' }); },
      restore: async (id) => { await call<void>(`/api/items/${encodeURIComponent(id)}/restore`, { method: 'POST' }); },
      purge: async (id) => { await call<void>(`/api/items/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
      listTrash: async () => (await call<{ items: ItemDto[] }>('/api/items?trashed=1&limit=100')).items,
      fileUrl: (id, download) => `${base}/api/items/${encodeURIComponent(id)}/file${download ? '?download=1' : ''}`,
      async fileBytes(id) {
        let res: Response;
        try { res = await fetch(`${base}/api/items/${encodeURIComponent(id)}/file`, { credentials: 'same-origin' }); } catch { throw new ApiError('NETWORK'); }
        if (!res.ok) throw new ApiError(res.status === 404 ? 'not_found' : res.status === 401 ? 'UNAUTHENTICATED' : 'INTERNAL', {}, res.status);
        return new Uint8Array(await res.arrayBuffer());
      },
    },
    inbox: {
      list: async () => (await call<{ items: InboxItemDto[] }>('/api/inbox')).items,
      approve: async (id) => { await call<void>(`/api/inbox/${encodeURIComponent(id)}/approve`, { method: 'POST' }); },
      reject: async (id) => { await call<void>(`/api/inbox/${encodeURIComponent(id)}/reject`, { method: 'POST' }); },
    },
    reclassify: (ids) => call('/api/items/reclassify', { method: 'POST', body: JSON.stringify({ ids }) }),
    answer: (b) => call<AnswerDto>('/api/answer', { method: 'POST', body: JSON.stringify(b) }),
    answerJob: (id) => call<AnswerJobDto>(`/api/jobs/${encodeURIComponent(id)}`),
    search: (q) => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
      return call<SearchResponse>(`/api/search?${p}`);
    },
    categories: async () => (await call<{ categories: CategoryDto[] }>('/api/categories')).categories,
    categoryTree: () => call<{ tree: CategoryNodeDto[]; uncategorized: number; all: number }>('/api/categories/tree'),
    renameCategory: async (id, name) => { await call<void>(`/api/categories/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }); },
    mergeCategory: (id, into) => call<{ moved: number }>(`/api/categories/${encodeURIComponent(id)}/merge`, { method: 'POST', body: JSON.stringify({ into }) }),
    universe: (q) => call<UniverseDto>(`/api/universe?level=${q.level}${q.level === 'cluster' ? `&id=${encodeURIComponent(q.id)}` : ''}`),
    universeVectors: (q) => call<UniverseVectorsDto>(`/api/universe/vectors?cursor=${q.cursor ?? 0}&limit=${q.limit ?? 200}`),
    saveLayout: (b) => call<{ saved: number }>('/api/universe/layout', { method: 'PUT', body: JSON.stringify(b) }),
    shares: {
      create: async (b) => (await call<{ share: ShareDto }>('/api/shares', { method: 'POST', body: JSON.stringify(b) })).share,
      list: async () => (await call<{ shares: ShareDto[] }>('/api/shares')).shares,
      revoke: async (id) => { await call<void>(`/api/shares/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
      open: async (token) => (await call<{ share: OpenShareDto }>(`/api/s/${encodeURIComponent(token)}`)).share,
      items: (token, cursor) => call(`/api/s/${encodeURIComponent(token)}/items${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
      item: (token, id) => call(`/api/s/${encodeURIComponent(token)}/items/${encodeURIComponent(id)}`),
      search: (token, q) => call(`/api/s/${encodeURIComponent(token)}/search?q=${encodeURIComponent(q)}`),
      inbox: (token, b) => call(`/api/s/${encodeURIComponent(token)}/inbox`, { method: 'POST', body: JSON.stringify(b) }),
      comments: async (token, id) => (await call<{ comments: CommentDto[] }>(`/api/s/${encodeURIComponent(token)}/items/${encodeURIComponent(id)}/comments`)).comments,
      addComment: async (token, id, b) => (await call<{ comment: CommentDto }>(`/api/s/${encodeURIComponent(token)}/items/${encodeURIComponent(id)}/comments`, { method: 'POST', body: JSON.stringify(b) })).comment,
      inboxFile: async (token, id, file) => { await call<void>(`/api/s/${encodeURIComponent(token)}/inbox/${encodeURIComponent(id)}/file`, { method: 'PUT', body: file, headers: { 'content-type': file.type || 'application/octet-stream' } }); },
      fileUrl: (token, id, download) => `${base}/api/s/${encodeURIComponent(token)}/items/${encodeURIComponent(id)}/file${download ? '?download=1' : ''}`,
    },
    library: (q) => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
      return call<{ items: ItemDto[]; nextCursor: string | null }>(`/api/library?${p}`);
    },
    usage: () => call<UsageSummaryDto>('/api/usage/summary'),
    exportManifest: () => call<ExportManifestDto>('/api/export'),
    usageReport: (days = 7) => call<UsageReportDto>(`/api/usage?days=${days}`),
    setAiMode: async (mode) => (await call<{ mode: AiModeDto }>('/api/me/ai-mode', { method: 'PUT', body: JSON.stringify({ mode }) })).mode,
    jobs: async () => (await call<{ jobs: JobDto[] }>('/api/jobs')).jobs,
    retryJob: async (id) => { await call<void>(`/api/jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' }); },
    career: {
      postings: async () => (await call<{ postings: PostingCardDto[] }>('/api/career/postings')).postings,
      posting: (id) => call<PostingDetailDto>(`/api/career/postings/${e(id)}`),
      patchPosting: async (id, p) => (await call<{ posting: PostingDto }>(`/api/career/postings/${e(id)}`, { method: 'PATCH', body: JSON.stringify(p) })).posting,
      patchRequirement: async (id, p) => (await call<{ requirement: RequirementDto }>(`/api/career/requirements/${e(id)}`, { method: 'PATCH', body: JSON.stringify(p) })).requirement,
      gap: (id) => call<GapDto>(`/api/career/postings/${e(id)}/gap`),
      setMatch: async (rid, verdict, experienceId) => (await call<{ match: MatchDto }>(`/api/career/matches/${e(rid)}`, { method: 'PUT', body: JSON.stringify({ verdict, experienceId }) })).match,
      interview: (id) => call<InterviewDto>(`/api/career/postings/${e(id)}/interview`, { method: 'POST' }),
      publicJobs: (q) => call<PublicJobsDto>(`/api/career/public-jobs?q=${e(q.q ?? '')}${q.it ? '&it=1' : ''}${q.newcomer ? '&newcomer=1' : ''}${q.forMe ? '&me=1' : ''}`),
      githubRepos: async (login) => (await call<{ repos: GithubRepoDto[] }>(`/api/career/github/users/${e(login)}`)).repos,
      githubReport: (owner, name, postingId) => call<RepoReportDto>(`/api/career/github/repos/${e(owner)}/${e(name)}${postingId ? `?posting=${e(postingId)}` : ''}`),
      refreshInterview: (id) => call<InterviewDto>(`/api/career/postings/${e(id)}/interview/refresh`, { method: 'POST' }),
      answer: async (qid, answer) => (await call<{ question: QuestionDto }>(`/api/career/questions/${e(qid)}/answer`, { method: 'PUT', body: JSON.stringify({ answer }) })).question,
      move: async (id, stage, memo) => (await call<{ application: ApplicationDto }>(`/api/career/applications/${e(id)}`, { method: 'PUT', body: JSON.stringify({ stage, memo }) })).application,
      experiences: async () => (await call<{ experiences: ExperienceDto[] }>('/api/career/experiences')).experiences,
      experience: async (id) => (await call<{ experience: ExperienceDto }>(`/api/career/experiences/${e(id)}`)).experience,
      createExperience: async (b) => (await call<{ experience: ExperienceDto }>('/api/career/experiences', { method: 'POST', body: JSON.stringify(b) })).experience,
      patchExperience: async (id, b) => (await call<{ experience: ExperienceDto }>(`/api/career/experiences/${e(id)}`, { method: 'PATCH', body: JSON.stringify(b) })).experience,
      deleteExperience: async (id) => { await call<void>(`/api/career/experiences/${e(id)}`, { method: 'DELETE' }); },
      competencies: async () => (await call<{ competencies: CompetencyDto[] }>('/api/career/competencies')).competencies,
      map: async (id) => (await call<{ nodes: MapNodeDto[] }>(`/api/career/map${id ? `?posting=${e(id)}` : ''}`)).nodes,
      trends: async (role) => (await call<{ trends: TrendDto[] }>(`/api/career/trends${role ? `?role=${e(role)}` : ''}`)).trends,
      async doc(id) {
        try { return (await call<{ doc: CareerDocDto }>(`/api/career/docs/${e(id)}`)).doc; }
        catch (x) { if (x instanceof ApiError && x.code === 'not_found') return null; throw x; }
      },
      drill: (b) => call<DrillDto>('/api/career/drill', { method: 'POST', body: JSON.stringify(b) }),
      notes: async () => (await call<{ notes: PracticeNoteDto[] }>('/api/career/practice/notes')).notes,
      addNote: (b) => call<PracticeNoteDto>('/api/career/practice/notes', { method: 'POST', body: JSON.stringify(b) }),
      deleteNote: async (id) => { await call<void>(`/api/career/practice/notes/${e(id)}`, { method: 'DELETE' }); },
      practice: async (id, style) => { const q = new URLSearchParams(); if (id) q.set('posting', id); if (style && style !== 'standard') q.set('style', style); const s = q.toString(); return (await call<{ segments: PracticeSegmentDto[] }>(`/api/career/practice${s ? `?${s}` : ''}`)).segments; },
      today: async () => (await call<{ actions: TodayActionDto[] }>('/api/career/today')).actions,
      recommend: (id) => call<RecommendDto>(`/api/career/postings/${e(id)}/recommend`),
      essay: (b) => call<EssayDto>('/api/career/essay', { method: 'POST', body: JSON.stringify(b) }),
      mergeCompetency: async (id, into) => (await call<{ competencies: CompetencyDto[] }>(`/api/career/competencies/${e(id)}/merge`, { method: 'POST', body: JSON.stringify({ into }) })).competencies,
      setPurpose: async (id, purpose) => (await call<{ doc: CareerDocDto }>(`/api/career/docs/${e(id)}/purpose`, { method: 'PUT', body: JSON.stringify({ purpose }) })).doc,
    },
    admin: {
      invites: async () => (await call<{ invites: InviteDto[] }>('/api/admin/invites')).invites,
      createInvite: async () => (await call<{ invite: InviteDto }>('/api/admin/invites', { method: 'POST' })).invite,
      members: async () => (await call<{ members: MemberDto[] }>('/api/admin/members')).members,
      setMemberStatus: async (id, status) => (await call<{ member: MemberDto }>(`/api/admin/members/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) })).member,
      settings: async () => (await call<{ settings: AdminSettingsDto }>('/api/admin/settings')).settings,
      patchSettings: async (p) => (await call<{ settings: AdminSettingsDto }>('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(p) })).settings,
    },
  };
}

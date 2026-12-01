/**
 * 공공기관 실제 채용공고 (2026-12): 공공데이터포털 「재정경제부_공공기관 채용정보 조회서비스」(data.go.kr 15125273).
 * 잡알리오(job.alio.go.kr)에 올라오는 공공기관 채용공시를 공식 오픈API로 받는다. 웹 페이지를 긁지 않는다.
 * 이용허락범위 "제한 없음"·무료. 그래도 가져온 공고마다 출처와 원문 링크를 남긴다.
 * 인증키는 사용자가 공공데이터포털에서 직접 발급받아 .env(DATA_GO_KR_KEY)에 넣는다. 키가 없으면 이 기능만 꺼진다.
 */
import { tagCompetencies } from './competencies';
export const PUBLIC_JOBS_SOURCE = {
  name: '재정경제부_공공기관 채용정보 조회서비스',
  portal: '공공데이터포털',
  license: '이용허락범위 제한 없음',
  url: 'https://www.data.go.kr/data/15125273/openapi.do',
} as const;

export interface PublicJob {
  id: string;
  institution: string;
  title: string;
  /** YYYY-MM-DD */
  start: string | null;
  end: string | null;
  recruitType: string;
  hireTypes: string;
  regions: string;
  ncs: string;
  education: string;
  headcount: number | null;
  qualification: string;
  preference: string;
  process: string;
  /** 잡알리오 공고 상세 (원문) */
  url: string;
  /** 기관 홈페이지 (API의 srcUrl) */
  homepage: string;
  ongoing: boolean;
}

export class PublicJobsError extends Error {
  constructor(readonly code: 'public_jobs_key' | 'public_jobs_rate' | 'public_jobs_failed') { super(code); }
}

/** 날짜 "20261215" · "2026-12-15" · "2026.12.15" → "2026-12-15" */
export function ymd(v: unknown): string | null {
  const m = String(v ?? '').replace(/\D/gu, '').match(/^(\d{4})(\d{2})(\d{2})/u);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
const str = (v: unknown, max = 2000): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/\r/gu, '').replace(/^None$/u, '').replace(/[ \t]+/gu, ' ').trim().slice(0, max);

/** 응답 한 줄 → PublicJob. 필드가 빠져 있어도 깨지지 않는다 */
export function toPublicJob(r: Record<string, unknown>): PublicJob | null {
  const id = str(r.recrutPblntSn, 40);
  const title = str(r.recrutPbancTtl, 300);
  if (!id || !title) return null;
  const n = Number(r.recrutNope);
  const src = str(r.srcUrl, 500);
  return {
    id,
    institution: str(r.instNm, 120),
    title,
    start: ymd(r.pbancBgngYmd),
    end: ymd(r.pbancEndYmd),
    recruitType: str(r.recrutSeNm, 60),
    hireTypes: str(r.hireTypeNmLst, 120),
    regions: str(r.workRgnNmLst, 200),
    ncs: str(r.ncsCdNmLst, 300),
    education: str(r.acbgCondNmLst, 120),
    headcount: Number.isFinite(n) && n > 0 ? n : null,
    qualification: str(r.aplyQlfcCn),
    // 우대 조건(짧은 요약)과 우대 내용(자세한 글)이 따로 온다
    preference: [...new Set([str(r.prefCondCn), str(r.prefCn)].filter((x) => x && x !== 'None'))].join('\n'),
    process: str(r.scrnprcdrMthdExpln, 1000),
    // 원문은 잡알리오 공고 상세. srcUrl은 기관 홈페이지라 따로 둔다(http(s)만)
    url: `https://job.alio.go.kr/recruitview.do?idx=${encodeURIComponent(id)}`,
    homepage: /^https?:\/\//iu.test(src) ? src : '',
    ongoing: str(r.ongoingYn, 2).toUpperCase() !== 'N',
  };
}

/** 응답 본문(JSON 또는 게이트웨이 오류 XML) → 공고 목록. 인증·한도 오류는 코드로 던진다 */
export function parsePublicJobs(body: string): { jobs: PublicJob[]; total: number } {
  const t = body.trim();
  if (!t.startsWith('{')) {
    // 공공데이터포털 게이트웨이는 인증 오류를 XML로 돌려준다 (요청이 JSON이어도)
    if (/SERVICE_KEY|SERVICE_ACCESS_DENIED|PERMISSION_DENIED|DEADLINE_HAS_EXPIRED|returnReasonCode>\s*(20|30|31)\b/u.test(t)) throw new PublicJobsError('public_jobs_key');
    if (/LIMITED_NUMBER_OF_SERVICE_REQUESTS|returnReasonCode>\s*22\b/u.test(t)) throw new PublicJobsError('public_jobs_rate');
    throw new PublicJobsError('public_jobs_failed');
  }
  let j: Record<string, unknown>;
  try { j = JSON.parse(t) as Record<string, unknown>; } catch { throw new PublicJobsError('public_jobs_failed'); }
  const code = Number(j.resultCode ?? 200);
  if (code !== 200 && code !== 0) throw new PublicJobsError(code === 401 || code === 403 ? 'public_jobs_key' : 'public_jobs_failed');
  const body2 = (j.response as { body?: { items?: { item?: unknown }; totalCount?: unknown } } | undefined)?.body;
  const raw = Array.isArray(j.result) ? j.result : Array.isArray(body2?.items?.item) ? body2!.items!.item as unknown[] : [];
  const jobs = raw.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object').map(toPublicJob).filter((x): x is PublicJob => x !== null);
  const total = Number(j.totalCount ?? body2?.totalCount ?? jobs.length);
  return { jobs, total: Number.isFinite(total) ? total : jobs.length };
}

/**
 * 컴퓨터공학 쪽 공고인지: NCS가 정보통신이거나, 제목(기관 이름은 뺀다)에 IT 직무 낱말.
 * "보안"만으로는 경비직, "개발"만으로는 기관 이름(○○개발)이 걸려서 더 좁은 낱말만 본다.
 */
const IT_WORDS = /(전산|정보\s*(기술|보안|화|시스템|통신)|\bIT\b|ICT|소프트웨어|\bSW\b|개발자|(웹|앱|SW|시스템|서비스|플랫폼|프로그램)\s*개발|프로그래|빅데이터|데이터\s*(분석|엔지니어|관리)|인공지능|\bAI\b|클라우드|네트워크|사이버|보안\s*(관제|엔지니어|운영))/iu;
export const isItJob = (j: PublicJob) => /정보\s*통신/u.test(j.ncs) || IT_WORDS.test(j.title.split(j.institution).join(' '));

export interface PublicJobFilter { q?: string; itOnly?: boolean; newcomer?: boolean; forMe?: boolean }
export function filterPublicJobs(jobs: PublicJob[], f: PublicJobFilter, today: string): PublicJob[] {
  const words = (f.q ?? '').toLowerCase().split(/\s+/u).filter(Boolean);
  return jobs
    .filter((j) => j.ongoing && (!j.end || j.end >= today))
    .filter((j) => !f.itOnly || isItJob(j))
    .filter((j) => !f.newcomer || /신입|무관/u.test(`${j.recruitType} ${j.title}`))
    .filter((j) => words.every((w) => `${j.title} ${j.institution} ${j.ncs} ${j.regions}`.toLowerCase().includes(w)))
    .sort((a, b) => (a.end ?? '9999').localeCompare(b.end ?? '9999'));
}

/**
 * 가져오기용 본문: 공고 분석기가 읽는 꼴(기업명·접수 기간·지원 자격·우대 사항)로 바꾸고
 * 맨 아래에 원문 링크와 출처·이용허락범위를 붙인다. 공고 문구는 바꾸지 않고 잘라 쓰지도 않는다(상한만 둔다).
 */
export function publicJobText(j: PublicJob): string {
  const meta = [
    j.recruitType && `채용 구분: ${j.recruitType}`,
    j.hireTypes && `고용 형태: ${j.hireTypes}`,
    j.regions && `근무지: ${j.regions}`,
    j.ncs && `직무(NCS): ${j.ncs}`,
    j.education && `학력: ${j.education}`,
    j.headcount && `모집 인원: ${j.headcount}명`,
  ].filter(Boolean);
  return [
    j.title,
    `기업명: ${j.institution}`,
    `접수 기간: ${j.start ?? '미정'} ~ ${j.end ?? '미정'}`,
    ...meta,
    '',
    j.qualification && `지원 자격\n${j.qualification}`,
    j.preference && `우대 사항\n${j.preference}`,
    j.process && `전형 절차\n${j.process}`,
    '',
    `원문: ${j.url}`,
    j.homepage && `기관 홈페이지: ${j.homepage}`,
    `출처: ${PUBLIC_JOBS_SOURCE.portal} 「${PUBLIC_JOBS_SOURCE.name}」 (${PUBLIC_JOBS_SOURCE.license})`,
  ].filter((x) => typeof x === 'string').join('\n').replace(/\n{3,}/gu, '\n\n').trim();
}

/** 바깥 API를 읽는 포트. 어댑터는 apis.data.go.kr 주소로 고정한다 */
export interface PublicJobsReader {
  /** 접수 중인 공고 한 쪽 (rows ≤ 100) */
  list(page: number, rows: number): Promise<{ jobs: PublicJob[]; total: number }>;
}

/**
 * 내 경험과 맞는 순 (2026-12): 경험 카드에 드러난 역량으로 공공기관 공고에 순서를 매긴다. AI 호출 없음.
 * 목록 API의 글은 짧아서(실제 200건 중 85%는 역량 낱말이 없다) 역량 겹침 하나로는 부족하다.
 * 그래서 세 신호를 더하고, 각 공고에 왜 위에 왔는지를 그대로 보여 준다.
 *  - 직무: 내 경험이 IT 쪽일 때, 공고 제목이 IT 직무면 +3, 여러 직무 중 정보통신이 끼어 있기만 하면 +1
 *  - 겹치는 역량: 공고 글(제목·직무 분류·자격·우대)에 나오는 역량 중 내 카드에 있는 것마다 +2
 *  - 신입 가능: +1
 *  - 석·박사를 요구하는 공고(박사후 연구원 등): −4, 정렬에서도 맨 뒤로 보낸다 (학부생·신입이 지원하기 어렵다)
 */
export interface PublicJobMatch { score: number; it: boolean; /** 제목부터 IT 직무 (아니면 직무 분류에 정보통신이 끼어 있을 뿐) */ itTitle: boolean; shared: string[]; newcomer: boolean; degree: boolean }
export interface MyProfile {
  /** 경험 카드에 드러난 역량 id → 이름 */
  have: Map<string, string>;
  /** 내 경험이 개발·데이터·CS·인프라 쪽인지 */
  it: boolean;
  /** 공고 글에서 역량을 찾을 사전 (사용자 역량 목록) */
  seeds: { key: string; name: string; aliases: string[] }[];
}
export function matchPublicJob(j: PublicJob, me: MyProfile): PublicJobMatch {
  const tags = tagCompetencies([j.title.split(j.institution).join(' '), j.ncs, j.qualification, j.preference].join('\n'), me.seeds);
  const shared = tags.filter((k) => me.have.has(k)).map((k) => me.have.get(k)!);
  const itTitle = me.it && IT_WORDS.test(j.title.split(j.institution).join(' '));
  const it = me.it && (itTitle || isItJob(j));
  const degree = /박사|석사/u.test(`${j.title} ${j.education}`) && !/학력\s*무관|학사|대졸/u.test(j.education);
  const newcomer = !degree && /신입|무관/u.test(`${j.recruitType} ${j.title}`);
  return { score: (itTitle ? 3 : it ? 1 : 0) + shared.length * 2 + (newcomer ? 1 : 0) - (degree ? 4 : 0), it, shared: shared.slice(0, 4), newcomer, degree, itTitle };
}

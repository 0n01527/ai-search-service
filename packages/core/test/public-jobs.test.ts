import { describe, expect, it } from 'vitest';
import { asChunkId, filterPublicJobs, isItJob, matchPublicJob, parsePostingRules, parsePublicJobs, publicJobText, publicJobs, PublicJobsError, toPublicJob, ymd, ALL_SEEDS } from '../src';
import type { CareerDeps, Experience, PublicJob, PublicJobsReader } from '../src';
import { aUser } from '@dmi/core/testing';
import { memoryCareer } from '@dmi/adapters-local';

const row = (p: Record<string, unknown> = {}) => ({
  recrutPblntSn: 290001, instNm: '한국예시공단', recrutPbancTtl: '2026년 하반기 신입사원(전산직) 채용', pbancBgngYmd: '20261125', pbancEndYmd: '20261210',
  recrutSeNm: '신입', hireTypeNmLst: '정규직', workRgnNmLst: '충남', ncsCdNmLst: '정보통신', acbgCondNmLst: '학력무관', recrutNope: 3,
  aplyQlfcCn: '정보처리기사 소지자\n공고일 기준 결격사유가 없는 자', prefCondCn: '정보보안 관련 자격 소지자', scrnprcdrMthdExpln: '서류-필기(NCS)-면접', srcUrl: 'https://job.alio.go.kr/recruitview.do?idx=290001', ongoingYn: 'Y', ...p,
});

describe('공공기관 공고 응답 해석', () => {
  it('JSON result 배열을 공고로 바꾼다', () => {
    const r = parsePublicJobs(JSON.stringify({ resultCode: 200, resultMsg: '성공', totalCount: 2, result: [row(), row({ recrutPblntSn: 290002, srcUrl: 'javascript:alert(1)' })] }));
    expect(r.total).toBe(2);
    expect(r.jobs[0]).toMatchObject({ id: '290001', institution: '한국예시공단', start: '2026-11-25', end: '2026-12-10', headcount: 3, ongoing: true });
    // 원문은 언제나 잡알리오 상세, srcUrl은 http(s)일 때만 기관 홈페이지로
    expect(r.jobs[0]!.url).toBe('https://job.alio.go.kr/recruitview.do?idx=290001');
    expect(r.jobs[0]!.homepage).toBe('https://job.alio.go.kr/recruitview.do?idx=290001');
    expect(r.jobs[1]!.homepage).toBe('');
  });
  it('실제 응답 꼴: 우대 두 칸을 합치고 \r·None을 지운다', () => {
    const j = toPublicJob(row({ srcUrl: 'https://www.ex.co.kr', prefCondCn: '직무관련 자격증 우대', prefCn: '자세한 내용은 공고문 참조', aplyQlfcCn: 'o 학력 제한 없음\r\no 결격사유 없는 자\r', scrnprcdrMthdExpln: 'None' }))!;
    expect(j.preference).toBe('직무관련 자격증 우대\n자세한 내용은 공고문 참조');
    expect(j.qualification).toBe('o 학력 제한 없음\no 결격사유 없는 자');
    expect(j.process).toBe('');
    expect(j.homepage).toBe('https://www.ex.co.kr');
    expect(publicJobText(j)).toContain('기관 홈페이지: https://www.ex.co.kr');
  });
  it('제목이나 번호가 없는 줄은 건너뛴다', () => {
    expect(toPublicJob({ instNm: 'x' })).toBeNull();
    expect(parsePublicJobs(JSON.stringify({ result: [null, 3, row()] })).jobs).toHaveLength(1);
  });
  it('response.body.items.item 꼴도 읽는다', () => {
    expect(parsePublicJobs(JSON.stringify({ response: { body: { totalCount: 1, items: { item: [row()] } } } })).jobs).toHaveLength(1);
  });
  it('게이트웨이 XML 오류: 키 문제와 한도를 구분한다', () => {
    const xml = (m: string, c: number) => `<OpenAPI_ServiceResponse><cmmMsgHeader><returnAuthMsg>${m}</returnAuthMsg><returnReasonCode>${c}</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`;
    expect(() => parsePublicJobs(xml('SERVICE_KEY_IS_NOT_REGISTERED_ERROR', 30))).toThrow(new PublicJobsError('public_jobs_key'));
    expect(() => parsePublicJobs(xml('LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR', 22))).toThrow(new PublicJobsError('public_jobs_rate'));
    expect(() => parsePublicJobs('<html>점검 중</html>')).toThrow(new PublicJobsError('public_jobs_failed'));
    expect(() => parsePublicJobs(JSON.stringify({ resultCode: 500, result: [] }))).toThrow(new PublicJobsError('public_jobs_failed'));
  });
  it('날짜 꼴', () => {
    expect(ymd('2026.12.05')).toBe('2026-12-05');
    expect(ymd('')).toBeNull();
  });
});

describe('공공기관 공고 거르기', () => {
  const jobs = parsePublicJobs(JSON.stringify({ result: [
    row(),
    row({ recrutPblntSn: 2, recrutPbancTtl: '시설관리직 경력 채용', ncsCdNmLst: '건설', recrutSeNm: '경력', pbancEndYmd: '20261205' }),
    row({ recrutPblntSn: 3, recrutPbancTtl: '지난 공고', pbancEndYmd: '20261120' }),
    row({ recrutPblntSn: 4, recrutPbancTtl: '마감된 공고', ongoingYn: 'N' }),
  ] })).jobs;
  it('접수 중·마감 전만, 마감 빠른 순', () => {
    expect(filterPublicJobs(jobs, {}, '2026-12-01').map((j) => j.id)).toEqual(['2', '290001']);
  });
  it('IT 직무만, 신입만, 검색어', () => {
    expect(filterPublicJobs(jobs, { itOnly: true }, '2026-12-01').map((j) => j.id)).toEqual(['290001']);
    expect(filterPublicJobs(jobs, { newcomer: true }, '2026-12-01').map((j) => j.id)).toEqual(['290001']);
    expect(filterPublicJobs(jobs, { q: '시설' }, '2026-12-01').map((j) => j.id)).toEqual(['2']);
    expect(isItJob(jobs[1]!)).toBe(false);
  });
  it('IT 판별: 경비 "보안"·기관 이름 "개발"은 빼고, 전산·AI·정보보안은 넣는다', () => {
    const j = (t: string, inst = '한국예시공단', ncs = '사업관리') => toPublicJob(row({ recrutPbancTtl: t, instNm: inst, ncsCdNmLst: ncs }))!;
    expect(isItJob(j('2026년 임시직원 채용(간호사, 업무보조, 보안)'))).toBe(false);
    expect(isItJob(j('한국체육산업개발(주) 지원직 채용공고', '한국체육산업개발(주)'))).toBe(false);
    expect(isItJob(j('박사후 연수연구원(첨단방사선AI융합연구팀) 채용'))).toBe(true);
    expect(isItJob(j('전산직 신입 채용'))).toBe(true);
    expect(isItJob(j('정보보안 관제 인력 채용'))).toBe(true);
    expect(isItJob(j('시설 유지보수 채용', '한국예시공단', '정보통신'))).toBe(true);
  });
});

describe('가져오기 본문', () => {
  const j = toPublicJob(row()) as PublicJob;
  const text = publicJobText(j);
  it('원문 링크와 출처·이용허락범위가 끝에 붙는다', () => {
    expect(text).toContain('원문: https://job.alio.go.kr/recruitview.do?idx=290001');
    expect(text).toMatch(/출처: 공공데이터포털 「재정경제부_공공기관 채용정보 조회서비스」 \(이용허락범위 제한 없음\)$/u);
  });
  it('공고 분석기가 기관·마감일·지원 자격을 읽는다', () => {
    const p = parsePostingRules([{ id: asChunkId('pj:0'), text }], { title: j.title, today: '2026-12-01' });
    expect(p.company).toBe('한국예시공단');
    expect(p.deadline).toBe('2026-12-10');
    expect(p.requirements.some((r) => r.text.includes('정보처리기사'))).toBe(true);
  });
});

describe('공공기관 공고 유스케이스', () => {
  const now = Date.UTC(2026, 11, 1, 3);
  const deps = (reader?: PublicJobsReader) => ({ clock: { now: () => now }, publicJobs: reader }) as unknown as CareerDeps;
  it('키가 없으면 꺼짐', async () => {
    expect(await publicJobs(deps(), aUser(), {})).toMatchObject({ ok: false, error: { code: 'public_jobs_off' } });
  });
  it('100건이 넘으면 두 쪽까지만 받고, 같은 공고는 한 번만', async () => {
    const pages: number[] = [];
    const reader: PublicJobsReader = { async list(page) { pages.push(page); return { total: 250, jobs: [toPublicJob(row({ recrutPblntSn: page === 1 ? 1 : 2 }))!, toPublicJob(row({ recrutPblntSn: 1 }))!] }; } };
    const r = await publicJobs(deps(reader), aUser(), {});
    expect(pages).toEqual([1, 2]);
    expect(r.ok && r.value.jobs.map((j) => j.id).sort()).toEqual(['1', '2']);
    expect(r.ok && r.value.source.license).toBe('이용허락범위 제한 없음');
  });
  it('어댑터 오류는 코드로', async () => {
    const r = await publicJobs(deps({ async list() { throw new PublicJobsError('public_jobs_key'); } }), aUser(), {});
    expect(r).toMatchObject({ ok: false, error: { code: 'public_jobs_key' } });
  });
});

describe('내 경험과 맞는 순', () => {
  const seeds = ALL_SEEDS.map((x) => ({ key: x.key, name: x.name, aliases: x.aliases }));
  const name = (k: string) => ALL_SEEDS.find((x) => x.key === k)!.name;
  const sql = ALL_SEEDS.find((x) => x.kind === 'job' && /SQL/u.test(x.name))!.key;
  const me = { have: new Map([[sql, name(sql)]]), it: true, seeds };
  it('IT 직무 +3, 겹치는 역량 +2, 신입 +1, 이유를 그대로 돌려준다', () => {
    const j = toPublicJob(row({ recrutPbancTtl: '전산직 신입 채용', prefCondCn: 'SQL 활용 가능자 우대', recrutSeNm: '신입' }))!;
    const m = matchPublicJob(j, me);
    expect(m).toEqual({ score: 6, it: true, itTitle: true, shared: [name(sql)], newcomer: true, degree: false });
    // 제목은 IT가 아니고 직무 분류에 정보통신이 끼어 있을 뿐이면 +1
    const mixed = toPublicJob(row({ recrutPbancTtl: '시설운영 특수직 채용', ncsCdNmLst: '건설,정보통신', recrutSeNm: '경력', prefCondCn: '' }))!;
    expect(matchPublicJob(mixed, me)).toMatchObject({ it: true, itTitle: false, score: 1 });
  });
  it('석·박사 요구 공고는 −4, 신입 가산점도 없다', () => {
    const j = toPublicJob(row({ recrutPbancTtl: '박사후 연수연구원(AI융합연구팀) 채용', recrutSeNm: '신입+경력', acbgCondNmLst: '박사', prefCondCn: '' }))!;
    expect(matchPublicJob(j, me)).toMatchObject({ degree: true, newcomer: false, score: -1 });
    expect(matchPublicJob(toPublicJob(row({ acbgCondNmLst: '학력무관', recrutPbancTtl: '전산직(석사 우대)' }))!, me).degree).toBe(false);
  });
  it('내 경험이 IT가 아니면 IT 가산점은 없다', () => {
    const j = toPublicJob(row({ recrutPbancTtl: '전산직 경력 채용', recrutSeNm: '경력', prefCondCn: '' }))!;
    expect(matchPublicJob(j, { ...me, it: false }).score).toBe(0);
  });
  it('유스케이스: 경험 카드가 있으면 점수 순, 없으면 마감 순 그대로', async () => {
    const career = memoryCareer();
    const u = aUser();
    const reader: PublicJobsReader = { async list() { return { total: 2, jobs: [
      toPublicJob(row({ recrutPblntSn: 1, recrutPbancTtl: '시설관리 경력', ncsCdNmLst: '건설', recrutSeNm: '경력', prefCondCn: '', pbancEndYmd: '20261203' }))!,
      toPublicJob(row({ recrutPblntSn: 2, recrutPbancTtl: '전산직 신입', prefCondCn: 'SQL 우대', pbancEndYmd: '20261220' }))!,
      // 겹치는 역량이 많아 점수는 높아도 석·박사 요구라 맨 뒤
      toPublicJob(row({ recrutPblntSn: 3, recrutPbancTtl: '박사후 연구원(데이터·AI) 채용', acbgCondNmLst: '박사', prefCondCn: 'SQL, 데이터 분석', pbancEndYmd: '20261205' }))!,
    ] }; } };
    const d = { clock: { now: () => Date.UTC(2026, 11, 1, 3) }, publicJobs: reader, career, ids: { next: () => 'x' } } as unknown as CareerDeps;
    const none = await publicJobs(d, u, { forMe: true });
    expect(none.ok && [none.value.forMe, none.value.jobs.map((j) => j.id)]).toEqual([false, ['1', '3', '2']]);
    await career.saveExperience({ id: 'e1', userId: u.id, itemId: null, ord: 0, title: 'DB 팀 프로젝트', period: '', role: '', star: { s: '', t: '', a: '', r: '' }, skills: [], competencyIds: [sql], evidence: [], edited: [], updatedAt: 0 } as unknown as Experience);
    const r = await publicJobs(d, u, { forMe: true });
    expect(r.ok && [r.value.forMe, r.value.experiences, r.value.jobs.map((j) => j.id)]).toEqual([true, 1, ['2', '1', '3']]);
    expect(r.ok && r.value.jobs[0]!.match).toMatchObject({ it: true, newcomer: true });
  });
});

describe('실제 공공기관 공고 꼴 해석 (2026-12 실제 응답에서)', () => {
  const j = toPublicJob(row({
    instNm: '한국예시연구원', recrutPbancTtl: '[한국예시연구원] 임시직(AI 에이전트) 채용공고(1127)',
    aplyQlfcCn: '(공통)\no 해당 분야 학사 학위 이상 소지자\nㆍ정보보안 관련 자격 소지자\n※ 기타 자세한 사항은 붙임 공고문 파일 참조\n[우대]\nㆍ정보보안 분야 근무 경력 2년 이상',
    prefCondCn: '', prefCn: '', scrnprcdrMthdExpln: '서류전형-전문성 평가\n면접-종합 평가\n합격배수 등 기타 사항은 공고문을 확인해주시기 바랍니다.',
  }))!;
  const p = parsePostingRules([{ id: asChunkId('pj:0'), text: publicJobText(j) }], { title: j.title, today: '2026-12-01' });
  it('괄호 머리말·※ 안내는 빼고, 글머리 기호를 지우고, [우대] 아래는 우대', () => {
    expect(p.requirements.map((r) => [r.kind, r.text])).toEqual([
      ['must', '해당 분야 학사 학위 이상 소지자'],
      ['must', '정보보안 관련 자격 소지자'],
      ['pref', '정보보안 분야 근무 경력 2년 이상'],
    ]);
  });
  it('전형 절차에 안내 문장·원문 링크·출처가 섞이지 않는다', () => {
    expect(p.stages).toEqual(['서류전형-전문성 평가', '면접-종합 평가']);
  });
  it('직무 이름에 빈 괄호가 남지 않는다', () => {
    expect(p.role).toBe('임시직');
  });
});

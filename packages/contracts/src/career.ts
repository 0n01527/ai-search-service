/** CareerRepository 계약: 메모리·SQLite 어댑터가 모두 통과해야 한다 (설계서 10장) */
import { asChunkId, asItemId, asUserId } from '@dmi/core';
import type { CareerRepository, Experience, Requirement } from '@dmi/core';

const A = asUserId('u_a');
const B = asUserId('u_b');
const P = asItemId('it_post');
const req = (i: number, over: Partial<Requirement> = {}): Requirement => ({ id: `${P}:r${i}`, userId: A, postingId: P, ord: i, text: `요구 ${i}`, kind: i % 2 ? 'pref' : 'must', competencyId: 'sql', chunkId: asChunkId(`c${i}`), quote: `요구 ${i} 원문`, ...over });
const exp = (id: string, over: Partial<Experience> = {}): Experience => ({ id, userId: A, itemId: asItemId('it_exp'), ord: 0, title: `경험 ${id}`, period: '2025', role: '', star: { s: 's', t: 't', a: 'a', r: 'r' }, skills: ['SQL'], competencyIds: ['sql'], evidence: [asChunkId('c1')], edited: [], updatedAt: 1, ...over });

export function careerRepositoryContract(name: string, make: () => Promise<CareerRepository>) {
  describe(`CareerRepository 계약 (${name})`, () => {
    let r: CareerRepository;
    beforeEach(async () => { r = await make(); });

    it('자료 용도: 저장·조회·용도별 목록, 다른 사용자는 못 본다', async () => {
      await r.setDoc({ itemId: P, userId: A, purpose: 'posting', status: 'pending', by: null, updatedAt: 1 });
      await r.setDoc({ itemId: asItemId('it_exp'), userId: A, purpose: 'experience', status: 'done', by: 'rules', updatedAt: 2 });
      await r.setDoc({ itemId: P, userId: A, purpose: 'posting', status: 'done', by: 'claude', updatedAt: 3 });
      expect(await r.getDoc(A, P)).toMatchObject({ status: 'done', by: 'claude' });
      expect((await r.listDocs(A, 'posting')).map((d) => d.itemId)).toEqual([P]);
      expect(await r.listDocs(A)).toHaveLength(2);
      expect(await r.getDoc(B, P)).toBeNull();
    });

    it('역량: 넣고 바꾸고, 합치면 요구 항목·경험이 새 역량을 가리킨다', async () => {
      await r.upsertCompetency({ id: 'sql', userId: A, name: 'SQL', kind: 'job', aliases: ['mysql'] });
      await r.upsertCompetency({ id: 'job_x', userId: A, name: 'MariaDB', kind: 'job', aliases: [] });
      await r.upsertCompetency({ id: 'sql', userId: A, name: 'SQL·데이터베이스', nameEn: 'SQL', kind: 'job', aliases: ['mysql', 'db'] });
      expect((await r.listCompetencies(A)).find((c) => c.id === 'sql')).toMatchObject({ name: 'SQL·데이터베이스', nameEn: 'SQL', aliases: ['mysql', 'db'] });
      expect(await r.listCompetencies(B)).toEqual([]);
      await r.savePosting({ itemId: P, userId: A, company: 'C', role: 'R', employment: '', deadline: null, stages: [], duties: [], updatedAt: 1 }, [req(0, { competencyId: 'job_x' })]);
      await r.saveExperience(exp('e1', { competencyIds: ['job_x', 'sql'] }));
      await r.mergeCompetency(A, 'job_x', 'sql');
      expect((await r.listRequirements(A, P))[0]!.competencyId).toBe('sql');
      expect((await r.getExperience(A, 'e1'))!.competencyIds).toEqual(['sql']);
      expect((await r.listCompetencies(A)).map((c) => c.id)).toEqual(['sql']);
    });

    it('공고: 요구 항목을 통째로 바꾸면 이전 판정·분석이 지워진다', async () => {
      const post = { itemId: P, userId: A, company: '호서', role: '백엔드', employment: '신입', deadline: '2026-12-05', stages: ['서류', '면접'], duties: ['API 개발'], updatedAt: 1 };
      await r.savePosting(post, [req(0), req(1)]);
      expect(await r.getPosting(A, P)).toMatchObject({ company: '호서', stages: ['서류', '면접'], deadline: '2026-12-05' });
      expect((await r.listRequirements(A, P)).map((x) => [x.ord, x.kind, x.chunkId])).toEqual([[0, 'must', 'c0'], [1, 'pref', 'c1']]);
      await r.saveMatches(A, [{ requirementId: req(0).id, userId: A, experienceId: null, verdict: 'missing', reason: '', by: 'rules', updatedAt: 1 }]);
      await r.saveGapMeta({ postingId: P, userId: A, nextSteps: ['a'], by: 'rules', fingerprint: 'f', updatedAt: 1 });
      await r.savePosting({ ...post, role: '서버' }, [req(0, { text: '바뀜' })]);
      expect(await r.listMatches(A, P)).toEqual([]);
      expect(await r.getGapMeta(A, P)).toBeNull();
      expect((await r.listRequirements(A, P)).map((x) => x.text)).toEqual(['바뀜']);
      await r.updatePosting(A, P, { deadline: null, company: '새 회사' });
      expect(await r.getPosting(A, P)).toMatchObject({ deadline: null, company: '새 회사', role: '서버' });
      await r.updateRequirement(A, req(0).id, { kind: 'pref', competencyId: null });
      expect((await r.listRequirements(A, P))[0]).toMatchObject({ kind: 'pref', competencyId: null });
      expect(await r.listPostings(B)).toEqual([]);
      expect(await r.allRequirements(A)).toHaveLength(1);
    });

    it('경험 카드: 저장·수정·삭제, 다른 사용자는 못 본다', async () => {
      await r.saveExperience(exp('e1'));
      await r.saveExperience(exp('e1', { title: '고침', edited: ['title'], star: { s: '상황', t: '', a: '행동', r: '30% 단축' } }));
      expect(await r.getExperience(A, 'e1')).toMatchObject({ title: '고침', edited: ['title'], star: { r: '30% 단축' }, evidence: ['c1'] });
      expect(await r.getExperience(B, 'e1')).toBeNull();
      await r.saveExperience(exp('m1', { itemId: null }));
      expect((await r.listExperiences(A)).map((e) => e.id).sort()).toEqual(['e1', 'm1']);
      await r.deleteExperience(A, 'e1');
      expect((await r.listExperiences(A)).map((e) => e.id)).toEqual(['m1']);
    });

    it('판정: 같은 요구 항목은 마지막 것으로, 공고별 목록', async () => {
      await r.savePosting({ itemId: P, userId: A, company: '', role: '', employment: '', deadline: null, stages: [], duties: [], updatedAt: 1 }, [req(0), req(1)]);
      await r.saveMatches(A, [{ requirementId: req(0).id, userId: A, experienceId: 'e1', verdict: 'partial', reason: 'x', by: 'rules', updatedAt: 1 }]);
      await r.saveMatches(A, [{ requirementId: req(0).id, userId: A, experienceId: 'e1', verdict: 'met', reason: 'y', by: 'me', updatedAt: 2 }, { requirementId: req(1).id, userId: A, experienceId: null, verdict: 'missing', reason: '', by: 'claude', updatedAt: 2 }]);
      const ms = await r.listMatches(A, P);
      expect(ms.find((m) => m.requirementId === req(0).id)).toMatchObject({ verdict: 'met', by: 'me', reason: 'y' });
      expect(ms).toHaveLength(2);
      expect(await r.listMatches(B, P)).toEqual([]);
    });

    it('지원 현황과 면접 질문', async () => {
      await r.saveApplication({ postingId: P, userId: A, stage: 'interested', dates: { interested: '2026-11-27' }, memo: '', updatedAt: 1 });
      await r.saveApplication({ postingId: P, userId: A, stage: 'applied', dates: { interested: '2026-11-27', applied: '2026-11-28' }, memo: '메모', updatedAt: 2 });
      expect(await r.listApplications(A)).toEqual([{ postingId: P, userId: A, stage: 'applied', dates: { interested: '2026-11-27', applied: '2026-11-28' }, memo: '메모', updatedAt: 2 }]);
      const q = (i: number) => ({ id: `q${i}`, userId: A, postingId: P, ord: i, text: `질문 ${i}`, kind: 'job' as const, source: { requirementId: req(0).id }, answer: '', feedback: [], by: 'rules' as const, updatedAt: 1 });
      await r.replaceQuestions(A, P, [q(1), q(0)]);
      await r.replaceQuestions(A, P, [q(2), q(3)]);
      expect((await r.listQuestions(A, P)).map((x) => x.id)).toEqual(['q2', 'q3']);
      await r.saveQuestion({ ...q(2), answer: '답', feedback: ['좋아요'] });
      expect((await r.listQuestions(A, P))[0]).toMatchObject({ answer: '답', feedback: ['좋아요'], source: { requirementId: req(0).id } });
      expect(await r.listQuestions(B, P)).toEqual([]);
    });

    it('removeItem: 그 자료에서 나온 공고·요구·판정·질문·지원·카드만 지운다', async () => {
      await r.setDoc({ itemId: P, userId: A, purpose: 'posting', status: 'done', by: 'rules', updatedAt: 1 });
      await r.savePosting({ itemId: P, userId: A, company: '', role: '', employment: '', deadline: null, stages: [], duties: [], updatedAt: 1 }, [req(0)]);
      await r.saveMatches(A, [{ requirementId: req(0).id, userId: A, experienceId: null, verdict: 'missing', reason: '', by: 'rules', updatedAt: 1 }]);
      await r.saveApplication({ postingId: P, userId: A, stage: 'applied', dates: {}, memo: '', updatedAt: 1 });
      await r.replaceQuestions(A, P, [{ id: 'q', userId: A, postingId: P, ord: 0, text: 'x', kind: 'job', source: {}, answer: '', feedback: [], by: 'rules', updatedAt: 1 }]);
      await r.saveExperience(exp('e_from_post', { itemId: P }));
      await r.saveExperience(exp('manual', { itemId: null }));
      await r.removeItem(A, P);
      expect(await r.getDoc(A, P)).toBeNull();
      expect(await r.getPosting(A, P)).toBeNull();
      expect(await r.listRequirements(A, P)).toEqual([]);
      expect(await r.listMatches(A, P)).toEqual([]);
      expect(await r.listApplications(A)).toEqual([]);
      expect(await r.listQuestions(A, P)).toEqual([]);
      expect((await r.listExperiences(A)).map((e) => e.id)).toEqual(['manual']);
    });
  });
}

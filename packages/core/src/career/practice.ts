/** 대화형 면접 연습 유스케이스: 꼬리질문 훈련, 20분 모의 대화 순서 (LLM 0번, 저장하지 않음: 연습 기록은 브라우저에만) */
import { liveExperiences } from './live';
import type { ItemId, User } from '../domain/types';
import { err, ok } from '../domain/result';
import type { Result } from '../domain/result';
import { cardDepth, drillNext, drillStart, MAX_DRILL, practicePlan } from './drill';
import type { DetailKey, DrillStep, DrillTurn, PracticeSegment, PracticeStyle } from './drill';
import type { CareerDeps } from './usecases';

export interface DrillView extends DrillStep { start: string; experienceId: string | null; cardMissing: DetailKey[] }

/** chain이 비어 있으면 첫 질문만. 질문·답은 길이를 자른다 (화면이 보낸 것을 그대로 믿지 않음) */
export async function drillTurn(d: CareerDeps, user: User, a: { experienceId?: string; chain: DrillTurn[] }): Promise<Result<DrillView>> {
  const card = a.experienceId ? await d.career.getExperience(user.id, a.experienceId) : null;
  if (a.experienceId && !card) return err('not_found');
  const chain = a.chain.slice(0, MAX_DRILL).map((x) => ({ q: x.q.slice(0, 300), a: x.a.slice(0, 3000) }));
  const start = drillStart(user.locale, card ?? undefined);
  const step: DrillStep = chain.length ? drillNext(chain, user.locale) : { ...drillNext([], user.locale), next: start };
  return ok({ ...step, start, experienceId: card?.id ?? null, cardMissing: card ? cardDepth(card).missing : [] });
}

export async function practiceFor(d: CareerDeps, user: User, postingId?: ItemId, style: PracticeStyle = 'standard'): Promise<Result<PracticeSegment[]>> {
  const posting = postingId ? await d.career.getPosting(user.id, postingId) : null;
  if (postingId && !posting) return err('not_found');
  const must = postingId ? (await d.career.listRequirements(user.id, postingId)).filter((r) => r.kind === 'must').sort((x, y) => x.ord - y.ord) : [];
  return ok(practicePlan({ locale: user.locale, exps: await liveExperiences(d, user.id), must, style, company: posting?.company || undefined, role: posting?.role }));
}

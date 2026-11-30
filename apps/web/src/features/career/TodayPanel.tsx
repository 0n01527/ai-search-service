import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link } from 'react-router';
import type { TodayActionDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { careerKey } from './common';

const enc = encodeURIComponent;
/** 추천 하나를 문구·이유·이동할 곳으로. 문구는 종류마다, 이유는 값으로 */
function view(a: TodayActionDto): { title: string; why: string; to: string; cta: string } {
  const t = a.target;
  switch (a.kind) {
    case 'add_posting': return { title: 'career.today.add_posting.title', why: 'career.today.add_posting.why', to: '/postings', cta: 'career.today.add_posting.cta' };
    case 'add_experience': return { title: 'career.today.add_experience.title', why: 'career.today.add_experience.why', to: '/experiences', cta: 'career.today.add_experience.cta' };
    case 'apply_deadline': return { title: 'career.today.apply_deadline.title', why: 'career.today.apply_deadline.why', to: `/postings/${enc(t.postingId ?? '')}`, cta: 'career.today.open_posting' };
    case 'make_card': return { title: 'career.today.make_card.title', why: Number(a.params.pref) === 1 ? 'career.today.make_card.why_pref' : 'career.today.make_card.why', to: `/items/${enc(t.itemId ?? '')}`, cta: 'career.today.open_item' };
    case 'fill_gap': return { title: 'career.today.fill_gap.title', why: 'career.today.fill_gap.why', to: `/postings/${enc(t.postingId ?? '')}`, cta: 'career.today.open_gap' };
    case 'strengthen_card': return { title: 'career.today.strengthen_card.title', why: `career.today.strengthen_card.why.${a.params.field === 'r' || a.params.field === 'a' ? a.params.field : 'number'}`, to: `/experiences/${enc(t.experienceId ?? '')}`, cta: 'career.today.open_card' };
    case 'practice_interview': return { title: 'career.today.practice_interview.title', why: Number(a.params.left) < 0 ? 'career.today.practice_interview.why_new' : 'career.today.practice_interview.why', to: `/interview/${enc(t.postingId ?? '')}`, cta: 'career.today.practice_interview.cta' };
  }
}

/** 종류마다 왼쪽 타일 글자 (색은 CSS가 종류로 정한다) */
const GLYPH: Record<TodayActionDto['kind'], string> = { add_posting: '+', add_experience: '+', apply_deadline: 'D', make_card: '!', fill_gap: '!', strengthen_card: '↑', practice_interview: 'Q' };

/** 홈의 "오늘 할 일": 마감·준비도·빈 칸·면접 단계로 지금 하면 가장 좋은 일을 이유와 함께 (LLM 0번) */
export function TodayPanel() {
  const { api } = useContainer();
  const intl = useIntl();
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const q = useQuery({ queryKey: careerKey('today'), queryFn: () => api.career.today() });
  const card = useMutation({
    mutationFn: (itemId: string) => api.career.setPurpose(itemId, 'experience'),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['career'] }); toast(intl.formatMessage({ id: 'career.today.made' }), 'done'); },
    onError: (e) => toast(errText(e), 'error'),
  });
  const acts = q.data ?? [];
  return (
    <section className="today" aria-labelledby="today-h">
      <div className="section-h"><h2 id="today-h"><FormattedMessage id="career.today.title" /></h2><span className="muted small-note"><FormattedMessage id="career.today.note" /></span></div>
      {q.isPending && <p className="muted"><FormattedMessage id="common.loading" /></p>}
      {!q.isPending && !acts.length && <p className="muted"><FormattedMessage id="career.today.none" /></p>}
      <ol className="today-list">
        {acts.map((a) => {
          const v = view(a);
          return (
            <li key={a.id} className={`today-item k-${a.kind}`}>
              <span className="today-ic" aria-hidden="true">{GLYPH[a.kind]}</span>
              <div className="today-text">
                <h3>{intl.formatMessage({ id: v.title }, a.params)}</h3>
                <p>{intl.formatMessage({ id: v.why }, a.params)}</p>
              </div>
              <div className="row today-acts">
                {a.kind === 'make_card' && a.target.itemId && (
                  <button className="btn primary sm" disabled={card.isPending} onClick={() => card.mutate(a.target.itemId!)}><FormattedMessage id="career.today.make_card.cta" /></button>
                )}
                <Link className={`btn sm${a.kind === 'make_card' ? '' : ' primary'}`} to={v.to}><FormattedMessage id={v.cta} /></Link>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

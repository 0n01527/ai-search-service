import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link } from 'react-router';
import type { PostingCardDto, StageDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { DDay, STAGE_LIST, StageName, careerKey } from './common';
import { Mascot } from '../../ui/Mascot';

/** 지원 현황: 관심 → 지원 → 서류 합격 → 인적성 → 면접 → 최종. 단계를 옮기면 그날 날짜가 남는다 */
export function BoardPage() {
  const { api } = useContainer();
  const intl = useIntl();
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const list = useQuery({ queryKey: careerKey('postings'), queryFn: () => api.career.postings() });
  const move = useMutation({
    mutationFn: (a: { id: string; stage: StageDto }) => api.career.move(a.id, a.stage),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['career'] }),
    onError: (e) => toast(errText(e), 'error'),
  });
  const cards = list.data ?? [];
  const at = (s: StageDto) => cards.filter((c) => c.application.stage === s);
  const step = (c: PostingCardDto, by: -1 | 1) => {
    const k = STAGE_LIST.indexOf(c.application.stage) + by;
    if (k >= 0 && k < STAGE_LIST.length) move.mutate({ id: c.posting.itemId, stage: STAGE_LIST[k]! });
  };
  const stageText = (s: StageDto) => intl.formatMessage({ id: `career.stage.${s}` });
  return (
    <div className="page career wide">
      <header className="career-head">
        <div>
          <h1><FormattedMessage id="career.board.title" /></h1>
          <p className="lead"><FormattedMessage id="career.board.lead" /></p>
        </div>
      </header>
      {!list.isPending && !cards.length && <div className="empty"><Mascot mood="idle" size={84} /><FormattedMessage id="career.board.empty" /> <Link to="/postings"><FormattedMessage id="career.board.toPostings" /></Link></div>}
      <div className="board">
        {STAGE_LIST.map((s) => (
          <section key={s} className="column" aria-labelledby={`col-${s}`}>
            <h2 id={`col-${s}`}><StageName s={s} /> <span className="count">{at(s).length}</span></h2>
            <ul>
              {at(s).map((c) => {
                const k = STAGE_LIST.indexOf(s);
                const name = c.posting.company || c.posting.title;
                return (
                  <li key={c.posting.itemId} className="board-card">
                    <Link to={`/postings/${encodeURIComponent(c.posting.itemId)}`}>
                      <b>{name}</b>
                      <span>{c.posting.role}</span>
                    </Link>
                    <div className="row">
                      <DDay d={c.dDay} />
                      {c.application.dates[s] && <small className="muted">{c.application.dates[s]}</small>}
                      <span className="spacer" />
                      <button className="btn ghost sm" disabled={k === 0 || move.isPending} onClick={() => step(c, -1)} aria-label={intl.formatMessage({ id: 'career.board.moveTo' }, { name, stage: k > 0 ? stageText(STAGE_LIST[k - 1]!) : '' })}>←</button>
                      <button className="btn ghost sm" disabled={k === STAGE_LIST.length - 1 || move.isPending} onClick={() => step(c, 1)} aria-label={intl.formatMessage({ id: 'career.board.moveTo' }, { name, stage: k < STAGE_LIST.length - 1 ? stageText(STAGE_LIST[k + 1]!) : '' })}>→</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

import { useQuery } from '@tanstack/react-query';
import { FormattedMessage } from 'react-intl';
import { Link } from 'react-router';
import { useContainer } from '../../providers';
import { useTasks } from '../ingest/IngestProvider';
import { AddSource, DDay, ReadinessBar, StageName, TicketStub, careerKey } from './common';
import { Mascot } from '../../ui/Mascot';

/** 공고 목록: 마감이 가까운 순. 공고를 넣으면 요구 항목을 뽑고 내 경험과 맞춰 본다 */
export function PostingsPage() {
  const { api } = useContainer();
  const tasks = useTasks();
  const busy = tasks.some((t) => t.stage !== 'done' && t.stage !== 'error' && t.stage !== 'awaiting');
  const list = useQuery({ queryKey: careerKey('postings'), queryFn: () => api.career.postings(), refetchInterval: busy ? 4000 : false });
  const cards = list.data ?? [];
  return (
    <div className="page career">
      <header className="career-head">
        <div>
          <h1><FormattedMessage id="career.postings.title" /></h1>
          <p className="lead"><FormattedMessage id="career.postings.lead" /></p>
        </div>
        <AddSource purpose="posting" />
      </header>
      {list.isPending && <p className="muted"><FormattedMessage id="common.loading" /></p>}
      {!list.isPending && !cards.length && (
        <div className="empty"><Mascot mood="idle" size={84} /><h3><FormattedMessage id="career.postings.empty" /></h3><p><FormattedMessage id="career.postings.emptyHelp" /></p></div>
      )}
      <ul className="posting-list" aria-live="polite">
        {cards.map((c) => (
          <li key={c.posting.itemId}>
            <Link to={`/postings/${encodeURIComponent(c.posting.itemId)}`} className="posting-row ticket">
              <div className="ticket-body">
              <div className="posting-main">
                <div className="row posting-kicker">
                  <DDay d={c.dDay} />
                  <span className="stage-chip"><StageName s={c.application.stage} /></span>
                </div>
                <h3>{c.posting.company || c.posting.title}</h3>
                <p>{c.posting.role || <FormattedMessage id="career.posting.noRole" />}{c.posting.employment && !c.posting.employment.split(/[\s·,]+/u).every((w) => c.posting.role.includes(w)) ? ` · ${c.posting.employment}` : ''}</p>
              </div>
              <div className="posting-side">
                {c.requirementCount ? <ReadinessBar r={c.readiness} compact /> : <span className="muted"><FormattedMessage id="career.posting.parsing" /></span>}
              </div>
              </div>
              <TicketStub d={c.dDay} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

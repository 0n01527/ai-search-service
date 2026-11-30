import { useQuery } from '@tanstack/react-query';
import { FormattedMessage } from 'react-intl';
import { Link } from 'react-router';
import { useContainer } from '../../providers';
import { DDay, careerKey } from './common';
import { TodayPanel } from './TodayPanel';

/** 홈의 취업 요약: 다가오는 마감 3개, 경험 카드 수, 지원 중인 곳 */
export function CareerStrip() {
  const { api } = useContainer();
  const postings = useQuery({ queryKey: careerKey('postings'), queryFn: () => api.career.postings() });
  const exps = useQuery({ queryKey: careerKey('experiences'), queryFn: () => api.career.experiences() });
  const cards = postings.data ?? [];
  const soon = cards.filter((c) => c.dDay !== null && c.dDay >= 0).slice(0, 3);
  const active = cards.filter((c) => c.application.stage !== 'interested').length;
  // 불러오는 동안은 "…": 0장·빈 마감처럼 틀린 값을 잠깐이라도 보이지 않는다
  return (
    <>
      <TodayPanel />
      <div className="section-h"><h2><FormattedMessage id="home.career.title" /></h2><Link to="/board"><FormattedMessage id="home.career.board" /></Link></div>
      <div className="career-strip">
        <div className="stat">
          <span><FormattedMessage id="home.career.deadlines" /></span>
          {postings.isPending ? <p className="muted" style={{ margin: '6px 0 0' }}>…</p> : soon.length ? (
            <ul className="deadlines">
              {soon.map((c) => <li key={c.posting.itemId}><Link to={`/postings/${encodeURIComponent(c.posting.itemId)}`}><DDay d={c.dDay} />{c.posting.company || c.posting.title}</Link></li>)}
            </ul>
          ) : <p style={{ margin: '6px 0 0' }}><Link to="/postings"><FormattedMessage id="home.career.addPosting" /></Link></p>}
        </div>
        <div className="stat">
          <b>{exps.isPending ? '…' : <FormattedMessage id="home.career.expCount" values={{ n: exps.data?.length ?? 0 }} />}</b>
          <span><FormattedMessage id="home.career.exps" /></span>{' '}
          <Link to="/experiences"><FormattedMessage id="home.career.openExps" /></Link>
        </div>
        <div className="stat">
          <b>{postings.isPending ? '…' : <FormattedMessage id="home.career.activeCount" values={{ n: active, total: cards.length }} />}</b>
          <span><FormattedMessage id="home.career.active" /></span>
        </div>
      </div>
    </>
  );
}

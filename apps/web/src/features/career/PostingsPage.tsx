import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import { Link, useSearchParams } from 'react-router';
import type { PostingCardDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useTasks } from '../ingest/IngestProvider';
import { AddSource, DDay, ReadinessBar, StageName, TicketStub, careerKey } from './common';
import { Mascot } from '../../ui/Mascot';
import { PublicJobs } from './PublicJobs';
import { POSTING_CHIPS, byDeadline, chipCounts, filterPostings, initialOf, levelOf } from './postingsView';
import type { PostingChip, PostingSort, PostingView } from './postingsView';

/**
 * 공고 목록 (2026-12, 사람인·프리터뷰 채용 공고 화면 참고): 위에 요약 칸 세 개, 검색·빠른 필터(개수)·정렬,
 * 카드 / 목록 / 마감 일정 세 가지 보기, 아래에 취업 도구 줄. 공고는 내가 넣은 것만 (바깥 사이트를 긁지 않음).
 */
export function PostingsPage() {
  const { api } = useContainer();
  const intl = useIntl();
  const tasks = useTasks();
  const busy = tasks.some((t) => t.stage !== 'done' && t.stage !== 'error' && t.stage !== 'awaiting');
  const list = useQuery({ queryKey: careerKey('postings'), queryFn: () => api.career.postings(), refetchInterval: busy ? 4000 : false });
  const cards = list.data ?? [];
  const [params, setParams] = useSearchParams();
  const chips = (params.get('chip') ?? '').split(',').filter((c): c is PostingChip => (POSTING_CHIPS as string[]).includes(c));
  const view = (['card', 'list', 'calendar'] as PostingView[]).find((v) => v === params.get('view')) ?? 'card';
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<PostingSort>('deadline');
  const setParam = (k: string, v: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  const toggle = (c: PostingChip) => setParam('chip', (chips.includes(c) ? chips.filter((x) => x !== c) : [...chips, c]).join(','));
  const counts = useMemo(() => chipCounts(cards), [cards]);
  const shown = useMemo(() => filterPostings(cards, { q, chips, sort }), [cards, q, chips, sort]);
  const soon = filterPostings(cards, { q: '', chips: ['soon'], sort: 'deadline' });
  const active = filterPostings(cards, { q: '', chips: ['active'], sort: 'deadline' });
  return (
    <div className="page career postings-page">
      <header className="career-head">
        <div>
          <h1><FormattedMessage id="career.postings.titleCount" values={{ n: cards.length }} /></h1>
          <p className="lead"><FormattedMessage id="career.postings.lead" /></p>
        </div>
        <AddSource purpose="posting" />
      </header>
      {list.isPending && <p className="muted"><FormattedMessage id="common.loading" /></p>}
      {!list.isPending && !cards.length && (
        <div className="empty"><Mascot mood="idle" size={84} /><h3><FormattedMessage id="career.postings.empty" /></h3><p><FormattedMessage id="career.postings.emptyHelp" /></p></div>
      )}
      {cards.length > 0 && (
        <>
          <div className="pv-summary">
            <Summary title={<FormattedMessage id="career.postings.sum.all" />} n={cards.length} items={filterPostings(cards, { q: '', chips: [], sort: 'recent' })} onAll={() => setParams(new URLSearchParams(), { replace: true })} tone="far" />
            <Summary title={<FormattedMessage id="career.postings.sum.soon" />} n={soon.length} items={soon} onAll={() => setParam('chip', 'soon')} tone="soon" />
            <Summary title={<FormattedMessage id="career.postings.sum.active" />} n={active.length} items={active} onAll={() => setParam('chip', 'active')} tone="mid" />
          </div>
          <div className="pv-tools">
            <div className="field pv-search">
              <label className="sr" htmlFor="pv-q"><FormattedMessage id="career.postings.search" /></label>
              <input id="pv-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={intl.formatMessage({ id: 'career.postings.search' })} />
            </div>
            <div className="seg-tabs" role="tablist" aria-label={intl.formatMessage({ id: 'career.postings.viewLabel' })}>
              {(['card', 'list', 'calendar'] as PostingView[]).map((v) => (
                <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setParam('view', v === 'card' ? '' : v)}><FormattedMessage id={`career.postings.view.${v}`} /></button>
              ))}
            </div>
          </div>
          <div className="tags pv-chips" role="group" aria-label={intl.formatMessage({ id: 'career.postings.filter' })}>
            {POSTING_CHIPS.map((c) => (
              <button key={c} className={`chip toggle${chips.includes(c) ? ' on' : ''}`} aria-pressed={chips.includes(c)} onClick={() => toggle(c)}>
                <FormattedMessage id={`career.postings.chip.${c}`} /> <span className="n">{counts[c]}</span>
              </button>
            ))}
          </div>
          <div className="row pv-count">
            <p><b><FormattedMessage id="career.postings.shown" values={{ n: shown.length }} /></b></p>
            <div className="pv-sort" role="group" aria-label={intl.formatMessage({ id: 'career.postings.sortLabel' })}>
              {(['deadline', 'recent', 'ready'] as PostingSort[]).map((s) => (
                <button key={s} className={sort === s ? 'on' : ''} aria-pressed={sort === s} onClick={() => setSort(s)}><FormattedMessage id={`career.postings.sort.${s}`} /></button>
              ))}
            </div>
          </div>
          {!shown.length && <p className="muted"><FormattedMessage id="career.postings.noMatch" /></p>}
          {view === 'card' && <TicketList cards={shown} />}
          {view === 'list' && <Table cards={shown} />}
          {view === 'calendar' && (
            <div className="pv-cal">
              {byDeadline(shown).map((g) => (
                <section key={g.key}>
                  <h3>{g.date ? <FormattedDate value={`${g.date}T00:00:00`} month="long" day="numeric" weekday="short" /> : <FormattedMessage id={g.past ? 'career.postings.cal.past' : 'career.postings.cal.none'} />}</h3>
                  <Table cards={g.cards} compact />
                </section>
              ))}
            </div>
          )}
        </>
      )}
      <PublicJobs />
      <JobTools />
    </div>
  );
}

function Summary({ title, n, items, onAll, tone }: { title: React.ReactNode; n: number; items: PostingCardDto[]; onAll: () => void; tone: string }) {
  return (
    <div className={`pv-sum ${tone}`}>
      <div className="pv-sum-head"><h2>{title}</h2><p className="pv-sum-n"><FormattedMessage id="career.postings.nCount" values={{ n }} /></p></div>
      <ul>
        {items.slice(0, 3).map((c) => (
          <li key={c.posting.itemId}>
            <span className="logo" aria-hidden>{initialOf(c.posting.company || c.posting.title)}</span>
            <Link to={`/postings/${encodeURIComponent(c.posting.itemId)}`}><small>{c.posting.company}</small><b>{c.posting.role || c.posting.title}</b></Link>
            <DDay d={c.dDay} />
          </li>
        ))}
        {!items.length && <li className="muted small"><FormattedMessage id="career.postings.sum.empty" /></li>}
      </ul>
      {n > 0 && <button className="linklike" onClick={onAll}><FormattedMessage id="career.postings.sum.seeAll" /></button>}
    </div>
  );
}

function TicketList({ cards }: { cards: PostingCardDto[] }) {
  return (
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
  );
}

function Table({ cards, compact }: { cards: PostingCardDto[]; compact?: boolean }) {
  return (
    <table className={`pv-table${compact ? ' compact' : ''}`}>
      {!compact && (
        <thead><tr>
          <th scope="col"><FormattedMessage id="career.postings.col.company" /></th>
          <th scope="col"><FormattedMessage id="career.postings.col.posting" /></th>
          <th scope="col"><FormattedMessage id="career.postings.col.level" /></th>
          <th scope="col"><FormattedMessage id="career.postings.col.stage" /></th>
          <th scope="col" className="num"><FormattedMessage id="career.postings.col.ready" /></th>
          <th scope="col" className="num"><FormattedMessage id="career.postings.col.deadline" /></th>
        </tr></thead>
      )}
      <tbody>
        {cards.map((c) => {
          const lv = levelOf(c);
          return (
            <tr key={c.posting.itemId}>
              <td className="co"><div><span className="logo" aria-hidden>{initialOf(c.posting.company || c.posting.title)}</span><span>{c.posting.company || '–'}</span></div></td>
              <td className="ti"><Link to={`/postings/${encodeURIComponent(c.posting.itemId)}`}>{c.posting.role || c.posting.title}</Link>{c.posting.employment && <small>{c.posting.employment}</small>}
                <small className="m-meta">{lv ? <FormattedMessage id={`career.postings.level.${lv}`} /> : null}{lv ? ' · ' : ''}<StageName s={c.application.stage} />{c.requirementCount ? ` · ${Math.round(c.readiness.score * 100)}%` : ''}</small></td>
              <td>{lv ? <FormattedMessage id={`career.postings.level.${lv}`} /> : '–'}</td>
              <td><span className="stage-chip"><StageName s={c.application.stage} /></span></td>
              <td className="num">{c.requirementCount ? `${Math.round(c.readiness.score * 100)}%` : '–'}</td>
              <td className="num dl"><DDay d={c.dDay} />{c.posting.deadline && <small>{c.posting.deadline.slice(5).replace('-', '.')}</small>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** 취업 도구 줄 (사람인의 AI서류합격코칭·맞춤법 검사 자리): 잡도리 안의 도구로 바로 가기 */
function JobTools() {
  const tools = [
    { to: '/essay', id: 'essay' },
    { to: '/essay?blind=1', id: 'blind' },
    { to: '/practice?mode=mock', id: 'mock' },
    { to: '/prep', id: 'prep' },
  ];
  return (
    <section className="pv-jobtools" aria-labelledby="jt-h">
      <h2 id="jt-h"><FormattedMessage id="career.postings.tools" /></h2>
      <ul>
        {tools.map((t) => <li key={t.id}><Link to={t.to}><b><FormattedMessage id={`career.postings.tool.${t.id}`} /></b><span><FormattedMessage id={`career.postings.tool.${t.id}Hint`} /></span></Link></li>)}
      </ul>
    </section>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import { useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { SearchHitDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { IconSearch } from '../../ui/icons';
import { Highlight, HighlightWords } from '../../ui/Highlight';
import { Thumb } from '../ingest/ItemRow';
import { useErrorText } from '../../i18n/errors';
import { formatLocator } from './locator';
import { ShareButton } from '../share/ShareModal';
import { wantsAnswer } from '@dmi/core';
import { AnswerPanel } from './AnswerPanel';

const KIND_GROUPS = [
  { id: 'doc', kinds: 'pdf,doc,hwp,ppt,xls' },
  { id: 'img', kinds: 'img' },
  { id: 'url', kinds: 'url' },
  { id: 'text', kinds: 'text,chat,mail' },
] as const;
const PERIODS = ['all', '7', '30', '365'] as const;
const DAY = 86_400_000;

/** 검색 결과 (FR-13·16·18): 해석 칩, 필터, 결과 카드(형광펜 발췌·근거 위치), URL에 상태를 담는다 */
export function SearchPage() {
  const intl = useIntl();
  const nav = useNavigate();
  const errText = useErrorText();
  const { api } = useContainer();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const kinds = params.get('kind') ?? '';
  const period = (params.get('period') ?? 'all') as (typeof PERIODS)[number];
  const category = params.get('category') ?? '';
  const [draft, setDraft] = useState(q);
  const [filtersOpen, setFiltersOpen] = useState(false);
  useEffect(() => setDraft(q), [q]);
  // 질문 모드("요약해줘")면 결과와 함께 바로 요약을 만든다. 검색어·필터가 바뀌면 다시 정한다
  const [asking, setAsking] = useState(() => wantsAnswer(q));
  useEffect(() => setAsking(wantsAnswer(q)), [q, kinds, period, category]);

  const from = useMemo(() => (period === 'all' ? undefined : Date.now() - Number(period) * DAY), [period]);
  const res = useQuery({
    queryKey: ['search', q, kinds, period, category],
    queryFn: () => api.search({ q, kind: kinds || undefined, from, category: category || undefined }),
    enabled: !!q.trim(),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.categories(), staleTime: 60_000 });

  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    setParams(p);
  };
  const toggleKind = (group: string) => {
    const cur = new Set(kinds ? kinds.split(',') : []);
    const g = group.split(',');
    const has = g.every((k) => cur.has(k));
    g.forEach((k) => (has ? cur.delete(k) : cur.add(k)));
    set('kind', [...cur].join(','));
  };
  const parsed = res.data?.parsed;
  const words = parsed?.words ?? [];
  /** 근거 번호를 누르면 그 결과 카드로 (목록에 없으면 원문의 그 위치로) */
  const cite = (itemId: string, chunkId: string) => {
    const el = document.getElementById(`result-${itemId}`);
    if (!el) { nav(`/items/${encodeURIComponent(itemId)}?chunk=${encodeURIComponent(chunkId)}&q=${encodeURIComponent(words.join(' '))}`); return; }
    el.scrollIntoView?.({ block: 'center', behavior: matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    el.focus({ preventScroll: true });
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  };

  return (
    <div className="page">
      <form className="search sm" role="search" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) set('q', draft.trim()); }}>
        <IconSearch />
        <label className="sr" htmlFor="q2"><FormattedMessage id="home.placeholder" /></label>
        <input id="q2" value={draft} onChange={(e) => setDraft(e.target.value)} autoComplete="off" enterKeyHint="search" />
        <button className="btn primary go"><FormattedMessage id="home.go" /></button>
      </form>

      {parsed && (
        <div className="parsed" aria-live="polite">
          <FormattedMessage id="search.understood" />
          {parsed.from !== undefined && <span className="chip"><FormattedMessage id="search.chip.period" values={{ from: intl.formatDate(parsed.from, { month: 'short', day: 'numeric' }), to: intl.formatDate(parsed.to ?? Date.now(), { month: 'short', day: 'numeric' }) }} /></span>}
          {parsed.kinds?.length ? <span className="chip"><FormattedMessage id="search.chip.kind" values={{ kinds: parsed.kinds.map((k) => intl.formatMessage({ id: `kind.${k}` })).join(', ') }} /></span> : null}
          {words.length > 0 && <span className="chip"><FormattedMessage id="search.chip.words" values={{ words: words.join(', ') }} /></span>}
          <span>· <FormattedMessage id={res.data?.semantic === 'budget' ? 'search.keywordOnly' : 'search.noAi'} /></span>
        </div>
      )}

      <div className="results-layout">
        <div>
          <button className="btn filter-toggle" aria-expanded={filtersOpen} aria-controls="filters" onClick={() => setFiltersOpen((o) => !o)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg><FormattedMessage id="search.filters" />
          </button>
          {filtersOpen && <div className="filters-bg" aria-hidden="true" onClick={() => setFiltersOpen(false)} />}
          <aside className={`filters${filtersOpen ? ' open' : ''}`} id="filters" aria-label={intl.formatMessage({ id: 'search.filters' })}
            onKeyDown={(e) => { if (e.key === 'Escape' && filtersOpen) { setFiltersOpen(false); (document.querySelector('.filter-toggle') as HTMLElement | null)?.focus(); } }}>
            {/* 휴대폰에서는 아래에서 올라오는 시트: 손잡이와 "결과 보기" */}
            <div className="sheet-head">
              <span className="grip" aria-hidden="true" />
              <b><FormattedMessage id="search.filters" /></b>
              <button type="button" className="btn primary sm" onClick={() => setFiltersOpen(false)}>
                {res.data ? <FormattedMessage id="search.showResults" values={{ n: res.data.results.length }} /> : <FormattedMessage id="common.close" />}
              </button>
            </div>
            <h3><FormattedMessage id="search.f.kind" /></h3>
            {KIND_GROUPS.map((g) => (
              <label key={g.id}><input type="checkbox" checked={!!kinds && g.kinds.split(',').every((k) => kinds.split(',').includes(k))} onChange={() => toggleKind(g.kinds)} /> <FormattedMessage id={`search.f.kind.${g.id}`} /></label>
            ))}
            <h3><FormattedMessage id="search.f.period" /></h3>
            {PERIODS.map((p) => (
              <label key={p}><input type="radio" name="period" checked={period === p} onChange={() => set('period', p === 'all' ? '' : p)} /> <FormattedMessage id={`search.f.period.${p}`} /></label>
            ))}
            {!!cats.data?.length && (
              <>
                <h3><FormattedMessage id="search.f.category" /></h3>
                <label><input type="radio" name="cat" checked={!category} onChange={() => set('category', '')} /> <FormattedMessage id="search.f.period.all" /></label>
                {cats.data.map((c) => (
                  <label key={c.id}><input type="radio" name="cat" checked={category === c.id} onChange={() => set('category', c.id)} /> <span className="chip cat" style={{ padding: '0 6px' }}><span className="dot" style={{ background: c.color }} />{c.name}</span></label>
                ))}
              </>
            )}
          </aside>
        </div>
        <div>
          {res.isError ? (
            <div className="empty" role="alert"><h3>{errText(res.error)}</h3></div>
          ) : !q.trim() ? (
            <div className="empty"><FormattedMessage id="search.typeSomething" /></div>
          ) : res.isPending ? (
            <p className="muted"><FormattedMessage id="common.loading" /></p>
          ) : res.data.results.length === 0 ? (
            <div className="empty"><h3><FormattedMessage id="search.none.title" /></h3><p><FormattedMessage id="search.none.body" /></p></div>
          ) : (
            <>
              {asking && <AnswerPanel request={{ q, kind: kinds || undefined, from, category: category || undefined, locale: intl.locale }} onCite={(s) => cite(s.itemId, s.chunkId)} />}
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
                <span className="muted" role="status"><FormattedMessage id="search.count" values={{ n: res.data.results.length }} /></span>
                {!asking && (
                  <button type="button" className="btn" onClick={() => setAsking(true)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v10H9l-4 4z" /></svg><FormattedMessage id="answer.ask" />
                  </button>
                )}
              </div>
              <div aria-busy={res.isFetching}>
                {res.data.results.map((h) => <ResultCard key={h.item.id} hit={h} words={words} onOpen={() => nav(`/items/${h.item.id}?q=${encodeURIComponent(words.join(' '))}${h.evidence ? `&chunk=${encodeURIComponent(h.evidence.chunkId)}` : ''}`)} />)}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ResultCard({ hit, words, onOpen }: { hit: SearchHitDto; words: string[]; onOpen: () => void }) {
  const intl = useIntl();
  const it = hit.item;
  const where = hit.evidence ? formatLocator(intl, hit.evidence.locator) : '';
  return (
    <article className="result" id={`result-${it.id}`} tabIndex={0} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }} aria-label={it.title}>
      <div>
        <div className="head">
          <span className="chip">{intl.formatMessage({ id: `kind.${it.kind}` })}</span>
          {it.tags.slice(0, 2).map((t) => <span key={t} className="chip cat">{t}</span>)}
          <span className="muted" style={{ fontSize: 12.5 }}><FormattedMessage id="search.savedOn" values={{ date: <FormattedDate value={it.createdAt} month="short" day="numeric" /> }} /></span>
        </div>
        <h3><HighlightWords text={it.title} words={words} /></h3>
        {it.summaryShort && <p className="sum"><HighlightWords text={it.summaryShort} words={words} /></p>}
        {hit.evidence && (
          <div className="evidence">
            <Highlight text={hit.evidence.snippet} ranges={hit.evidence.ranges} prefix={hit.evidence.prefix} suffix={hit.evidence.suffix} />
            <span className="where">{where ? <FormattedMessage id="search.where" values={{ file: it.fileName, where }} /> : <FormattedMessage id="search.whereFile" values={{ file: it.fileName }} />}</span>
          </div>
        )}
        <div className="result-actions">
          <button className="btn" onClick={(e) => { e.stopPropagation(); onOpen(); }}><FormattedMessage id="search.open" /></button>
          <ShareButton scope="item" targetId={it.id} label={it.title} className="btn ghost" stop />
        </div>
      </div>
      <Thumb kind={it.kind} name={it.fileName} />
    </article>
  );
}

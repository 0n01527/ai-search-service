import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import type { PublicJobDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useIngest } from '../ingest/IngestProvider';
import { ApiError } from '../../api/client';
import { useErrorText } from '../../i18n/errors';
import { publicJobText } from '@dmi/core';

/**
 * 공공기관 실제 공고 (공공데이터포털 공식 오픈API). 웹 페이지를 긁지 않는다.
 * "가져오기"를 누른 공고만 내 공고로 들어가고, 본문 끝에 원문 링크와 출처가 붙는다.
 */
export function PublicJobs() {
  const { api } = useContainer();
  const intl = useIntl();
  const errText = useErrorText();
  const ingest = useIngest();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [it, setIt] = useState(true);
  const [newcomer, setNewcomer] = useState(false);
  const [forMe, setForMe] = useState(true);
  // 정렬: 마감 빠른 순(기본) / 내 경험과 맞는 순
  const [sort, setSort] = useState<'end' | 'match'>('end');
  const [taken, setTaken] = useState<Set<string>>(new Set());
  const list = useQuery({ queryKey: ['career', 'public-jobs', q, it, newcomer, forMe], queryFn: () => api.career.publicJobs({ q, it, newcomer, forMe }), enabled: open, staleTime: 10 * 60_000, retry: false });
  const off = list.error instanceof ApiError && list.error.code === 'public_jobs_off';
  const take = (j: PublicJobDto) => {
    ingest.add([{ type: 'text', text: publicJobText(j), title: `${j.institution} ${j.title}`.slice(0, 120), purpose: 'posting' }]);
    setTaken((s) => new Set(s).add(j.id));
  };
  return (
    <section className="pj" aria-labelledby="pj-h">
      <div className="pj-head">
        <div>
          <h2 id="pj-h"><FormattedMessage id="career.pj.title" /></h2>
          <p className="muted"><FormattedMessage id="career.pj.lead" /></p>
        </div>
        {!open && <button className="btn" onClick={() => setOpen(true)}><FormattedMessage id="career.pj.open" /></button>}
      </div>
      {open && (
        <>
          <form className="pj-tools" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }}>
            <label className="sr" htmlFor="pj-q"><FormattedMessage id="career.pj.search" /></label>
            <input id="pj-q" type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={intl.formatMessage({ id: 'career.pj.search' })} />
            <button className="btn" type="submit"><FormattedMessage id="career.pj.go" /></button>
            <div className="tags">
              <button type="button" className={`chip toggle${forMe ? ' on' : ''}`} aria-pressed={forMe} onClick={() => setForMe(!forMe)}><FormattedMessage id="career.pj.forMe" /></button>
              <button type="button" className={`chip toggle${it ? ' on' : ''}`} aria-pressed={it} onClick={() => setIt(!it)}><FormattedMessage id="career.pj.it" /></button>
              <button type="button" className={`chip toggle${newcomer ? ' on' : ''}`} aria-pressed={newcomer} onClick={() => setNewcomer(!newcomer)}><FormattedMessage id="career.pj.newcomer" /></button>
            </div>
          </form>
          {list.isPending && <p className="muted"><FormattedMessage id="common.loading" /></p>}
          {off && (
            <div className="pj-off">
              <p><b><FormattedMessage id="career.pj.offTitle" /></b></p>
              <ol>
                <li><FormattedMessage id="career.pj.off1" /></li>
                <li><FormattedMessage id="career.pj.off2" /></li>
                <li><FormattedMessage id="career.pj.off3" /></li>
              </ol>
              <p className="muted"><FormattedMessage id="career.pj.offPaste" /></p>
            </div>
          )}
          {list.isError && !off && <p className="err" role="alert">{errText(list.error)}</p>}
          {list.data && (
            <>
              <p className="muted pj-count">
                <FormattedMessage id="career.pj.count" values={{ n: list.data.jobs.length, all: list.data.fetched }} />
                {forMe && <> · <FormattedMessage id={list.data.forMe ? 'career.pj.forMeOn' : 'career.pj.forMeNone'} values={{ n: list.data.experiences }} /></>}
              </p>
              {!list.data.jobs.length && <p className="muted"><FormattedMessage id="career.pj.none" /></p>}
              <div className="pj-sort" role="group" aria-label={intl.formatMessage({ id: 'career.pj.sort' })}>
                <span><FormattedMessage id="career.pj.sort" /></span>
                <button type="button" className={`chip toggle${sort === 'end' ? ' on' : ''}`} aria-pressed={sort === 'end'} onClick={() => setSort('end')}><FormattedMessage id="career.pj.sort.end" /></button>
                <button type="button" className={`chip toggle${sort === 'match' ? ' on' : ''}`} aria-pressed={sort === 'match'} onClick={() => setSort('match')}><FormattedMessage id="career.pj.sort.match" /></button>
              </div>
              <ul className="pj-list">
                {(sort === 'end' ? [...list.data.jobs].sort((a, b) => (a.end ?? '9999').localeCompare(b.end ?? '9999')) : list.data.jobs).map((j) => (
                  <li key={j.id}>
                    <div className="pj-main">
                      <span className="pj-org">{j.institution}</span>
                      <a className="pj-title" href={j.url} target="_blank" rel="noopener noreferrer">{j.title}</a>
                      <span className="pj-meta">{[j.recruitType, j.hireTypes, j.regions, j.headcount ? intl.formatMessage({ id: 'career.pj.people' }, { n: j.headcount }) : ''].filter(Boolean).join(' / ')}</span>
                      {j.match && (j.match.score > 0 || j.match.degree) && (
                        <span className="pj-why">
                          <b><FormattedMessage id="career.pj.why" /></b>{' '}
                          {[j.match.it && intl.formatMessage({ id: j.match.itTitle ? 'career.pj.why.it' : 'career.pj.why.itPart' }), j.match.shared.length && intl.formatMessage({ id: 'career.pj.why.shared' }, { list: j.match.shared.join('·') }), j.match.newcomer && intl.formatMessage({ id: 'career.pj.why.newcomer' }), j.match.degree && intl.formatMessage({ id: 'career.pj.why.degree' })].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </div>
                    <div className="pj-side">
                      <span className="pj-end">{j.end ? <FormattedMessage id="career.pj.until" values={{ d: <FormattedDate value={`${j.end}T00:00:00`} month="numeric" day="numeric" weekday="short" /> }} /> : <FormattedMessage id="career.pj.noEnd" />}</span>
                      <button className="btn sm" disabled={taken.has(j.id)} onClick={() => take(j)}>
                        <FormattedMessage id={taken.has(j.id) ? 'career.pj.taken' : 'career.pj.take'} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="pj-src muted">
                <FormattedMessage id="career.pj.source" values={{ portal: list.data.source.portal, name: list.data.source.name, license: list.data.source.license }} />{' '}
                <a href={list.data.source.url} target="_blank" rel="noopener noreferrer"><FormattedMessage id="career.pj.sourceLink" /></a>
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}

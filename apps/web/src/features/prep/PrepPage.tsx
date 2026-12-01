/**
 * 기술 준비 (2026-12): 개발 신입 전형에서 서류·면접과 따로 보는 세 가지.
 *  - CS 기본기: 개념 + 내 경험 연결로 답해 보고 규칙으로 점검 (답은 이 브라우저에만)
 *  - 코딩 테스트: 풀이 기록을 내가 적고, 유형별로 혼자 풀 수 있는지·다시 풀 차례를 본다 (기록은 이 브라우저에만)
 *  - GitHub 포트폴리오: 공개 저장소를 서버가 읽어 README·커밋·테스트·CI를 점검하고 공고 요구와 비교
 */
import { githubLogin } from './githubLogin';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useSearchParams } from 'react-router';
import { CODING_TYPES, CS_AREAS, CS_TOPICS, csExperience, hasCodingTest, nextCodingPick, pickCsTopics, reviewCsAnswer, summarizeCoding } from '@dmi/core';
import type { CodingLog, CodingResult, CodingType, CsArea, Experience } from '@dmi/core';
import type { ExperienceDto, RepoReportDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { careerKey, DDay } from '../career/common';
import './prep.css';

type Tab = 'cs' | 'coding' | 'github';
const TABS: Tab[] = ['cs', 'coding', 'github'];

function useLocal<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { try { const x = localStorage.getItem(key); return x ? (JSON.parse(x) as T) : init; } catch { return init; } });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* 저장소를 못 쓰면 이번 화면에서만 */ } }, [key, v]);
  return [v, setV];
}
const asExp = (e: ExperienceDto): Experience => e as unknown as Experience;

export function PrepPage() {
  const intl = useIntl();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t === params.get('tab')) ?? 'cs');
  const set = (t: Tab) => { const p = new URLSearchParams(params); p.set('tab', t); setParams(p); };
  return (
    <div className="page career prep">
      <header className="career-head">
        <div>
          <h1><FormattedMessage id="prep.title" /></h1>
          <p className="lead"><FormattedMessage id="prep.lead" /></p>
        </div>
      </header>
      <div className="seg-tabs" role="tablist" aria-label={intl.formatMessage({ id: 'prep.title' })}>
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => set(t)}><FormattedMessage id={`prep.tab.${t}`} /></button>)}
      </div>
      {tab === 'cs' ? <CsPrep /> : tab === 'coding' ? <CodingPrep /> : <GithubPrep />}
    </div>
  );
}

function PostingSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const { api } = useContainer();
  const intl = useIntl();
  const postings = useQuery({ queryKey: careerKey('postings'), queryFn: () => api.career.postings() });
  return (
    <div className="field">
      <label htmlFor={id}><FormattedMessage id="prep.posting" /></label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{intl.formatMessage({ id: 'career.map.none' })}</option>
        {(postings.data ?? []).map((c) => <option key={c.posting.itemId} value={c.posting.itemId}>{[c.posting.company || c.posting.title, c.posting.role].filter(Boolean).join(' · ')}</option>)}
      </select>
    </div>
  );
}

// ---------- CS 기본기 ----------
function CsPrep() {
  const { api } = useContainer();
  const intl = useIntl();
  const loc = intl.locale === 'en' ? 'en' : 'ko';
  const [area, setArea] = useState<CsArea | ''>('');
  const [posting, setPosting] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [answers, setAnswers] = useLocal<Record<string, { text: string; at: number }>>('dmi.prep.cs', {});
  const [checked, setChecked] = useState<Record<string, string[]>>({});
  const exps = useQuery({ queryKey: careerKey('experiences'), queryFn: () => api.career.experiences() });
  const detail = useQuery({ queryKey: careerKey('posting', posting), queryFn: () => api.career.posting(posting), enabled: !!posting });
  const forPosting = useMemo(() => (detail.data ? pickCsTopics({ reqs: detail.data.requirements, role: detail.data.posting.role, max: 4 }).map((t) => t.id) : []), [detail.data]);
  const list = CS_TOPICS.filter((t) => !area || t.area === area).sort((a, b) => Number(forPosting.includes(b.id)) - Number(forPosting.includes(a.id)));
  const done = CS_TOPICS.filter((t) => answers[t.id]?.text.trim()).length;
  const areaName = (k: CsArea) => CS_AREAS.find((a) => a.key === k)![loc];
  return (
    <section aria-labelledby="cs-h">
      <h2 id="cs-h" className="sr"><FormattedMessage id="prep.tab.cs" /></h2>
      <p className="muted"><FormattedMessage id="prep.cs.lead" /></p>
      <div className="prep-tools">
        <PostingSelect id="cs-posting" value={posting} onChange={setPosting} />
        <p className="prep-progress"><FormattedMessage id="prep.cs.progress" values={{ n: done, total: CS_TOPICS.length }} /></p>
      </div>
      <div className="tags" role="group" aria-label={intl.formatMessage({ id: 'prep.cs.area' })}>
        <button className={`chip toggle${area === '' ? ' on' : ''}`} aria-pressed={area === ''} onClick={() => setArea('')}><FormattedMessage id="prep.all" /></button>
        {CS_AREAS.map((a) => <button key={a.key} className={`chip toggle cs-filter area-${a.key}${area === a.key ? ' on' : ''}`} aria-pressed={area === a.key} onClick={() => setArea(a.key)}>{a[loc]}</button>)}
      </div>
      <ul className="cs-list">
        {list.map((t) => {
          const exp = csExperience(t, (exps.data ?? []).map(asExp));
          const a = answers[t.id]?.text ?? '';
          const isOpen = open === t.id;
          return (
            <li key={t.id} className={`cs-item area-${t.area}${isOpen ? ' open' : ''}`}>
              <button className="cs-q" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : t.id)}>
                <span className="chip cs-area">{areaName(t.area)}</span>
                {forPosting.includes(t.id) && <span className="chip comp-chip g-cs"><FormattedMessage id="prep.cs.forPosting" /></span>}
                <b>{t.q[loc]}</b>
                {a.trim() && <span className="cs-done" aria-label={intl.formatMessage({ id: 'prep.cs.written' })}>✓</span>}
              </button>
              {isOpen && (
                <div className="cs-body">
                  {exp
                    ? <p className="muted"><FormattedMessage id="prep.cs.link" values={{ exp: <Link to={`/experiences/${encodeURIComponent(exp.id)}`}>{exp.title}</Link> }} /></p>
                    : <p className="muted"><FormattedMessage id="prep.cs.noLink" /></p>}
                  <label className="sr" htmlFor={`cs-a-${t.id}`}><FormattedMessage id="career.interview.answer" /></label>
                  <textarea id={`cs-a-${t.id}`} rows={5} maxLength={3000} value={a} placeholder={intl.formatMessage({ id: 'prep.cs.hint' })}
                    onChange={(e) => setAnswers({ ...answers, [t.id]: { text: e.target.value, at: Date.now() } })} />
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <small className="muted">{[...a].length}</small>
                    <button className="btn" disabled={!a.trim()} onClick={() => setChecked({ ...checked, [t.id]: reviewCsAnswer(a, t, loc) })}><FormattedMessage id="career.interview.check" /></button>
                  </div>
                  {checked[t.id] && <ul className="feedback">{checked[t.id]!.map((f) => <li key={f}>{f}</li>)}</ul>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------- 코딩 테스트 ----------
const RESULTS: CodingResult[] = ['solo', 'hint', 'failed'];
function CodingPrep() {
  const { api } = useContainer();
  const intl = useIntl();
  const loc = intl.locale === 'en' ? 'en' : 'ko';
  const [logs, setLogs] = useLocal<CodingLog[]>('dmi.prep.coding', []);
  const blank = { title: '', url: '', type: 'impl' as CodingType, result: 'solo' as CodingResult, minutes: '30', noAi: true, note: '' };
  const [f, setF] = useState(blank);
  const now = Date.now();
  const s = useMemo(() => summarizeCoding(logs, now), [logs, now]);
  const pick = nextCodingPick(s);
  const postings = useQuery({ queryKey: careerKey('postings'), queryFn: () => api.career.postings() });
  const coding = (postings.data ?? []).filter((c) => hasCodingTest(c.posting));
  const typeName = (k: CodingType) => CODING_TYPES.find((t) => t.key === k)![loc];
  const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`);
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.title.trim()) return;
    const url = /^https?:\/\//iu.test(f.url.trim()) ? f.url.trim() : undefined;
    setLogs([{ id: `c${now}`, title: f.title.trim().slice(0, 120), url, type: f.type, result: f.result, minutes: Math.max(1, Math.min(600, Number(f.minutes) || 30)), noAi: f.noAi, note: f.note.trim().slice(0, 1000), at: now }, ...logs].slice(0, 500));
    setF({ ...blank, type: f.type });
  };
  const max = Math.max(1, ...s.byType.map((b) => b.total));
  return (
    <section aria-labelledby="co-h">
      <h2 id="co-h" className="sr"><FormattedMessage id="prep.tab.coding" /></h2>
      <p className="muted"><FormattedMessage id="prep.coding.lead" /></p>
      <div className="prep-stats">
        <div><b>{s.total}</b><span><FormattedMessage id="prep.coding.total" /></span></div>
        <div><b>{s.week}</b><span><FormattedMessage id="prep.coding.week" /></span></div>
        <div><b>{pct(s.soloRate)}</b><span><FormattedMessage id="prep.coding.solo" /></span></div>
        <div><b>{pct(s.noAiRate)}</b><span><FormattedMessage id="prep.coding.noAi" /></span></div>
        <div><b>{s.streak}</b><span><FormattedMessage id="prep.coding.streak" /></span></div>
      </div>
      <div className="prep-grid">
        <div className="map-panel">
          <h3><FormattedMessage id="prep.coding.today" /></h3>
          {pick?.kind === 'redo' && <p><FormattedMessage id="prep.coding.redo" values={{ title: <b>{pick.log.title}</b>, type: typeName(pick.log.type) }} /></p>}
          {pick?.kind === 'type' && <p><FormattedMessage id={s.byType.find((b) => b.key === pick.type)!.total ? 'prep.coding.weak' : 'prep.coding.untried'} values={{ type: <b>{typeName(pick.type)}</b> }} /></p>}
          {coding.length > 0 && (
            <>
              <h4><FormattedMessage id="prep.coding.postings" /></h4>
              <ul className="plain">{coding.map((c) => <li key={c.posting.itemId}><DDay d={c.dDay} /> <Link to={`/postings/${encodeURIComponent(c.posting.itemId)}`}>{[c.posting.company, c.posting.role].filter(Boolean).join(' · ')}</Link></li>)}</ul>
            </>
          )}
          <h4><FormattedMessage id="prep.coding.byType" /></h4>
          <ul className="type-bars">
            {s.byType.filter((b) => b.total || CODING_TYPES.find((t) => t.key === b.key)!.core).map((b) => (
              <li key={b.key}>
                <span className="tname">{typeName(b.key)}{s.weak.includes(b.key) && b.total > 0 && <em className="weak"><FormattedMessage id="prep.coding.weakTag" /></em>}</span>
                <span className="bar" aria-hidden><i className="solo" style={{ width: `${(b.solo / max) * 100}%` }} /><i className="other" style={{ width: `${((b.total - b.solo) / max) * 100}%` }} /></span>
                <span className="n">{b.solo}/{b.total}</span>
              </li>
            ))}
          </ul>
          <p className="small muted"><FormattedMessage id="prep.coding.barHint" /></p>
        </div>
        <form className="map-panel coding-form" onSubmit={add}>
          <h3><FormattedMessage id="prep.coding.add" /></h3>
          <div className="field"><label htmlFor="co-title"><FormattedMessage id="prep.coding.title" /></label><input id="co-title" value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={intl.formatMessage({ id: 'prep.coding.titleHint' })} /></div>
          <div className="field"><label htmlFor="co-url"><FormattedMessage id="prep.coding.url" /></label><input id="co-url" type="url" value={f.url} maxLength={300} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" /></div>
          <div className="row2">
            <div className="field"><label htmlFor="co-type"><FormattedMessage id="prep.coding.type" /></label>
              <select id="co-type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as CodingType })}>{CODING_TYPES.map((t) => <option key={t.key} value={t.key}>{t[loc]}</option>)}</select></div>
            <div className="field"><label htmlFor="co-min"><FormattedMessage id="prep.coding.minutes" /></label><input id="co-min" type="number" min={1} max={600} value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></div>
          </div>
          <fieldset className="field"><legend><FormattedMessage id="prep.coding.result" /></legend>
            <div className="tags">{RESULTS.map((r) => <label key={r} className={`chip toggle${f.result === r ? ' on' : ''}`}><input type="radio" name="co-result" className="sr" checked={f.result === r} onChange={() => setF({ ...f, result: r })} /><FormattedMessage id={`prep.coding.r.${r}`} /></label>)}</div>
          </fieldset>
          <label className="check"><input type="checkbox" checked={f.noAi} onChange={(e) => setF({ ...f, noAi: e.target.checked })} /> <FormattedMessage id="prep.coding.noAiCheck" /></label>
          <div className="field"><label htmlFor="co-note"><FormattedMessage id="prep.coding.note" /></label><textarea id="co-note" rows={3} maxLength={1000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={intl.formatMessage({ id: 'prep.coding.noteHint' })} /></div>
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary" disabled={!f.title.trim()}><FormattedMessage id="prep.coding.save" /></button></div>
        </form>
      </div>
      <h3 className="prep-h3"><FormattedMessage id="prep.coding.logs" /></h3>
      {!logs.length && <p className="muted"><FormattedMessage id="prep.coding.empty" /></p>}
      <ul className="coding-logs">
        {logs.slice(0, 30).map((l) => (
          <li key={l.id}>
            <div>
              <b>{l.url ? <a href={l.url} target="_blank" rel="noreferrer noopener">{l.title}</a> : l.title}</b>
              <span className="chip">{typeName(l.type)}</span>
              <span className={`chip res-${l.redoneAt ? 'solo' : l.result}`}><FormattedMessage id={`prep.coding.r.${l.redoneAt ? 'redone' : l.result}`} /></span>
              {!l.noAi && <span className="chip"><FormattedMessage id="prep.coding.withAi" /></span>}
              <span className="muted small"> {new Date(l.at).toLocaleDateString(intl.locale)} · {l.minutes}<FormattedMessage id="prep.coding.min" /></span>
              {l.note && <p className="small">{l.note}</p>}
            </div>
            <div className="row">
              {l.result !== 'solo' && !l.redoneAt && <button className="btn" onClick={() => setLogs(logs.map((x) => (x.id === l.id ? { ...x, redoneAt: Date.now() } : x)))}><FormattedMessage id="prep.coding.redone" /></button>}
              <button className="btn ghost" aria-label={intl.formatMessage({ id: 'prep.coding.delete' }, { title: l.title })} onClick={() => setLogs(logs.filter((x) => x.id !== l.id))}>×</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- GitHub ----------
const GH = /^[A-Za-z0-9][A-Za-z0-9._-]{0,98}$/u;
function GithubPrep() {
  const { api } = useContainer();
  // 시연판(서버 없음)이면 예시 저장소라는 안내
  const mock = typeof window !== 'undefined' && '__dmiMock' in window;
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const qc = useQueryClient();
  const [login, setLogin] = useLocal('dmi.prep.github', '');
  const [typed, setTyped] = useState(login);
  const [repo, setRepo] = useState<{ owner: string; name: string } | null>(null);
  const [posting, setPosting] = useState('');
  const repos = useQuery({ queryKey: ['github', 'repos', login], queryFn: () => api.career.githubRepos(login), enabled: GH.test(login), retry: false, staleTime: 10 * 60_000 });
  const report = useQuery({ queryKey: ['github', 'report', repo?.owner, repo?.name, posting], queryFn: () => api.career.githubReport(repo!.owner, repo!.name, posting || undefined), enabled: !!repo, retry: false, staleTime: 10 * 60_000 });
  const toCard = useMutation({
    mutationFn: (r: RepoReportDto) => api.career.createExperience({ title: r.draft.title, period: r.draft.period, role: r.draft.role, s: r.draft.star.s, t: r.draft.star.t, a: r.draft.star.a, r: r.draft.star.r, skills: r.draft.skills.slice(0, 20), competencyIds: r.draft.competencyIds.slice(0, 10) }),
    onSuccess: (e) => { void qc.invalidateQueries({ queryKey: careerKey('experiences') }); toast(intl.formatMessage({ id: 'prep.gh.carded' }, { title: e.title }), 'done'); },
    onError: (e) => toast(errText(e), 'error'),
  });
  const submit = (e: React.FormEvent) => { e.preventDefault(); setLogin(githubLogin(typed)); setRepo(null); };
  return (
    <section aria-labelledby="gh-h">
      <h2 id="gh-h" className="sr"><FormattedMessage id="prep.tab.github" /></h2>
      <p className="muted"><FormattedMessage id="prep.gh.lead" /></p>
      {mock && <p className="small muted"><FormattedMessage id="prep.gh.sample" /></p>}
      <div className="prep-tools">
        <form className="gh-form" onSubmit={submit}>
          <div className="field"><label htmlFor="gh-login"><FormattedMessage id="prep.gh.login" /></label>
            <input id="gh-login" value={typed} maxLength={140} onChange={(e) => setTyped(e.target.value)} placeholder={intl.formatMessage({ id: 'prep.gh.loginHint' })} autoComplete="off" spellCheck={false} /></div>
          <button className="btn primary" disabled={!typed.trim()}><FormattedMessage id="prep.gh.load" /></button>
        </form>
        <PostingSelect id="gh-posting" value={posting} onChange={setPosting} />
      </div>
      {login && !GH.test(login) && <p className="err"><FormattedMessage id="prep.gh.badLogin" /></p>}
      {repos.isError && <p className="err" role="alert">{errText(repos.error)}</p>}
      {repos.isPending && repos.fetchStatus === 'fetching' && <p className="muted"><FormattedMessage id="common.loading" /></p>}
      {repos.data && !repos.data.length && <p className="muted"><FormattedMessage id="prep.gh.noRepos" /></p>}
      <div className="gh-layout">
        {repos.data && repos.data.length > 0 && (
          <ul className="gh-repos" aria-label={intl.formatMessage({ id: 'prep.gh.repos' })}>
            {repos.data.map((r) => {
              const [owner, name] = r.fullName.split('/') as [string, string];
              const on = repo?.name === name && repo.owner === owner;
              return (
                <li key={r.fullName}>
                  <button className={`gh-repo${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setRepo({ owner, name })}>
                    <b>{r.name}</b>{r.fork && <span className="chip"><FormattedMessage id="prep.gh.fork" /></span>}
                    <span className="small muted">{[r.language, r.pushedAt.slice(0, 10)].filter(Boolean).join(' · ')}</span>
                    {r.description && <span className="small">{r.description}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {repo && (
          <div className="gh-report">
            {report.isError && <p className="err" role="alert">{errText(report.error)}</p>}
            {report.isPending && <p className="muted"><FormattedMessage id="common.loading" /></p>}
            {report.data && <Report r={report.data} onCard={() => toCard.mutate(report.data!)} carding={toCard.isPending} />}
          </div>
        )}
      </div>
    </section>
  );
}

function Report({ r, onCard, carding }: { r: RepoReportDto; onCard: () => void; carding: boolean }) {
  const intl = useIntl();
  const fails = r.analysis.checks.filter((c) => !c.ok);
  return (
    <div className="map-panel">
      <div className="gh-head">
        <div>
          <h3><a href={r.repo.htmlUrl} target="_blank" rel="noreferrer noopener">{r.repo.fullName}</a></h3>
          {r.repo.description && <p className="muted">{r.repo.description}</p>}
        </div>
        <p className="gh-score" aria-label={intl.formatMessage({ id: 'prep.gh.scoreLabel' }, { n: r.analysis.score })}><b>{r.analysis.score}</b><span>/100</span></p>
      </div>
      {r.analysis.languages.length > 0 && (
        <p className="gh-langs">{r.analysis.languages.map((l) => <span key={l.name} className="chip">{l.name} {l.pct}%</span>)}</p>
      )}
      <h4><FormattedMessage id="prep.gh.checks" values={{ ok: r.analysis.checks.length - fails.length, total: r.analysis.checks.length }} /></h4>
      <ul className="gh-checks">
        {[...fails, ...r.analysis.checks.filter((c) => c.ok)].map((c) => (
          <li key={c.id} className={c.ok ? 'ok' : 'no'}>
            <span aria-hidden>{c.ok ? '✓' : '!'}</span>
            <div><b><FormattedMessage id={`prep.gh.c.${c.id}`} /></b>{!c.ok && <p className="small"><FormattedMessage id={`prep.gh.tip.${c.id}`} values={{ n: c.detail ?? '' }} /></p>}</div>
          </li>
        ))}
      </ul>
      {r.posting && (
        <>
          <h4><FormattedMessage id="prep.gh.vs" values={{ posting: r.posting.title }} /></h4>
          <div className="gh-vs">
            <div><h5><FormattedMessage id="prep.gh.shown" /></h5>{r.posting.shown.length ? <ul>{r.posting.shown.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="muted small">–</p>}</div>
            <div><h5><FormattedMessage id="prep.gh.hidden" /></h5>{r.posting.hidden.length ? <ul>{r.posting.hidden.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="muted small"><FormattedMessage id="prep.gh.allShown" /></p>}</div>
          </div>
        </>
      )}
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 12 }}>
        <p className="small muted"><FormattedMessage id="prep.gh.cardHint" /></p>
        <button className="btn primary" onClick={onCard} disabled={carding}><FormattedMessage id="prep.gh.toCard" /></button>
      </div>
    </div>
  );
}

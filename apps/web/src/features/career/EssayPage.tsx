import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { lintEssay } from '@dmi/core';
import type { EssayIssueKind } from '@dmi/core';
import { useMutation, useQuery } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useSearchParams } from 'react-router';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { careerKey } from './common';
import { compName } from './ExperiencesPage';

const KEY = 'dmi.essay.draft';
const clampLimit = (v: string) => Math.min(5000, Math.max(50, Math.round(Number(v)) || 700));
type Draft = { question: string; limit: number; text: string };
/** 초안은 이 브라우저에만 (서버에 보내는 건 점검할 때뿐) */
function loadDraft(): Draft {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Draft | null; if (v && typeof v.text === 'string') return v; } catch { /* 저장소를 못 쓰면 빈 초안 */ }
  return { question: '', limit: 700, text: '' };
}

/** 자소서 도우미 (JR-09): 문항에 맞는 내 경험 카드를 고르고, 초안의 글자 수·STAR·직무 연결을 점검한다. 글은 내가 쓴다 */
export function EssayPage() {
  const { api } = useContainer();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const [params, setParams] = useSearchParams();
  const posting = params.get('posting') ?? '';
  const postings = useQuery({ queryKey: careerKey('postings'), queryFn: () => api.career.postings() });
  const comps = useQuery({ queryKey: careerKey('competencies'), queryFn: () => api.career.competencies(), staleTime: 60_000 });
  const byId = new Map((comps.data ?? []).map((c) => [c.id, c]));
  const [d, setD] = useState<Draft>(loadDraft);
  // 입력하는 동안은 글자 그대로 두고, 칸을 떠날 때·점검할 때 50~5000으로 맞춘다
  const [limitText, setLimitText] = useState(String(d.limit));
  const limit = clampLimit(limitText);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify({ ...d, limit })); } catch { /* 무시 */ } }, [d, limit]);
  const run = useMutation({
    mutationFn: () => api.career.essay({ question: d.question, postingId: posting || undefined, limit, draft: d.text }),
    onError: (e) => toast(errText(e), 'error'),
  });
  const n = [...d.text].length;
  const r = run.data;
  const [blind, setBlind] = useState(params.get('blind') === '1');
  return (
    <div className="page career">
      <header className="career-head">
        <div>
          <h1><FormattedMessage id="career.essay.title" /></h1>
          <p className="lead"><FormattedMessage id="career.essay.lead" /></p>
        </div>
      </header>
      <div className="essay-layout">
        <form className="essay-form" onSubmit={(e) => { e.preventDefault(); run.mutate(); }}>
          <div className="field">
            <label htmlFor="es-posting"><FormattedMessage id="career.essay.posting" /></label>
            <select id="es-posting" value={posting} onChange={(e) => setParams(e.target.value ? { posting: e.target.value } : {})}>
              <option value="">{intl.formatMessage({ id: 'career.map.none' })}</option>
              {(postings.data ?? []).map((c) => <option key={c.posting.itemId} value={c.posting.itemId}>{[c.posting.company || c.posting.title, c.posting.role].filter(Boolean).join(' · ')}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="es-q"><FormattedMessage id="career.essay.question" /></label>
            <input id="es-q" value={d.question} maxLength={1000} onChange={(e) => setD({ ...d, question: e.target.value })} placeholder={intl.formatMessage({ id: 'career.essay.questionHint' })} />
          </div>
          <div className="field limit-field">
            <label htmlFor="es-limit"><FormattedMessage id="career.essay.limit" /></label>
            <input id="es-limit" type="number" min={50} max={5000} step={50} value={limitText} onChange={(e) => setLimitText(e.target.value)}
              onBlur={() => { setD({ ...d, limit: clampLimit(limitText) }); setLimitText(String(clampLimit(limitText))); }} />
          </div>
          <div className="field">
            <label htmlFor="es-text"><FormattedMessage id="career.essay.draft" /></label>
            <textarea id="es-text" rows={12} maxLength={10_000} value={d.text} onChange={(e) => setD({ ...d, text: e.target.value })} />
            <small className={`count${n > limit ? ' over' : ''}`}><FormattedMessage id="career.essay.count" values={{ n, limit }} /></small>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn primary" disabled={!d.question.trim() || run.isPending}><FormattedMessage id="career.essay.run" /></button>
          </div>
        </form>
        <aside className="map-side">
          <SentencePanel text={d.text} question={d.question} limit={limit} blind={blind} setBlind={setBlind} />
          <div className="map-panel">
            <h3><FormattedMessage id="career.essay.cards" /></h3>
            {!r && <p className="muted"><FormattedMessage id="career.essay.cardsHint" /></p>}
            {r && !r.suggestions.length && <p className="muted"><FormattedMessage id="career.exps.empty" /> <Link to="/experiences"><FormattedMessage id="career.gap.addExp" /></Link></p>}
            <ol className="essay-cards">
              {r?.suggestions.map((s) => (
                <li key={s.experience.id}>
                  <Link to={`/experiences/${encodeURIComponent(s.experience.id)}`}><b>{s.experience.title}</b></Link>
                  {s.forPosting && <span className="by by-claude"><FormattedMessage id="career.essay.forPosting" /></span>}
                  <p>{s.experience.star.a || s.experience.star.s}</p>
                  {s.experience.star.r && <p className="muted">→ {s.experience.star.r}</p>}
                  <div className="tags">{s.competencyIds.filter((c) => byId.has(c)).slice(0, 4).map((c) => <span key={c} className="chip">{compName(byId.get(c), intl.locale, c)}</span>)}</div>
                </li>
              ))}
            </ol>
          </div>
          {r && r.feedback.length > 0 && (
            <div className="map-panel">
              <h3><FormattedMessage id="career.interview.feedback" /></h3>
              <ul className="feedback" aria-label={intl.formatMessage({ id: 'career.interview.feedback' })}>{r.feedback.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

const ISSUE_ORDER: EssayIssueKind[] = ['blind', 'tone', 'long', 'vague', 'cliche', 'repeat', 'self'];
/**
 * 문장 점검 (2026-12, 프리터뷰 참고): 쓰는 동안 바로, 브라우저에서만 계산 (AI 0번).
 * 글자 수(공백 포함·제외·바이트), 문항 유형, 고칠 문장. 블라인드 채용은 공공기관·공기업에 낼 때 켠다
 */
function SentencePanel({ text, question, limit, blind, setBlind }: { text: string; question: string; limit: number; blind: boolean; setBlind: (b: boolean) => void }) {
  const intl = useIntl();
  const t = useDeferredValue(text);
  const q = useDeferredValue(question);
  const r = useMemo(() => lintEssay(t, { locale: intl.locale === 'en' ? 'en' : 'ko', question: q, blind }), [t, q, blind, intl.locale]);
  const pct = Math.min(100, Math.round((r.counts.withSpace / Math.max(1, limit)) * 100));
  const issues = [...r.issues].sort((a, b) => ISSUE_ORDER.indexOf(a.kind) - ISSUE_ORDER.indexOf(b.kind));
  return (
    <section className="map-panel sent-panel" aria-labelledby="sp-h">
      <div className="sp-head"><h3 id="sp-h"><FormattedMessage id="career.essay.lint.title" /></h3><small className="muted"><FormattedMessage id="career.essay.lint.local" /></small></div>
      <p className="sp-count"><b className={r.counts.withSpace > limit ? 'over' : ''}>{r.counts.withSpace}</b> <span>/ {limit}<FormattedMessage id="career.essay.lint.chars" /></span></p>
      <div className="sp-bar" aria-hidden><i style={{ width: `${pct}%` }} className={r.counts.withSpace > limit ? 'over' : ''} /></div>
      <dl className="sp-grid">
        <div><dt><FormattedMessage id="career.essay.lint.withSpace" /></dt><dd>{r.counts.withSpace}</dd></div>
        <div><dt><FormattedMessage id="career.essay.lint.noSpace" /></dt><dd>{r.counts.noSpace}</dd></div>
        <div><dt><FormattedMessage id="career.essay.lint.bytesKs" /></dt><dd>{r.counts.bytesKs}</dd></div>
        <div><dt><FormattedMessage id="career.essay.lint.bytesUtf8" /></dt><dd>{r.counts.bytesUtf8}</dd></div>
      </dl>
      <p className="sp-type"><span><FormattedMessage id="career.essay.lint.type" /></span><b><FormattedMessage id={`career.essay.qtype.${r.type}`} /></b></p>
      <label className="check sp-blindtoggle"><input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} /> <FormattedMessage id="career.essay.lint.blind" /></label>
      {[...text].length < 30
        ? <p className="muted small"><FormattedMessage id="career.essay.lint.wait" /></p>
        : !issues.length
          ? <p className="sp-ok"><FormattedMessage id="career.essay.lint.clean" /></p>
          : (
            <ul className="sp-issues" aria-live="polite">
              {issues.map((i, k) => (
                <li key={`${i.kind}-${k}`} className={`sp-${i.kind}`}>
                  <b><FormattedMessage id={`career.essay.lint.k.${i.kind}`} values={{ n: i.detail ?? '' }} /></b>
                  {i.kind === 'blind' && i.detail && <span className="chip"><FormattedMessage id={`career.essay.lint.blindKind.${i.detail}`} /></span>}
                  <q>{i.quote}</q>
                  <small><FormattedMessage id={`career.essay.lint.tip.${i.kind}`} /></small>
                </li>
              ))}
            </ul>
          )}
    </section>
  );
}

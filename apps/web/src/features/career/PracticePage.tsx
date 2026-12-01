import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useSearchParams } from 'react-router';
import type { DetailKeyDto, DrillDto, PracticeSegmentDto, PracticeStyleDto } from '@dmi/api-contract';
import { DETAIL_KEYS } from '@dmi/core';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { careerKey } from './common';
import { PracticeNotes } from './PracticeNotes';
import { Mascot } from '../../ui/Mascot';

type Turn = { q: string; a: string; gained?: number };
const short = (t: string, n = 24) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t);
const mmss = (s: number) => `${s < 0 ? '-' : ''}${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, '0')}`;

/** 디테일 일곱 칸: 채운 것과 빈 것 (색만이 아니라 글로도) */
export function DetailMeter({ checks }: { checks: Record<DetailKeyDto, boolean> }) {
  return (
    <ul className="detail-meter">
      {(DETAIL_KEYS as readonly DetailKeyDto[]).map((k) => (
        <li key={k} className={checks[k] ? 'on' : ''}>
          <span className="dm-mark" aria-hidden="true">{checks[k] ? '✓' : '·'}</span>
          <FormattedMessage id={`career.detail.${k}`} />
          <span className="sr"><FormattedMessage id={checks[k] ? 'career.detail.have' : 'career.detail.missing'} /></span>
        </li>
      ))}
    </ul>
  );
}

/**
 * 대화 연습: ① 꼬리질문 훈련(내 답에서 단어를 집어 계속 파고든다) ② 20분 모의 대화(시간을 재며 네 단계).
 * 실제로 해 본 사람은 작은 디테일까지 내려간다는 면접 방식을 연습한다. 기록은 이 화면에만 (저장 안 함).
 */
export function PracticePage() {
  const [params, setParams] = useSearchParams();
  const mode = params.get('mode') === 'mock' ? 'mock' : 'drill';
  const set = (m: 'drill' | 'mock') => { const p = new URLSearchParams(params); p.set('mode', m); setParams(p); };
  return (
    <div className="page career">
      <header className="career-head">
        <div>
          <h1><FormattedMessage id="career.practice.title" /></h1>
          <p className="lead"><FormattedMessage id="career.practice.lead" /></p>
        </div>
      </header>
      <div className="seg-tabs" role="tablist" aria-label={useIntl().formatMessage({ id: 'career.practice.title' })}>
        <button role="tab" aria-selected={mode === 'drill'} className={mode === 'drill' ? 'on' : ''} onClick={() => set('drill')}><FormattedMessage id="career.practice.drill" /></button>
        <button role="tab" aria-selected={mode === 'mock'} className={mode === 'mock' ? 'on' : ''} onClick={() => set('mock')}><FormattedMessage id="career.practice.mock" /></button>
      </div>
      {mode === 'drill' ? <Drill /> : <Mock />}
    </div>
  );
}

function Drill() {
  const { api } = useContainer();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const [params, setParams] = useSearchParams();
  const card = params.get('card') ?? '';
  const exps = useQuery({ queryKey: careerKey('experiences'), queryFn: () => api.career.experiences() });
  const [turns, setTurns] = useState<Turn[]>([]);
  const [answer, setAnswer] = useState('');
  const [view, setView] = useState<DrillDto | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const step = useMutation({
    mutationFn: (chain: Turn[]) => api.career.drill({ experienceId: card || undefined, chain: chain.map(({ q, a }) => ({ q, a })) }),
    onError: (e) => toast(errText(e), 'error'),
  });
  // 카드를 바꾸면 처음부터
  useEffect(() => {
    setTurns([]); setAnswer('');
    step.mutate([], { onSuccess: (v) => setView(v) });
  }, [card]);
  const current = turns.length ? view?.next ?? null : view?.start ?? null;
  const send = () => {
    if (!current || !answer.trim()) return;
    const chain = [...turns, { q: current, a: answer.trim() }];
    step.mutate(chain, {
      onSuccess: (v) => { setTurns(chain.map((t, i) => (i === chain.length - 1 ? { ...t, gained: v.gained } : t))); setView(v); setAnswer(''); box.current?.focus(); },
    });
  };
  const done = turns.length > 0 && view && !view.next;
  const exp = (exps.data ?? []).find((e) => e.id === card);
  // 메모에 붙는 "어디서 떠올렸나": 지금 단계 + 카드 제목(없으면 질문 앞부분)
  const where = view ? `${intl.formatMessage({ id: 'career.practice.level' }, { n: done ? turns.length : turns.length + 1 })} · ${short(exp?.title ?? current ?? view.start)}` : null;
  return (
    <div className="practice-layout">
      <div className="drill-main">
        <div className="field">
          <label htmlFor="drill-card"><FormattedMessage id="career.practice.pickCard" /></label>
          <select id="drill-card" value={card} onChange={(e) => { const p = new URLSearchParams(params); if (e.target.value) p.set('card', e.target.value); else p.delete('card'); setParams(p); }}>
            <option value="">{intl.formatMessage({ id: 'career.practice.noCard' })}</option>
            {(exps.data ?? []).map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
          </select>
        </div>
        <ol className="drill-log" aria-live="polite">
          {turns.map((t, i) => (
            <li key={i}>
              <p className="dq"><b><FormattedMessage id="career.practice.level" values={{ n: i + 1 }} /></b> {t.q}</p>
              <p className="da">{t.a}</p>
              {t.gained !== undefined && i > 0 && (
                <p className={`gain${t.gained > 0 ? ' up' : ' stuck'}`}>
                  {t.gained > 0 ? <FormattedMessage id="career.practice.gained" values={{ n: t.gained }} /> : <FormattedMessage id="career.practice.stuck" />}
                </p>
              )}
            </li>
          ))}
        </ol>
        {current && !done && (
          <form className="drill-ask" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <p className="dq now"><b><FormattedMessage id="career.practice.level" values={{ n: turns.length + 1 }} /></b> {current}</p>
            <label className="sr" htmlFor="drill-answer"><FormattedMessage id="career.interview.answer" /></label>
            <textarea id="drill-answer" ref={box} rows={5} maxLength={3000} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={intl.formatMessage({ id: 'career.practice.answerHint' })} />
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <button type="button" className="btn ghost" onClick={() => { setTurns([]); setAnswer(''); step.mutate([], { onSuccess: (v) => setView(v) }); }}><FormattedMessage id="career.practice.restart" /></button>
              <button className="btn primary" disabled={!answer.trim() || step.isPending}><FormattedMessage id="career.practice.next" /></button>
            </div>
          </form>
        )}
        {done && view && (
          <div className="drill-done taped tape-sky" role="status">
            <Mascot mood={view.stuck >= 2 ? 'idle' : 'done'} size={84} />
            <h3><FormattedMessage id="career.practice.doneTitle" values={{ n: view.level, stuck: view.stuck }} /></h3>
            <p><FormattedMessage id={view.stuck >= 2 ? 'career.practice.doneWeak' : 'career.practice.doneGood'} /></p>
            <div className="row">
              <button className="btn" onClick={() => { setTurns([]); step.mutate([], { onSuccess: (v) => setView(v) }); }}><FormattedMessage id="career.practice.restart" /></button>
              {exp && <Link className="btn primary" to={`/experiences/${encodeURIComponent(exp.id)}`}><FormattedMessage id="career.practice.toCard" /></Link>}
            </div>
          </div>
        )}
      </div>
      <aside className="map-side">
        <PracticeNotes mode="drill" context={where} />
        <div className="map-panel">
          <h3><FormattedMessage id="career.practice.meter" /></h3>
          {view && <DetailMeter checks={view.profile.checks} />}
          {view && <p className="muted" style={{ marginTop: 8 }}><FormattedMessage id="career.practice.meterNote" values={{ n: view.profile.score }} /></p>}
        </div>
        {view && view.cardMissing.length > 0 && turns.length === 0 && (
          <div className="map-panel">
            <h3><FormattedMessage id="career.practice.cardHoles" /></h3>
            <p className="muted"><FormattedMessage id="career.practice.cardHolesNote" /></p>
            <div className="tags">{view.cardMissing.map((k) => <span key={k} className="chip"><FormattedMessage id={`career.detail.${k}`} /></span>)}</div>
          </div>
        )}
        <div className="map-panel">
          <h3><FormattedMessage id="career.practice.whyTitle" /></h3>
          <p className="muted"><FormattedMessage id="career.practice.whyBody" /></p>
        </div>
      </aside>
    </div>
  );
}

const STYLES: PracticeStyleDto[] = ['standard', 'tech', 'personality', 'executive'];

function Mock() {
  const { api } = useContainer();
  const intl = useIntl();
  const [params, setParams] = useSearchParams();
  const posting = params.get('posting') ?? '';
  const style = STYLES.find((s) => s === params.get('style')) ?? 'standard';
  const postings = useQuery({ queryKey: careerKey('postings'), queryFn: () => api.career.postings() });
  const plan = useQuery({ queryKey: careerKey('practice', `${posting}|${style}`), queryFn: () => api.career.practice(posting || undefined, style) });
  const [at, setAt] = useState(-1);
  const [used, setUsed] = useState<number[]>([]);
  const [tick, setTick] = useState(0);
  const [notes, setNotes] = useState<string[]>([]);
  const segs: PracticeSegmentDto[] = plan.data ?? [];
  useEffect(() => {
    if (at < 0 || at >= segs.length) return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [at, segs.length]);
  const start = () => { setAt(0); setTick(0); setUsed([]); setNotes(segs.map(() => '')); };
  const next = () => { setUsed((u) => [...u, tick]); setTick(0); setAt((x) => x + 1); };
  const seg = segs[at];
  const total = segs.reduce((n, s) => n + s.minutes * 60, 0);
  const spent = used.reduce((n, s) => n + s, 0) + (seg ? tick : 0);
  return (
    <div className="practice-layout">
      <div className="drill-main">
        <div className="field">
          <label htmlFor="mock-posting"><FormattedMessage id="career.essay.posting" /></label>
          <select id="mock-posting" value={posting} disabled={at >= 0 && at < segs.length} onChange={(e) => { const p = new URLSearchParams(params); if (e.target.value) p.set('posting', e.target.value); else p.delete('posting'); setParams(p); setAt(-1); }}>
            <option value="">{intl.formatMessage({ id: 'career.map.none' })}</option>
            {(postings.data ?? []).map((c) => <option key={c.posting.itemId} value={c.posting.itemId}>{[c.posting.company || c.posting.title, c.posting.role].filter(Boolean).join(' · ')}</option>)}
          </select>
        </div>
        {at < 0 && (
          <fieldset className="mock-styles">
            <legend><FormattedMessage id="career.practice.styleLabel" /></legend>
            <div className="mock-style-grid">
              {STYLES.map((s) => (
                <label key={s} className={`mock-style${style === s ? ' on' : ''}`}>
                  <input type="radio" name="mock-style" className="sr" checked={style === s} onChange={() => { const p = new URLSearchParams(params); if (s === 'standard') p.delete('style'); else p.set('style', s); setParams(p); }} />
                  <b><FormattedMessage id={`career.practice.style.${s}`} /></b>
                  <span><FormattedMessage id={`career.practice.styleHint.${s}`} /></span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {at < 0 && (
          <div className="mock-intro">
            <ol className="mock-plan">
              {segs.map((s) => <li key={s.key}><b><FormattedMessage id={`career.practice.seg.${s.key}`} /></b> <span className="muted"><FormattedMessage id="career.practice.min" values={{ n: s.minutes }} /></span><p>{s.question}</p></li>)}
            </ol>
            <button className="btn primary" disabled={!segs.length} onClick={start}><FormattedMessage id="career.practice.startMock" values={{ n: total / 60 }} /></button>
          </div>
        )}
        {seg && (
          <div className="mock-now">
            <div className="row mock-clock">
              <span className="seg-name"><FormattedMessage id={`career.practice.seg.${seg.key}`} /> ({at + 1}/{segs.length})</span>
              <span className={`clock${tick > seg.minutes * 60 ? ' over' : ''}`} aria-live="off">{mmss(seg.minutes * 60 - tick)}</span>
            </div>
            <h2 className="mock-q">{seg.question}</h2>
            {tick > seg.minutes * 60 && <p className="over-note" role="status"><FormattedMessage id="career.practice.overTime" /></p>}
            <label htmlFor="mock-note"><FormattedMessage id="career.practice.notes" /></label>
            <textarea id="mock-note" rows={6} value={notes[at] ?? ''} onChange={(e) => setNotes(notes.map((n, i) => (i === at ? e.target.value : n)))} placeholder={intl.formatMessage({ id: 'career.practice.notesHint' })} />
            <div className="row" style={{ justifyContent: 'space-between' }}>
              {seg.key === 'hardest' && seg.experienceId
                ? <Link className="btn ghost" to={`/practice?mode=drill&card=${encodeURIComponent(seg.experienceId)}`}><FormattedMessage id="career.practice.toDrill" /></Link>
                : <span />}
              <button className="btn primary" onClick={next}><FormattedMessage id={at === segs.length - 1 ? 'career.practice.finish' : 'career.practice.nextSeg'} /></button>
            </div>
          </div>
        )}
        {at >= segs.length && segs.length > 0 && (
          <div className="drill-done taped tape-sky" role="status">
            <Mascot mood="done" size={84} />
            <h3><FormattedMessage id="career.practice.mockDone" values={{ t: mmss(used.reduce((n, s) => n + s, 0)) }} /></h3>
            <table className="mock-sum">
              <thead><tr><th><FormattedMessage id="career.practice.segCol" /></th><th><FormattedMessage id="career.practice.planCol" /></th><th><FormattedMessage id="career.practice.usedCol" /></th></tr></thead>
              <tbody>{segs.map((s, i) => <tr key={s.key}><td><FormattedMessage id={`career.practice.seg.${s.key}`} /></td><td>{mmss(s.minutes * 60)}</td><td className={(used[i] ?? 0) > s.minutes * 60 ? 'over' : ''}>{mmss(used[i] ?? 0)}</td></tr>)}</tbody>
            </table>
            <button className="btn" onClick={() => setAt(-1)}><FormattedMessage id="career.practice.again" /></button>
          </div>
        )}
      </div>
      <aside className="map-side">
        <PracticeNotes mode="mock" context={seg ? intl.formatMessage({ id: `career.practice.seg.${seg.key}` }) : intl.formatMessage({ id: 'career.notes.before' })} />
        <div className="map-panel">
          <h3><FormattedMessage id="career.practice.clockTitle" /></h3>
          <p className="big-clock">{mmss(Math.max(0, total - spent))}</p>
          <p className="muted"><FormattedMessage id="career.practice.clockNote" values={{ n: total / 60, parts: segs.map((x) => `${intl.formatMessage({ id: `career.practice.seg.${x.key}` })} ${x.minutes}`).join(' · ') }} /></p>
        </div>
        <div className="map-panel">
          <h3><FormattedMessage id="career.practice.tipsTitle" /></h3>
          <ul className="plain"><li><FormattedMessage id="career.practice.tip1" /></li><li><FormattedMessage id="career.practice.tip2" /></li><li><FormattedMessage id="career.practice.tip3" /></li></ul>
        </div>
      </aside>
    </div>
  );
}

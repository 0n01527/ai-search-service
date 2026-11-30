import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { FormattedMessage, FormattedNumber, useIntl } from 'react-intl';
import type { AnswerBody, AnswerDto, AnswerSourceDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useErrorText } from '../../i18n/errors';

type Done = Extract<AnswerDto, { status: 'done' }>;
type State =
  | { s: 'loading' }
  | { s: 'pending'; jobId: string; sources: AnswerSourceDto[]; since: number }
  | { s: 'done'; a: Done }
  | { s: 'none' }
  | { s: 'error'; e: unknown };

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 구독 러너를 이만큼 기다려도 안 오면 무료 AI로 바로 받을 수 있게 한다 */
const OFFER_FALLBACK_MS = 20_000;
const GIVE_UP_MS = 120_000;

/**
 * 찾은 자료로 만든 요약 (FR-20, Day 41). 문장마다 근거 번호를 누르면 그 결과 카드로 간다.
 * 처리 경로·토큰·"저장된 답변 재사용"을 보여 주고, 타이핑 효과는 움직임 줄이기 설정이면 끈다.
 */
export function AnswerPanel({ request, onCite }: { request: AnswerBody; onCite: (s: AnswerSourceDto) => void }) {
  const { api } = useContainer();
  const errText = useErrorText();
  const [state, setState] = useState<State>({ s: 'loading' });
  const [now, setNow] = useState(() => Date.now());
  const key = JSON.stringify(request);

  async function ask(body: AnswerBody) {
    setState({ s: 'loading' });
    try {
      const r = await api.answer(body);
      if (r.status === 'done') setState({ s: 'done', a: r });
      else if (r.status === 'pending') setState({ s: 'pending', jobId: r.jobId, sources: r.sources, since: Date.now() });
      else setState({ s: 'none' });
    } catch (e) {
      setState({ s: 'error', e });
    }
  }
  useEffect(() => { void ask(request); }, [key]); // 질문·필터가 바뀔 때만

  // 러너에 맡긴 답 기다리기: 1.5초마다
  useEffect(() => {
    if (state.s !== 'pending') return;
    let alive = true;
    const t = setInterval(async () => {
      setNow(Date.now());
      try {
        const j = await api.answerJob(state.jobId);
        if (!alive) return;
        if (j.status === 'pending') {
          if (Date.now() - state.since > GIVE_UP_MS) setState({ s: 'error', e: new Error('timeout') });
          return;
        }
        if (j.status !== 'done') { setState({ s: 'error', e: new Error('failed') }); return; }
        setState({ s: 'done', a: { ...j, sources: state.sources } });
      } catch (e) { if (alive) setState({ s: 'error', e }); }
    }, 1500);
    return () => { alive = false; clearInterval(t); };
  }, [state, api]);

  return (
    <section className="answer" aria-live="polite" aria-busy={state.s === 'loading' || state.s === 'pending'} aria-labelledby="answer-title">
      <h3 id="answer-title">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#D9F45A" strokeWidth="2" aria-hidden="true"><path d="M5 5h14v10H9l-4 4z" /></svg>
        <FormattedMessage id="answer.title" />
      </h3>
      {state.s === 'loading' && <p className="typing"><FormattedMessage id="answer.loading" /></p>}
      {state.s === 'pending' && (
        <>
          <p className="typing"><FormattedMessage id="answer.pending" /></p>
          {now - state.since > OFFER_FALLBACK_MS && (
            <p><button type="button" className="btn sm" onClick={() => void ask({ ...request, prefer: 'workers-ai' })}><FormattedMessage id="answer.useFree" /></button></p>
          )}
          <Foot sources={state.sources} onCite={onCite}><FormattedMessage id="answer.via.runnerWaiting" values={{ b: (c: ReactNode) => <b>{c}</b> }} /></Foot>
        </>
      )}
      {state.s === 'none' && <p><FormattedMessage id="answer.none" /></p>}
      {state.s === 'error' && <p role="alert">{state.e instanceof Error && (state.e.message === 'timeout' || state.e.message === 'failed') ? <FormattedMessage id="answer.failed" /> : errText(state.e)}</p>}
      {state.s === 'done' && <DoneBody a={state.a} onCite={onCite} />}
    </section>
  );
}

function DoneBody({ a, onCite }: { a: Done; onCite: (s: AnswerSourceDto) => void }) {
  const animate = !a.cached && !reduced();
  const [shown, setShown] = useState(animate ? 0 : a.answer.length);
  useEffect(() => {
    if (!animate) { setShown(a.answer.length); return; }
    let i = 0, raf = 0;
    const step = () => { i = Math.min(a.answer.length, i + 3); setShown(i); if (i < a.answer.length) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [a, animate]);
  const bySource = useMemo(() => new Map(a.sources.map((s) => [s.n, s])), [a.sources]);
  const done = shown >= a.answer.length;
  return (
    <>
      <p className={done ? undefined : 'typing'}>
        {/* 화면 낭독기는 다 쓴 글을 한 번에 읽게 */}
        <span className="sr">{done ? null : a.answer}</span>
        <span aria-hidden={!done}>{renderCited(a.answer.slice(0, shown), bySource, onCite)}</span>
      </p>
      <Foot sources={a.sources} onCite={onCite}>
        {a.cached ? <FormattedMessage id="answer.via.cached" values={{ b: (c: ReactNode) => <b>{c}</b> }} />
          : a.provider === 'runner' ? <FormattedMessage id="answer.via.runner" values={{ b: (c: ReactNode) => <b>{c}</b>, tokens: <FormattedNumber value={a.inputTokens + a.outputTokens} /> }} />
          : a.provider === 'workers-ai' ? <FormattedMessage id="answer.via.workersAi" values={{ b: (c: ReactNode) => <b>{c}</b> }} />
          : <FormattedMessage id="answer.via.other" values={{ b: (c: ReactNode) => <b>{c}</b>, name: a.provider }} />}
      </Foot>
    </>
  );
}

/** 답 글의 [1] 표시를 근거 버튼으로 (글은 텍스트로만 그린다: HTML을 만들지 않음) */
function renderCited(text: string, sources: Map<number, AnswerSourceDto>, onCite: (s: AnswerSourceDto) => void): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\[(\d{1,2})\]/gu;
  let at = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const s = sources.get(Number(m[1]));
    if (!s) continue;
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push(<Cite key={m.index} s={s} onCite={onCite} />);
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

function Cite({ s, onCite }: { s: AnswerSourceDto; onCite: (s: AnswerSourceDto) => void }) {
  const intl = useIntl();
  return (
    <sup>
      <button type="button" className="cite" onClick={() => onCite(s)} title={s.title} aria-label={intl.formatMessage({ id: 'answer.cite' }, { n: s.n, title: s.title })}>[{s.n}]</button>
    </sup>
  );
}

function Foot({ sources, onCite, children }: { sources: AnswerSourceDto[]; onCite: (s: AnswerSourceDto) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className="foot" ref={ref}>
      <span>
        <FormattedMessage id="answer.sources" values={{ n: sources.length, b: (c: ReactNode) => <b>{c}</b> }} />{' '}
        {sources.map((s) => (
          <button key={s.n} type="button" className="src" onClick={() => onCite(s)} title={s.snippet}>[{s.n}] {s.title.length > 18 ? `${s.title.slice(0, 18)}…` : s.title}</button>
        ))}
      </span>
      <span>{children}</span>
    </div>
  );
}

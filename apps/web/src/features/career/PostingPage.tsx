import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useNavigate, useParams } from 'react-router';
import type { GapRowDto, PostingDto, StageDto, VerdictDto } from '@dmi/api-contract';
import { CONDITION_RE } from '@dmi/core';
import { useContainer } from '../../providers';
import { Modal } from '../../ui/Modal';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { ApiError } from '../../api/client';
import { RecommendBox } from './RecommendBox';
import { ByTag, DDay, ReadinessBar, STAGE_LIST, careerKey } from './common';
import { Mascot } from '../../ui/Mascot';

const VERDICTS: VerdictDto[] = ['met', 'partial', 'missing'];

/** 공고 하나: 요구 항목마다 내 경험과의 판정(근거 포함), 준비도, 다음에 할 일 (갭 분석) */
export function PostingPage() {
  const { id = '' } = useParams();
  const { api } = useContainer();
  const nav = useNavigate();
  const intl = useIntl();
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const detail = useQuery({ queryKey: careerKey('posting', id), queryFn: () => api.career.posting(id) });
  const gap = useQuery({
    queryKey: careerKey('gap', id), queryFn: () => api.career.gap(id), enabled: detail.isSuccess,
    refetchInterval: (q) => (q.state.data?.refining ? 5000 : false),
  });
  const exps = useQuery({ queryKey: careerKey('experiences'), queryFn: () => api.career.experiences() });
  const [editing, setEditing] = useState(false);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['career'] }); };
  const move = useMutation({ mutationFn: (s: StageDto) => api.career.move(id, s), onSuccess: refresh, onError: (e) => toast(errText(e), 'error') });
  const judge = useMutation({
    mutationFn: (a: { rid: string; verdict: VerdictDto; exp: string | null }) => api.career.setMatch(a.rid, a.verdict, a.exp),
    onSuccess: refresh, onError: (e) => toast(errText(e), 'error'),
  });

  if (detail.isError) {
    const nf = detail.error instanceof ApiError && detail.error.code === 'not_found';
    return <div className="page"><div className="empty" role="alert"><Mascot mood="error" size={84} /><h3><FormattedMessage id={nf ? 'career.posting.notFound' : 'errors.INTERNAL'} /></h3><p><Link to="/postings"><FormattedMessage id="career.posting.backList" /></Link></p></div></div>;
  }
  if (!detail.data) return <p className="page muted"><FormattedMessage id="common.loading" /></p>;
  const p = detail.data.posting;
  const g = gap.data;
  const stage = detail.data.application?.stage ?? 'interested';

  return (
    <div className="page career">
      <a href="/postings" className="back" onClick={(e) => { e.preventDefault(); nav('/postings'); }}>← <FormattedMessage id="career.posting.backList" /></a>
      <header className="posting-head">
        <div>
          <div className="row posting-kicker"><DDay d={g?.dDay ?? null} />{p.deadline && <span className="muted"><FormattedMessage id="career.posting.deadline" values={{ d: p.deadline }} /></span>}</div>
          <h1>{p.company || p.title}</h1>
          <p className="lead">{p.role || <FormattedMessage id="career.posting.noRole" />}{p.employment && !p.employment.split(/[\s·,]+/u).every((w) => p.role.includes(w)) ? ` · ${p.employment}` : ''}</p>
        </div>
        <div className="posting-actions">
          <label className="field stage-field">
            <span><FormattedMessage id="career.board.stage" /></span>
            <select value={stage} onChange={(e) => move.mutate(e.target.value as StageDto)}>
              {STAGE_LIST.map((s) => <option key={s} value={s}>{intl.formatMessage({ id: `career.stage.${s}` })}</option>)}
            </select>
          </label>
          <div className="row">
            <Link className="btn primary" to={`/interview/${encodeURIComponent(id)}`}><FormattedMessage id="career.posting.interview" /></Link>
            <Link className="btn" to={`/essay?posting=${encodeURIComponent(id)}`}><FormattedMessage id="nav.essay" /></Link>
            <button className="btn" onClick={() => setEditing(true)}><FormattedMessage id="career.posting.edit" /></button>
            <Link className="btn" to={`/items/${encodeURIComponent(id)}`}><FormattedMessage id="career.posting.source" /></Link>
          </div>
        </div>
      </header>

      {/* 지원하기 전에 "붙으면 무슨 일을 하나"부터 한눈에 */}
      <section className="job-brief" aria-labelledby="job-brief-h">
        <h2 id="job-brief-h"><FormattedMessage id="career.posting.brief" /></h2>
        <p className="job-brief-role"><b>{p.role || p.title}</b>{p.employment ? <span className="muted"> · {p.employment}</span> : null}</p>
        {p.duties.length > 0
          ? <ul>{p.duties.map((d) => <li key={d}>{d}</li>)}</ul>
          : <p className="muted"><FormattedMessage id="career.posting.briefNone" /></p>}
        <p className="job-brief-note"><FormattedMessage id="career.posting.briefNote" /> <Link to={`/items/${encodeURIComponent(id)}`}><FormattedMessage id="career.posting.source" /></Link></p>
      </section>

      {p.stages.length > 0 && (
        <section className="posting-facts">
          <div><h3><FormattedMessage id="career.posting.stages" /></h3><ol className="steps">{p.stages.map((s) => <li key={s}>{s}</li>)}</ol></div>
        </section>
      )}

      <section className="gap">
        <div className="section-h"><h2><FormattedMessage id="career.gap.title" /></h2>{g && <ByTag by={g.by} />}</div>
        {!g && <p className="muted"><FormattedMessage id="common.loading" /></p>}
        {g && (
          <>
            <div className="gap-summary">
              <ReadinessBar r={g.readiness} />
              <p className="note"><FormattedMessage id="career.readiness.note" /></p>
              {g.refining && <p className="refining" role="status"><FormattedMessage id="career.gap.refining" /></p>}
            </div>
            {g.rows.length > 0 && <GapPlain rows={g.rows} hasExps={(exps.data ?? []).length > 0} />}
            {!g.rows.length && <div className="empty"><Mascot mood="idle" size={84} /><FormattedMessage id="career.gap.noReqs" /></div>}
            {g.rows.length > 0 && !(exps.data ?? []).length && <p className="hint"><FormattedMessage id="career.gap.noExps" /> <Link to="/experiences"><FormattedMessage id="career.gap.addExp" /></Link></p>}
            <ol className="gap-rows">
              {g.rows.map((r) => <GapRow key={r.requirement.id} row={r} exps={exps.data ?? []} busy={judge.isPending} onJudge={(verdict, exp) => judge.mutate({ rid: r.requirement.id, verdict, exp })} />)}
            </ol>
          </>
        )}
      </section>
      <RecommendBox postingId={id} />
      <PostingEditor open={editing} posting={p} onClose={() => setEditing(false)} onSaved={refresh} />
    </div>
  );

}

/** 지원 자격 같은 '조건' 항목: 경험으로 채우는 게 아니라 해당되는지 스스로 확인할 것 */
const CONDITION = CONDITION_RE;

/** 갭 분석을 사람 말로: 갖춘 것 / 보완할 것 / 내가 확인할 조건, 그리고 먼저 할 일 */
export function GapPlain({ rows, hasExps }: { rows: GapRowDto[]; hasExps: boolean }) {
  const cond = rows.filter((r) => CONDITION.test(r.requirement.text));
  const rest = rows.filter((r) => !cond.includes(r));
  const v = (r: GapRowDto) => r.match?.verdict ?? 'missing';
  const met = rest.filter((r) => v(r) === 'met');
  const part = rest.filter((r) => v(r) === 'partial');
  const miss = rest.filter((r) => v(r) === 'missing');
  // 먼저 할 일: 필수 부족 → 필수 부분 → 우대 부족 순으로 3개
  const first = [...miss.filter((r) => r.requirement.kind === 'must'), ...part.filter((r) => r.requirement.kind === 'must'), ...miss.filter((r) => r.requirement.kind === 'pref'), ...part.filter((r) => r.requirement.kind === 'pref')].slice(0, 3);
  const short = (t: string) => (t.length > 46 ? `${t.slice(0, 45)}…` : t);
  const col = (id: string, cls: string, list: GapRowDto[], extra?: (r: GapRowDto) => string | null) => (
    <div className={`gp-col ${cls}`}>
      <h3><FormattedMessage id={id} values={{ n: list.length }} /></h3>
      {list.length ? <ul>{list.map((r) => <li key={r.requirement.id}><span className={`kind kind-${r.requirement.kind}`}><FormattedMessage id={`career.req.${r.requirement.kind}`} /></span> {short(r.requirement.text)}{extra?.(r) ? <small> — {extra(r)}</small> : null}</li>)}</ul> : <p className="muted"><FormattedMessage id="career.plain.none" /></p>}
    </div>
  );
  return (
    <div className="gap-plain" aria-label="한눈에 보기">
      <div className="gp-cols">
        {col('career.plain.met', 'gp-met', met, (r) => r.experience?.title ?? null)}
        {col('career.plain.fix', 'gp-fix', [...miss, ...part], (r) => (v(r) === 'partial' ? '조금 부족' : null))}
        {cond.length > 0 && col('career.plain.cond', 'gp-cond', cond)}
      </div>
      {first.length > 0 && (
        <div className="gp-first">
          <h3><FormattedMessage id="career.plain.first" /></h3>
          <ol>
            {first.map((r) => (
              <li key={r.requirement.id}>
                <b>{short(r.requirement.text)}</b>
                <span>{v(r) === 'partial'
                  ? <FormattedMessage id="career.plain.doPartial" values={{ exp: r.experience?.title ?? '' }} />
                  : <FormattedMessage id={hasExps ? 'career.plain.doMissing' : 'career.plain.doNoExp'} />}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {cond.length > 0 && <p className="gp-note"><FormattedMessage id="career.plain.condNote" /></p>}
    </div>
  );
}

function GapRow({ row, exps, busy, onJudge }: { row: GapRowDto; exps: { id: string; title: string }[]; busy: boolean; onJudge: (v: VerdictDto, exp: string | null) => void }) {
  const intl = useIntl();
  const r = row.requirement;
  const m = row.match;
  const verdict = m?.verdict ?? 'missing';
  const exp = m?.experienceId ?? '';
  const label = (id: string) => intl.formatMessage({ id });
  return (
    <li className={`gap-row v-${verdict}`}>
      <div className="gap-req">
        <span className={`kind kind-${r.kind}`}><FormattedMessage id={`career.req.${r.kind}`} /></span>
        <p>{r.text}</p>
        <details className="quote">
          <summary><FormattedMessage id="career.gap.quote" /></summary>
          <blockquote><mark>{r.quote.replace(/^\s*[-–•·*▪○●◦]\s*/u, '')}</mark></blockquote>
        </details>
      </div>
      <div className="gap-judge">
        <div className="row">
          <label className="sr" htmlFor={`v-${r.id}`}><FormattedMessage id="career.gap.verdict" /></label>
          <select id={`v-${r.id}`} value={verdict} disabled={busy} onChange={(e) => {
            const v = e.target.value as VerdictDto;
            // 충족·부분은 근거 경험이 있어야 한다: 고른 게 없으면 첫 경험을 붙인다
            onJudge(v, v === 'missing' ? null : exp || exps[0]?.id || null);
          }}>
            {VERDICTS.map((v) => <option key={v} value={v} disabled={v !== 'missing' && !exps.length}>{label(`career.verdict.${v}`)}</option>)}
          </select>
          <label className="sr" htmlFor={`e-${r.id}`}><FormattedMessage id="career.gap.evidence" /></label>
          <select id={`e-${r.id}`} value={exp} disabled={busy || !exps.length} onChange={(e) => onJudge(e.target.value ? (verdict === 'missing' ? 'partial' : verdict) : 'missing', e.target.value || null)}>
            <option value="">{label('career.gap.noEvidence')}</option>
            {exps.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
          <ByTag by={m?.by ?? null} />
        </div>
        {m?.reason && <p className="reason">{m.reason}</p>}
        {row.experience && <Link className="evidence-link" to={`/experiences/${encodeURIComponent(row.experience.id)}`}>{row.experience.title}</Link>}
      </div>
    </li>
  );
}

function PostingEditor({ open, posting, onClose, onSaved }: { open: boolean; posting: PostingDto; onClose: () => void; onSaved: () => void }) {
  const intl = useIntl();
  const { api } = useContainer();
  const toast = useToast();
  const errText = useErrorText();
  const [f, setF] = useState({ company: posting.company, role: posting.role, employment: posting.employment, deadline: posting.deadline ?? '' });
  const save = useMutation({
    mutationFn: () => api.career.patchPosting(posting.itemId, { ...f, deadline: f.deadline || null }),
    onSuccess: () => { onSaved(); onClose(); toast(intl.formatMessage({ id: 'career.saved' }), 'done'); },
    onError: (e) => toast(errText(e), 'error'),
  });
  const field = (k: keyof typeof f, type = 'text') => (
    <div className="field">
      <label htmlFor={`pe-${k}`}><FormattedMessage id={`career.posting.f.${k}`} /></label>
      <input id={`pe-${k}`} type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </div>
  );
  return (
    <Modal open={open} title={intl.formatMessage({ id: 'career.posting.edit' })} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {field('company')}{field('role')}{field('employment')}{field('deadline', 'date')}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}><FormattedMessage id="common.cancel" /></button>
          <button className="btn primary" disabled={save.isPending}><FormattedMessage id="common.save" /></button>
        </div>
      </form>
    </Modal>
  );
}

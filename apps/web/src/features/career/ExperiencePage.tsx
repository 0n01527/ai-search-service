import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useNavigate, useParams } from 'react-router';
import type { ExperienceDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { ApiError } from '../../api/client';
import { careerKey } from './common';
import { cardDepth } from '@dmi/core';
import { DetailMeter } from './PracticePage';
import { compName } from './ExperiencesPage';
import { Mascot } from '../../ui/Mascot';

type Form = { title: string; period: string; role: string; s: string; t: string; a: string; r: string; skills: string; competencyIds: string[] };
const toForm = (e: ExperienceDto): Form => ({ title: e.title, period: e.period, role: e.role, ...e.star, skills: e.skills.join(', '), competencyIds: e.competencyIds });
const STAR = ['s', 't', 'a', 'r'] as const;

/** 경험 카드 하나: STAR 칸을 고치면 그 칸은 AI가 다시 덮지 않는다 */
export function ExperiencePage() {
  const { id = '' } = useParams();
  const { api } = useContainer();
  const intl = useIntl();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const q = useQuery({ queryKey: careerKey('experience', id), queryFn: () => api.career.experience(id) });
  const comps = useQuery({ queryKey: careerKey('competencies'), queryFn: () => api.career.competencies(), staleTime: 60_000 });
  const [f, setF] = useState<Form | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (q.data) setF(toForm(q.data)); }, [q.data]);
  const save = useMutation({
    mutationFn: (x: Form) => api.career.patchExperience(id, { ...x, skills: x.skills.split(/[,，]/u).map((s) => s.trim()).filter(Boolean).slice(0, 20) }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['career'] }); toast(intl.formatMessage({ id: 'career.saved' }), 'done'); },
    onError: (e) => toast(errText(e), 'error'),
  });
  const del = useMutation({
    mutationFn: () => api.career.deleteExperience(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['career'] }); nav('/experiences', { replace: true }); },
    onError: (e) => toast(errText(e), 'error'),
  });

  if (q.isError) {
    const nf = q.error instanceof ApiError && q.error.code === 'not_found';
    return <div className="page"><div className="empty" role="alert"><Mascot mood="error" size={84} /><h3><FormattedMessage id={nf ? 'career.exp.notFound' : 'errors.INTERNAL'} /></h3><p><Link to="/experiences"><FormattedMessage id="career.exp.backList" /></Link></p></div></div>;
  }
  if (!q.data || !f) return <p className="page muted"><FormattedMessage id="common.loading" /></p>;
  const e = q.data;
  const edited = new Set(e.edited);
  const set = (k: keyof Form) => (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value });
  const toggle = (cid: string) => setF({ ...f, competencyIds: f.competencyIds.includes(cid) ? f.competencyIds.filter((x) => x !== cid) : [...f.competencyIds, cid].slice(0, 10) });
  const dirty = JSON.stringify(f) !== JSON.stringify(toForm(e));
  const chosen = new Set(f.competencyIds);
  const allComps = comps.data ?? [];

  return (
    <div className="page career narrow">
      <a href="/experiences" className="back" onClick={(ev) => { ev.preventDefault(); nav('/experiences'); }}>← <FormattedMessage id="career.exp.backList" /></a>
      <form className="exp-form" onSubmit={(ev) => { ev.preventDefault(); save.mutate(f); }}>
        <div className="field big">
          <label htmlFor="ex-title"><FormattedMessage id="career.exp.f.title" /></label>
          <input id="ex-title" value={f.title} maxLength={80} required onChange={set('title')} />
        </div>
        <div className="two">
          <div className="field"><label htmlFor="ex-period"><FormattedMessage id="career.exp.f.period" /></label><input id="ex-period" value={f.period} maxLength={40} onChange={set('period')} /></div>
          <div className="field"><label htmlFor="ex-role"><FormattedMessage id="career.exp.f.role" /></label><input id="ex-role" value={f.role} maxLength={80} onChange={set('role')} /></div>
        </div>
        <fieldset className="star">
          <legend><FormattedMessage id="career.exp.star" /></legend>
          {STAR.map((k) => (
            <div key={k} className="field star-field">
              <label htmlFor={`ex-${k}`}>
                <b className="star-letter">{k.toUpperCase()}</b> <FormattedMessage id={`career.exp.f.${k}`} />
                {edited.has(k) && <span className="by by-me"><FormattedMessage id="career.by.me" /></span>}
              </label>
              <textarea id={`ex-${k}`} rows={3} maxLength={1500} value={f[k]} onChange={set(k)} placeholder={intl.formatMessage({ id: `career.exp.hint.${k}` })} />
            </div>
          ))}
        </fieldset>
        <div className="field"><label htmlFor="ex-skills"><FormattedMessage id="career.exp.f.skills" /></label><input id="ex-skills" value={f.skills} onChange={set('skills')} placeholder="Java, MySQL, Git" /></div>
        <fieldset className="comp-pick">
          <legend><FormattedMessage id="career.exp.f.competencies" /></legend>
          <div className="tags">
            {allComps.map((c) => (
              <button key={c.id} type="button" className={`chip toggle${chosen.has(c.id) ? ' on' : ''}`} aria-pressed={chosen.has(c.id)} onClick={() => toggle(c.id)}>{compName(c, intl.locale, c.id)}</button>
            ))}
          </div>
        </fieldset>
        <section className="map-panel depth-panel" aria-labelledby="depth-h">
          <h3 id="depth-h"><FormattedMessage id="career.practice.cardHoles" /></h3>
          <p className="muted"><FormattedMessage id="career.exp.depthNote" /></p>
          <DetailMeter checks={cardDepth({ title: f.title, role: f.role, star: { s: f.s, t: f.t, a: f.a, r: f.r } }).checks} />
          <Link className="btn" style={{ marginTop: 10 }} to={`/practice?mode=drill&card=${encodeURIComponent(e.id)}`}><FormattedMessage id="career.exp.drill" /></Link>
        </section>
        <div className="row form-foot">
          {e.itemId && <Link className="btn ghost" to={`/items/${encodeURIComponent(e.itemId)}`}><FormattedMessage id="career.exp.source" values={{ t: e.itemTitle ?? '' }} /></Link>}
          <span className="spacer" />
          {asking
            ? <><span className="muted"><FormattedMessage id="career.exp.deleteAsk" /></span><button type="button" className="btn" onClick={() => setAsking(false)}><FormattedMessage id="common.cancel" /></button><button type="button" className="btn danger-fill" onClick={() => del.mutate()}><FormattedMessage id="career.exp.delete" /></button></>
            : <button type="button" className="btn danger" onClick={() => setAsking(true)}><FormattedMessage id="career.exp.delete" /></button>}
          <button className="btn primary" disabled={!dirty || save.isPending}><FormattedMessage id="common.save" /></button>
        </div>
      </form>
    </div>
  );
}

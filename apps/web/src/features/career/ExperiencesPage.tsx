import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useNavigate } from 'react-router';
import type { CompetencyDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { Modal } from '../../ui/Modal';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { useTasks } from '../ingest/IngestProvider';
import { competencyGroup } from '@dmi/core';
import { AddSource, careerKey } from './common';
import { Mascot } from '../../ui/Mascot';

export const compName = (c: CompetencyDto | undefined, locale: string, id: string) => (c ? (locale === 'en' ? c.nameEn ?? c.name : c.name) : id);

/** 경험 카드: 과제·동아리·알바·수상 자료에서 STAR 카드를 뽑고, 직접 쓸 수도 있다 */
export function ExperiencesPage() {
  const { api } = useContainer();
  const intl = useIntl();
  const nav = useNavigate();
  const tasks = useTasks();
  const busy = tasks.some((t) => t.stage !== 'done' && t.stage !== 'error' && t.stage !== 'awaiting');
  const list = useQuery({ queryKey: careerKey('experiences'), queryFn: () => api.career.experiences(), refetchInterval: busy ? 4000 : false });
  const comps = useQuery({ queryKey: careerKey('competencies'), queryFn: () => api.career.competencies(), staleTime: 60_000 });
  const byId = new Map((comps.data ?? []).map((c) => [c.id, c]));
  const [writing, setWriting] = useState(false);
  const cards = list.data ?? [];
  return (
    <div className="page career">
      <header className="career-head">
        <div>
          <h1><FormattedMessage id="career.exps.title" /></h1>
          <p className="lead"><FormattedMessage id="career.exps.lead" /></p>
        </div>
        <div className="row">
          <AddSource purpose="experience" />
          <button className="btn" onClick={() => setWriting(true)}><FormattedMessage id="career.exps.write" /></button>
        </div>
      </header>
      {list.isPending && <p className="muted"><FormattedMessage id="common.loading" /></p>}
      {!list.isPending && !cards.length && <div className="empty"><Mascot mood="idle" size={84} /><h3><FormattedMessage id="career.exps.empty" /></h3><p><FormattedMessage id="career.exps.emptyHelp" /></p></div>}
      <ul className="exp-grid">
        {cards.map((e) => (
          <li key={e.id}>
            <Link className="exp-card" to={`/experiences/${encodeURIComponent(e.id)}`}>
              <h3>{e.title}</h3>
              <p className="exp-meta">{[e.period, e.role].filter(Boolean).join(' · ') || <FormattedMessage id="career.exps.noMeta" />}</p>
              <p className="exp-result">{e.star.r || e.star.a || <span className="muted"><FormattedMessage id="career.exps.noStar" /></span>}</p>
              <div className="tags">{e.competencyIds.filter((c) => byId.has(c)).slice(0, 4).map((c) => <span key={c} className={`chip comp-chip g-${competencyGroup(c, byId.get(c)!.kind)}`}>{compName(byId.get(c), intl.locale, c)}</span>)}</div>
              <p className="exp-source">{e.itemTitle ? <FormattedMessage id="career.exps.from" values={{ t: e.itemTitle }} /> : <FormattedMessage id="career.exps.manual" />}</p>
            </Link>
          </li>
        ))}
      </ul>
      <NewExperience open={writing} onClose={() => setWriting(false)} onMade={(id) => nav(`/experiences/${encodeURIComponent(id)}`)} />
    </div>
  );
}

function NewExperience({ open, onClose, onMade }: { open: boolean; onClose: () => void; onMade: (id: string) => void }) {
  const intl = useIntl();
  const { api } = useContainer();
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const [title, setTitle] = useState('');
  const make = useMutation({
    mutationFn: () => api.career.createExperience({ title: title.trim() }),
    onSuccess: (e) => { void qc.invalidateQueries({ queryKey: ['career'] }); setTitle(''); onClose(); onMade(e.id); },
    onError: (e) => toast(errText(e), 'error'),
  });
  return (
    <Modal open={open} title={intl.formatMessage({ id: 'career.exps.write' })} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (title.trim()) make.mutate(); }}>
        <div className="field">
          <label htmlFor="newExpTitle"><FormattedMessage id="career.exp.f.title" /></label>
          <input id="newExpTitle" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder={intl.formatMessage({ id: 'career.exps.titleHint' })} />
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}><FormattedMessage id="common.cancel" /></button>
          <button className="btn primary" disabled={!title.trim() || make.isPending}><FormattedMessage id="career.exps.make" /></button>
        </div>
      </form>
    </Modal>
  );
}

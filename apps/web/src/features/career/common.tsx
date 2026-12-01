/** 취업 준비 화면들이 같이 쓰는 조각: 마감 배지, 준비도 막대, 자료 넣기 버튼 */
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { FormattedMessage, useIntl } from 'react-intl';
import type { PurposeDto, ReadinessDto, StageDto } from '@dmi/api-contract';
import { STAGES } from '@dmi/core';
import { Modal } from '../../ui/Modal';
import { useIngest } from '../ingest/IngestProvider';
import { isUrl } from '../ingest/kinds';
import './career.css';

export const STAGE_LIST = STAGES as StageDto[];
export const careerKey = (...k: (string | undefined)[]) => ['career', ...k.filter((x): x is string => !!x)];

/** 마감 색: 7일까지 빨강(soon), 14일까지 노랑(mid), 그 뒤 파랑(far). 보드 칩과 탑승권 조각이 같이 쓴다 */
export type DDayTone = 'none' | 'past' | 'soon' | 'mid' | 'far';
export const ddayTone = (d: number | null): DDayTone => (d === null ? 'none' : d < 0 ? 'past' : d <= 7 ? 'soon' : d <= 14 ? 'mid' : 'far');

/** D-day: 지난 공고는 "마감", 없으면 표시하지 않는다 */
export function DDay({ d }: { d: number | null }) {
  if (d === null) return null;
  const tone = ddayTone(d);
  return (
    <span className={`dday ${tone}`}>
      {d < 0 ? <FormattedMessage id="career.dday.past" /> : d === 0 ? <FormattedMessage id="career.dday.today" /> : <FormattedMessage id="career.dday.left" values={{ n: d }} />}
    </span>
  );
}

/** 탑승권 오른쪽 조각: 남은 날을 크게 (글은 왼쪽 DDay가 읽어 주므로 장식) */
export function TicketStub({ d }: { d: number | null }) {
  const tone = d === 0 ? 'soon today' : ddayTone(d);
  return (
    <div className={`stub ${tone}`} aria-hidden="true">
      {d === null ? <b><FormattedMessage id="career.dday.none" /></b>
        : d < 0 ? <b><FormattedMessage id="career.dday.past" /></b>
        : d === 0 ? <b><FormattedMessage id="career.dday.today" /></b>
        : <b>D-{d}</b>}
    </div>
  );
}

/** 준비도: 공고 요구와 내 경험이 겹치는 정도 (합격 예측이 아님). 필수를 따로 보여 준다 */
export function ReadinessBar({ r, compact = false }: { r: ReadinessDto; compact?: boolean }) {
  const intl = useIntl();
  const pct = Math.round(r.score * 100);
  // 지원 조건만 있는 공고(경험으로 채울 항목이 없음)는 0%가 아니라 '—'
  const none = r.must.total + r.pref.total === 0;
  return (
    <div className={`readiness${compact ? ' compact' : ''}`}>
      <div className="readiness-top">
        <b>{none ? '—' : `${pct}%`}</b>
        <span>{none ? <FormattedMessage id="career.readiness.onlyCond" /> : <FormattedMessage id="career.readiness.must" values={{ met: r.must.met, partial: r.must.partial, total: r.must.total }} />}</span>
      </div>
      <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={intl.formatMessage({ id: 'career.readiness.label' })}>
        <i style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function StageName({ s }: { s: StageDto }) {
  return <FormattedMessage id={`career.stage.${s}`} />;
}

/** 공고·경험 화면에서 자료 넣기: 넣는 화면이 용도를 정한다 */
export function AddSource({ purpose }: { purpose: Exclude<PurposeDto, 'other'> }) {
  const intl = useIntl();
  const q = useIngest();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const submit = () => {
    const t = text.trim();
    if (!t) return;
    const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
    q.add(lines.every(isUrl) ? lines.map((url) => ({ type: 'url' as const, url, purpose })) : [{ type: 'text', text: t, purpose }]);
    setText('');
    setOpen(false);
  };
  return (
    <div className="row add-source">
      <button className="btn primary" onClick={() => fileRef.current?.click()}><FormattedMessage id={`career.add.${purpose}.file`} /></button>
      <button className="btn" onClick={() => setOpen(true)}><FormattedMessage id={`career.add.${purpose}.paste`} /></button>
      <input ref={fileRef} type="file" multiple hidden data-testid={`${purpose}-file`} onChange={(e) => { q.add(Array.from(e.target.files ?? []).map((file) => ({ type: 'file' as const, file, purpose }))); e.target.value = ''; }} />
      <Modal open={open} title={intl.formatMessage({ id: `career.add.${purpose}.paste` })} onClose={() => setOpen(false)}>
        <p className="muted" style={{ margin: '4px 0 10px' }}><FormattedMessage id={`career.add.${purpose}.help`} /></p>
        <label className="sr" htmlFor={`paste-${purpose}`}><FormattedMessage id={`career.add.${purpose}.paste`} /></label>
        <textarea id={`paste-${purpose}`} className="paste-box" value={text} onChange={(e) => setText(e.target.value)} rows={9} />
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button className="btn" onClick={() => setOpen(false)}><FormattedMessage id="common.cancel" /></button>
          <button className="btn primary" onClick={submit} disabled={!text.trim()}><FormattedMessage id="ingest.paste.save" /></button>
        </div>
      </Modal>
    </div>
  );
}

/** 누가 정했는지: Claude·나. 기본값인 '규칙'은 보여 줘도 뜻이 없어 숨긴다 (사용자 의견) */
export function ByTag({ by }: { by: 'rules' | 'claude' | 'me' | null }) {
  if (!by || by === 'rules') return null;
  return <span className={`by by-${by}`}><FormattedMessage id={`career.by.${by}`} /></span>;
}

const PURPOSES: PurposeDto[] = ['posting', 'experience', 'other'];
/** 자료 화면에서 용도 바꾸기: 바꾸면 그 자료로 다시 해석한다 */
export function PurposeSwitch({ itemId }: { itemId: string }) {
  const { api } = useContainer();
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const intl = useIntl();
  const doc = useQuery({ queryKey: careerKey('doc', itemId), queryFn: () => api.career.doc(itemId) });
  const set = useMutation({
    mutationFn: (p: PurposeDto) => api.career.setPurpose(itemId, p),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['career'] }); toast(intl.formatMessage({ id: 'career.purpose.changed' }), 'done'); },
    onError: (e) => toast(errText(e), 'error'),
  });
  if (!doc.data) return null;
  const cur = doc.data.purpose;
  return (
    <div className="purpose-switch" role="group" aria-label={intl.formatMessage({ id: 'career.purpose.label' })}>
      <span><FormattedMessage id="career.purpose.label" /></span>
      {PURPOSES.map((p) => (
        <button key={p} type="button" className="btn sm" aria-pressed={cur === p} disabled={set.isPending} onClick={() => { if (p !== cur) set.mutate(p); }}>
          <FormattedMessage id={`career.purpose.${p}`} />
        </button>
      ))}
      {cur === 'posting' && <Link to={`/postings/${encodeURIComponent(itemId)}`}><FormattedMessage id="career.purpose.openPosting" /></Link>}
      {cur === 'experience' && <Link to="/experiences"><FormattedMessage id="career.purpose.openExps" /></Link>}
    </div>
  );
}

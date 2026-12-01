import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link, useParams } from 'react-router';
import type { QuestionDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { ByTag, careerKey } from './common';
import { Mascot } from '../../ui/Mascot';

/** 면접 준비: 공고의 요구 항목과 내 경험 카드에서 나올 질문, 답을 쓰면 STAR·수치·직무 연결을 점검 */
export function InterviewPage() {
  const { postingId = '' } = useParams();
  const { api } = useContainer();
  const posting = useQuery({ queryKey: careerKey('posting', postingId), queryFn: () => api.career.posting(postingId) });
  const qs = useQuery({
    queryKey: careerKey('interview', postingId), queryFn: () => api.career.interview(postingId),
    refetchInterval: (q) => (q.state.data?.refining ? 5000 : false),
  });
  const intl = useIntl();
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const refresh = useMutation({
    mutationFn: () => api.career.refreshInterview(postingId),
    onSuccess: (data) => { qc.setQueryData(careerKey('interview', postingId), data); toast(intl.formatMessage({ id: 'career.interview.refreshed' }), 'done'); },
    onError: (e) => toast(errText(e), 'error'),
  });
  const p = posting.data?.posting;
  return (
    <div className="page career narrow">
      <Link to={`/postings/${encodeURIComponent(postingId)}`} className="back">← <FormattedMessage id="career.interview.back" /></Link>
      <h1><FormattedMessage id="career.interview.title" /></h1>
      {p && <p className="lead">{[p.company, p.role].filter(Boolean).join(' · ')}</p>}
      <p className="note"><FormattedMessage id="career.interview.lead" /></p>
      <p className="row interview-actions" style={{ marginTop: 10 }}>
        <Link className="btn" to="/practice?mode=drill"><FormattedMessage id="career.practice.drill" /></Link>
        <Link className="btn" to={`/practice?mode=mock&posting=${encodeURIComponent(postingId)}`}><FormattedMessage id="career.practice.mock" /></Link>
        <button type="button" className="btn" onClick={() => refresh.mutate()} disabled={refresh.isPending || !qs.data} title={intl.formatMessage({ id: 'career.interview.refreshHint' })}>
          <FormattedMessage id="career.interview.refresh" />
        </button>
      </p>
      {qs.isError && <div className="empty" role="alert"><Mascot mood="error" size={84} /><FormattedMessage id="career.posting.notFound" /></div>}
      {qs.data?.refining && <p className="refining" role="status"><FormattedMessage id="career.interview.refining" /></p>}
      <ol className="questions">
        {(qs.data?.questions ?? []).map((q) => <Question key={q.id} q={q} postingId={postingId} />)}
      </ol>
    </div>
  );
}

function Question({ q, postingId }: { q: QuestionDto; postingId: string }) {
  const { api } = useContainer();
  const intl = useIntl();
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const [text, setText] = useState(q.answer);
  const check = useMutation({
    mutationFn: () => api.career.answer(q.id, text),
    onSuccess: () => void qc.invalidateQueries({ queryKey: careerKey('interview', postingId) }),
    onError: (e) => toast(errText(e), 'error'),
  });
  const fb = check.data?.feedback ?? q.feedback;
  return (
    <li className="question">
      <div className="row q-head">
        <span className={`kind kind-${q.kind}`}><FormattedMessage id={`career.qkind.${q.kind}`} /></span>
        <ByTag by={q.by} />
      </div>
      <h3>{q.text}</h3>
      <label className="sr" htmlFor={`ans-${q.id}`}><FormattedMessage id="career.interview.answer" /></label>
      <textarea id={`ans-${q.id}`} rows={4} maxLength={3000} value={text} onChange={(e) => setText(e.target.value)} placeholder={intl.formatMessage({ id: 'career.interview.answerHint' })} />
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <small className="muted"><FormattedMessage id="career.interview.chars" values={{ n: text.length }} /></small>
        <button className="btn" disabled={!text.trim() || check.isPending} onClick={() => check.mutate()}><FormattedMessage id="career.interview.check" /></button>
      </div>
      {fb.length > 0 && (
        <ul className="feedback" aria-label={intl.formatMessage({ id: 'career.interview.feedback' })}>
          {fb.map((x) => <li key={x}>{x}</li>)}
        </ul>
      )}
    </li>
  );
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { Link } from 'react-router';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { DDay, careerKey } from './common';
import { compName } from './ExperiencesPage';

const enc = encodeURIComponent;
/** 공고 맞춤 추천: 같이 준비하면 좋은 비슷한 공고, 부족한 역량을 메울 수 있는 내 자료 */
export function RecommendBox({ postingId }: { postingId: string }) {
  const { api } = useContainer();
  const intl = useIntl();
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const q = useQuery({ queryKey: careerKey('recommend', postingId), queryFn: () => api.career.recommend(postingId) });
  const comps = useQuery({ queryKey: careerKey('competencies'), queryFn: () => api.career.competencies(), staleTime: 60_000 });
  const byId = new Map((comps.data ?? []).map((c) => [c.id, c]));
  const card = useMutation({
    mutationFn: (itemId: string) => api.career.setPurpose(itemId, 'experience'),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['career'] }); toast(intl.formatMessage({ id: 'career.today.made' }), 'done'); },
    onError: (e) => toast(errText(e), 'error'),
  });
  const r = q.data;
  // 역량 이름표가 오기 전에는 그리지 않는다 (잠깐 "sql" 같은 내부 이름이 보이던 것)
  if (!r || !comps.data || (!r.similar.length && !r.materials.length)) return null;
  return (
    <section className="recommend" aria-labelledby="rec-h">
      <div className="section-h"><h2 id="rec-h"><FormattedMessage id="career.rec.title" /></h2><span className="muted small-note"><FormattedMessage id="career.today.note" /></span></div>
      <div className="rec-grid">
        {r.materials.length > 0 && (
          <div className="map-panel">
            <h3><FormattedMessage id="career.rec.materials" /></h3>
            <ul className="rec-list">
              {r.materials.map((m) => (
                <li key={m.itemId}>
                  <Link to={`/items/${enc(m.itemId)}`}><b>{m.title}</b></Link>
                  <p><FormattedMessage id="career.rec.materialWhy" values={{ c: compName(byId.get(m.competencyId), intl.locale, m.competencyId), req: m.requirement }} /></p>
                  <button className="btn sm" disabled={card.isPending} onClick={() => card.mutate(m.itemId)}><FormattedMessage id="career.today.make_card.cta" /></button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {r.similar.length > 0 && (
          <div className="map-panel">
            <h3><FormattedMessage id="career.rec.similar" /></h3>
            <ul className="rec-list">
              {r.similar.map((s) => (
                <li key={s.postingId}>
                  <Link to={`/postings/${enc(s.postingId)}`}><b>{s.company || s.role}</b>{s.role && s.company ? ` · ${s.role}` : ''}</Link>
                  <div className="row" style={{ gap: 8, marginTop: 4 }}>
                    <DDay d={s.dDay} />
                    <span className="muted"><FormattedMessage id="career.rec.similarWhy" values={{ pct: Math.round(s.score * 100), ready: s.readiness }} /></span>
                  </div>
                  <div className="tags">{s.shared.slice(0, 5).map((c) => <span key={c} className="chip">{compName(byId.get(c), intl.locale, c)}</span>)}</div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import { Link } from 'react-router';
import type { StarDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useErrorText } from '../../i18n/errors';

/** 별 자세히 보기 (데스크톱은 오른쪽 패널, 모바일은 하단 시트): 요약·메타데이터·원본 열기 */
export function StarPanel({ star, clusterName, planets, onClose, onEnter, onEnterStar, onOpen, chunkHref }: {
  star: StarDto; clusterName: string;
  /** 별에 들어가 있으면 그 조각들 (행성). 키보드·화면 낭독기로도 원문 위치로 갈 수 있게 목록으로도 보여 준다 */
  planets: { id: string; label: string; text: string }[] | null;
  onClose: () => void; onEnter: () => void; onEnterStar: () => void; onOpen: () => void; chunkHref: (chunkId: string) => string;
}) {
  const { api } = useContainer();
  const intl = useIntl();
  const errText = useErrorText();
  const item = useQuery({ queryKey: ['item', star.id], queryFn: () => api.items.get(star.id) });
  const closeRef = useRef<HTMLButtonElement>(null);
  // 패널이 열리면 닫기 버튼으로 초점을 옮겨 키보드로 바로 다룰 수 있게
  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, [star.id]);
  const it = item.data;
  const original = it?.hasFile ? api.items.fileUrl(it.id) : it?.sourceUrl ?? null;

  return (
    <aside className="u-panel" aria-labelledby="u-panel-title" data-star={star.id}>
      <button ref={closeRef} className="close" type="button" onClick={onClose} aria-label={intl.formatMessage({ id: 'universe.panel.close' })}>×</button>
      <span className="chip u-chip"><span className="dot" style={{ background: star.color }} />{clusterName}</span>
      <h3 id="u-panel-title">{star.title}</h3>
      {item.isPending && <p className="muted"><FormattedMessage id="common.loading" /></p>}
      {item.isError && <p className="err">{errText(item.error)}</p>}
      {it && (
        <>
          {it.summaryShort && <p>{it.summaryShort}</p>}
          <dl className="u-meta">
            <div><dt><FormattedMessage id="item.docType" /></dt><dd><FormattedMessage id={`kind.${it.kind}`} />{it.docType && ` · ${it.docType}`}</dd></div>
            <div><dt><FormattedMessage id="universe.panel.saved" /></dt><dd><FormattedDate value={it.createdAt} year="numeric" month="short" day="numeric" /></dd></div>
            {it.docDate && <div><dt><FormattedMessage id="item.docDate" /></dt><dd>{it.docDate}</dd></div>}
          </dl>
          {it.tags.length > 0 && <div className="tags">{it.tags.slice(0, 6).map((tag) => <span key={tag} className="chip">{tag}</span>)}</div>}
        </>
      )}
      <div className="u-actions">
        <button className="btn primary" type="button" onClick={onOpen}><FormattedMessage id="universe.panel.detail" /></button>
        {original && <a className="btn" href={original} target="_blank" rel="noopener noreferrer"><FormattedMessage id={it?.hasFile ? 'universe.panel.original' : 'item.openSource'} /></a>}
        {!planets && <button className="btn ghost" type="button" onClick={onEnterStar}><FormattedMessage id="universe.panel.planets" /></button>}
        <button className="btn ghost" type="button" onClick={onEnter}><FormattedMessage id="universe.panel.enter" /></button>
      </div>
      {planets && (
        <section className="u-planets" aria-labelledby="u-planets-title">
          <h4 id="u-planets-title"><FormattedMessage id="universe.panel.planetsTitle" values={{ n: planets.length }} /></h4>
          <ol>
            {planets.slice(0, 36).map((p) => (
              <li key={p.id}><Link to={chunkHref(p.id)}><b>{p.label}</b><span>{p.text}</span></Link></li>
            ))}
          </ol>
        </section>
      )}
    </aside>
  );
}

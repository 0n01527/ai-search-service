import { useEffect, useMemo, useRef, useState } from 'react';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useContainer } from '../../providers';
import { Thumb } from '../ingest/ItemRow';
import { formatLocator } from '../search/locator';
import { useErrorText } from '../../i18n/errors';
import { ChunkText } from '../../ui/ChunkText';
import { PdfViewer } from './PdfViewer';
import { MetaEditor } from './MetaEditor';
import { ShareButton } from '../share/ShareModal';
import { Comments } from '../comments/Comments';

type Tab = 'orig' | 'text';
/** 원본을 화면에 그릴 수 있는 종류 (공유 화면도 같이 쓴다) */
export const PREVIEWABLE: string[] = ['pdf', 'img', 'url'];

/** 영상 근거로 들어왔으면 그 장면부터 (유튜브 t=초) */
function sceneUrl(url: string, kind: string, time?: string | number): string {
  if (kind !== 'video' || typeof time !== 'string' || !/^\d{1,2}:\d{2}(:\d{2})?$/u.test(time)) return url;
  const sec = time.split(':').map(Number).reduce((s, n) => s * 60 + n, 0);
  try { const u = new URL(url); u.searchParams.set('t', `${sec}s`); return u.toString(); } catch { return url; }
}

/** 항목 상세 (FR-18·19): 원본 미리보기·본문(검색용 변환)·근거 위치 강조·AI 정보·비슷한 자료 */
export function ItemPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const focusChunk = params.get('chunk');
  const words = useMemo(() => (params.get('q') ?? '').split(/\s+/u).filter(Boolean), [params]);
  const nav = useNavigate();
  const intl = useIntl();
  const errText = useErrorText();
  const { api } = useContainer();
  const item = useQuery({ queryKey: ['item', id], queryFn: () => api.items.get(id), retry: false });
  const chunks = useQuery({ queryKey: ['item', id, 'chunks'], queryFn: () => api.items.chunks(id), enabled: item.isSuccess });
  const related = useQuery({ queryKey: ['item', id, 'related'], queryFn: () => api.items.related(id), enabled: item.isSuccess });
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.categories(), staleTime: 60_000 });
  const it = item.data;
  const canPreview = !!it && it.hasFile && PREVIEWABLE.includes(it.kind);
  const [tab, setTab] = useState<Tab>('orig');
  // 근거 위치로 들어오면 본문 탭에서 그 조각을 보여 준다 (PDF는 원본 쪽으로)
  useEffect(() => { if (it) setTab(focusChunk && it.kind !== 'pdf' ? 'text' : canPreview ? 'orig' : 'text'); }, [it, focusChunk, canPreview]);
  // 주소는 항목마다 한 번만 만든다 (미리보기가 다시 불러오지 않게)
  const fileUrl = useMemo(() => (item.data?.hasFile ? api.items.fileUrl(item.data.id) : ''), [api, item.data?.id, item.data?.hasFile]);
  const focusLocator = chunks.data?.find((c) => c.id === focusChunk)?.locator;

  if (item.isError) return <div className="page"><div className="empty" role="alert"><h3>{errText(item.error)}</h3><p><Link to="/"><FormattedMessage id="item.backHome" /></Link></p></div></div>;
  if (!it) return <p className="page muted"><FormattedMessage id="common.loading" /></p>;
  const cat = cats.data?.find((c) => c.id === it.categoryId);
  const file = fileUrl;
  const page = typeof focusLocator?.page === 'number' ? focusLocator.page : undefined;

  return (
    <div className="page">
      <a href="/" className="back" onClick={(e) => { e.preventDefault(); nav(-1); }}>← <FormattedMessage id="item.back" /></a>
      <div className="detail">
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="chip">{intl.formatMessage({ id: `kind.${it.kind}` })}</span>
            {cat && <span className="chip cat"><span className="dot" style={{ background: cat.color }} />{cat.name}</span>}
            <span className="muted" style={{ fontSize: 13 }}><FormattedMessage id="search.savedOn" values={{ date: <FormattedDate value={it.createdAt} year="numeric" month="short" day="numeric" /> }} /></span>
            {it.status !== 'ready' && <span className="proc"><FormattedMessage id={`ingest.status.${it.status}`} /></span>}
          </div>
          <h1 style={{ marginTop: 8, overflowWrap: 'anywhere' }}>{it.title}</h1>
          {it.summaryShort && <p className="muted" style={{ margin: '8px 0 0', maxWidth: '70ch' }}>{it.summaryShort}</p>}
          <div className="tabs" role="tablist" style={{ marginTop: 18 }}>
            <button role="tab" aria-selected={tab === 'orig'} disabled={!canPreview} onClick={() => setTab('orig')}><FormattedMessage id="item.tab.orig" /></button>
            <button role="tab" aria-selected={tab === 'text'} onClick={() => setTab('text')}><FormattedMessage id="item.tab.text" /></button>
          </div>
          <div className="preview" role="tabpanel">
            {tab === 'orig' && canPreview ? (
              <Original item={it} url={file} page={page} />
            ) : (
              <Body chunks={chunks.data ?? []} focus={focusChunk} words={words} />
            )}
          </div>
        </div>
        <aside className="side">
          <div className="box">
            <h3><FormattedMessage id="item.ai" /> {it.aiProvider && <span className="chip"><FormattedMessage id={`item.provider.${it.aiProvider}`} /></span>}</h3>
            {it.summaryLong && <p style={{ margin: '0 0 10px', fontSize: 14 }}>{it.summaryLong}</p>}
            <dl className="meta-list">
              {it.docType && <><dt><FormattedMessage id="item.docType" /></dt><dd>{it.docType}</dd></>}
              {it.docDate && <><dt><FormattedMessage id="item.docDate" /></dt><dd>{it.docDate}</dd></>}
              {!!it.entities.length && <><dt><FormattedMessage id="item.entities" /></dt><dd>{it.entities.join(', ')}</dd></>}
              <dt><FormattedMessage id="item.file" /></dt><dd style={{ overflowWrap: 'anywhere' }}>{it.fileName}</dd>
            </dl>
            <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
              {it.hasFile && <a className="btn" href={api.items.fileUrl(it.id, true)} download={it.fileName}><FormattedMessage id="item.download" /></a>}
              {it.sourceUrl && <a className="btn ghost" href={sceneUrl(it.sourceUrl, it.kind, focusLocator?.time)} target="_blank" rel="noopener noreferrer"><FormattedMessage id={it.kind === 'video' && focusLocator?.time ? 'item.openScene' : 'item.openSource'} values={{ time: focusLocator?.time }} /></a>}
              <ShareButton scope="item" targetId={it.id} label={it.title} />
            </div>
          </div>
          <MetaEditor item={it} />
          <div className="box related">
            <h3><FormattedMessage id="item.related" /></h3>
            {related.data?.length ? related.data.map((r) => (
              <a key={r.item.id} href={`/items/${r.item.id}`} onClick={(e) => { e.preventDefault(); nav(`/items/${r.item.id}`); }}>
                <Thumb kind={r.item.kind} name={r.item.fileName} />
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.item.title}</span>
                {r.score !== null && r.score > 0 && r.score <= 1 && <small>{intl.formatNumber(r.score, { style: 'percent' })}</small>}
              </a>
            )) : <p className="muted" style={{ margin: 0, fontSize: 14 }}><FormattedMessage id="item.related.none" /></p>}
          </div>
        </aside>
      </div>
      <Comments source={{
        key: ['item', it.id, 'comments'], askName: false,
        list: () => api.items.comments(it.id), add: (b) => api.items.addComment(it.id, b.body), remove: (cid) => api.items.deleteComment(it.id, cid),
      }} />
    </div>
  );
}

export function Original({ item, url, page }: { item: { kind: string; title: string }; url: string; page?: number }) {
  const intl = useIntl();
  if (!url) return <p className="muted"><FormattedMessage id="item.noPreview" /></p>;
  if (item.kind === 'img') return <img src={url} alt={item.title} />;
  if (item.kind === 'pdf') return <PdfViewer url={url} page={page} title={item.title} />;
  // 링크 사본은 스크립트가 돌지 못하게 sandbox
  return <iframe className="viewer" title={intl.formatMessage({ id: 'item.snapshot' })} src={url} sandbox="" referrerPolicy="no-referrer" />;
}

export function Body({ chunks, focus, words }: { chunks: { id: string; text: string; locator: Record<string, string | number> }[]; focus: string | null; words: string[] }) {
  const intl = useIntl();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    const el = ref.current?.querySelector<HTMLElement>(`[data-chunk="${CSS.escape(focus)}"]`);
    el?.scrollIntoView?.({ block: 'center', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    el?.focus?.({ preventScroll: true });
  }, [focus, chunks]);
  if (!chunks.length) return <p className="muted"><FormattedMessage id="item.noText" /></p>;
  return (
    <div className="doc" ref={ref}>
      {chunks.map((c) => {
        const where = formatLocator(intl, c.locator);
        const on = c.id === focus;
        return (
          <div key={c.id} data-chunk={c.id} tabIndex={on ? -1 : undefined} className={`chunk${on ? ' focus-chunk' : ''}`}>
            {where && <span className="pg">{where}</span>}
            <ChunkText text={c.text} words={words} />
          </div>
        );
      })}
    </div>
  );
}

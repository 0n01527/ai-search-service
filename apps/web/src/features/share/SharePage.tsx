import { useEffect, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { GuestItemDto, GuestSearchHitDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { ApiError } from '../../api/client';
import { useErrorText } from '../../i18n/errors';
import { BrandMark, IconSearch } from '../../ui/icons';
import { Highlight, HighlightWords } from '../../ui/Highlight';
import { Thumb } from '../ingest/ItemRow';
import { formatLocator } from '../search/locator';
import { Body, Original, PREVIEWABLE } from '../item/ItemPage';
import { GuestSend } from './GuestSend';
import { Comments } from '../comments/Comments';
import { useMe } from '../auth/session';
import './share.css';

/** 공유 화면 공통 틀: 로그인 없이, 읽기 전용 표시, 거절 사유 */
function GuestFrame({ token, children }: { token: string; children: (share: NonNullable<ReturnType<typeof useShareHead>['data']>) => ReactNode }) {
  const head = useShareHead(token);
  const errText = useErrorText();
  const code = head.error instanceof ApiError ? head.error.code : null;
  return (
    <div className="guest">
      <header className="guest-top">
        <Link to={`/s/${token}`} className="row guest-brand"><BrandMark /><b><FormattedMessage id="app.name" /></b></Link>
        <span className="chip"><FormattedMessage id="share.guest.readonly" /></span>
      </header>
      <main className="guest-main">
        {head.isPending && <p className="muted" role="status"><FormattedMessage id="common.loading" /></p>}
        {head.isError && (
          <div className="empty" role="alert">
            <h1>{code === 'SHARE_LOGIN_REQUIRED' ? <FormattedMessage id="share.guest.loginTitle" /> : errText(head.error)}</h1>
            {code === 'SHARE_LOGIN_REQUIRED' && (
              <>
                <p><FormattedMessage id="share.guest.loginBody" /></p>
                <Link className="btn primary" to={`/login?next=${encodeURIComponent(location.pathname.startsWith('/s/') ? location.pathname : `/s/${token}`)}`}><FormattedMessage id="auth.submit.login" /></Link>
              </>
            )}
            {(code === 'SHARE_EXPIRED' || code === 'SHARE_REVOKED' || code === 'not_found') && <p><FormattedMessage id="share.guest.askOwner" /></p>}
          </div>
        )}
        {head.data && children(head.data)}
      </main>
    </div>
  );
}

function useShareHead(token: string) {
  const { api } = useContainer();
  return useQuery({ queryKey: ['share', token], queryFn: () => api.shares.open(token), retry: false });
}

/**
 * 공유 링크로 연 화면 (FR-26, OpenShare): 범위 안 자료 목록과 검색. 로그인 없이, 읽기 전용.
 * 항목 하나를 공유했으면 바로 그 항목을 보여 준다.
 */
export function SharePage() {
  const { token = '' } = useParams();
  return (
    <GuestFrame token={token}>
      {(share) => (share.scope === 'item' ? (
        <>
          <p className="muted guest-kicker" style={{ marginBottom: 12 }}><Kicker owner={share.ownerName} expiresAt={share.expiresAt} isOwner={share.isOwner} /></p>
          <SingleItem token={token} />
        </>
      ) : (
        <section aria-labelledby="share-title">
          <ShareHead title={share.title} owner={share.ownerName} expiresAt={share.expiresAt} isOwner={share.isOwner} />
          <p className="muted" style={{ margin: '0 0 16px' }}><FormattedMessage id="share.guest.categoryLead" /></p>
          <GuestBrowse token={token} />
          {share.canUpload && <GuestSend token={token} ownerName={share.ownerName} />}
        </section>
      ))}
    </GuestFrame>
  );
}

function Kicker({ owner, expiresAt, isOwner }: { owner: string; expiresAt: number | null; isOwner: boolean }) {
  return (
    <>
      {isOwner ? <FormattedMessage id="share.guest.mine" /> : <FormattedMessage id="share.guest.from" values={{ name: owner }} />}
      {expiresAt && <> · <FormattedMessage id="share.until" values={{ date: <FormattedDate key="d" value={expiresAt} month="short" day="numeric" /> }} /></>}
    </>
  );
}
function ShareHead({ title, owner, expiresAt, isOwner }: { title: string; owner: string; expiresAt: number | null; isOwner: boolean }) {
  return (
    <>
      <p className="muted guest-kicker"><Kicker owner={owner} expiresAt={expiresAt} isOwner={isOwner} /></p>
      <h1 id="share-title">{title}</h1>
    </>
  );
}

/** 항목 공유: 목록 없이 바로 그 항목 */
function SingleItem({ token }: { token: string }) {
  const { api } = useContainer();
  const list = useQuery({ queryKey: ['share', token, 'items'], queryFn: () => api.shares.items(token) });
  const id = list.data?.items[0]?.id;
  if (list.isPending) return <p className="muted" role="status"><FormattedMessage id="common.loading" /></p>;
  if (!id) return <div className="empty" role="alert"><h2><FormattedMessage id="errors.not_found" /></h2></div>;
  return <GuestItemView token={token} id={id} single />;
}

function GuestBrowse({ token }: { token: string }) {
  const { api } = useContainer();
  const intl = useIntl();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [draft, setDraft] = useState(q);
  useEffect(() => setDraft(q), [q]);
  const items = useInfiniteQuery({
    queryKey: ['share', token, 'items'],
    queryFn: ({ pageParam }) => api.shares.items(token, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: !q,
  });
  const search = useQuery({ queryKey: ['share', token, 'search', q], queryFn: () => api.shares.search(token, q), enabled: !!q });
  const errText = useErrorText();
  const submit = (e: FormEvent) => { e.preventDefault(); const v = draft.trim(); setParams(v ? { q: v } : {}); };
  const all = useMemo(() => items.data?.pages.flatMap((p) => p.items) ?? [], [items.data]);

  return (
    <>
      <form className="search guest-search" role="search" onSubmit={submit}>
        <IconSearch />
        <label htmlFor="guest-q" className="sr"><FormattedMessage id="share.guest.searchLabel" /></label>
        <input id="guest-q" type="search" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={intl.formatMessage({ id: 'share.guest.searchPlaceholder' })} enterKeyHint="search" />
      </form>
      {q ? (
        <div aria-live="polite">
          {search.isPending && <p className="muted"><FormattedMessage id="common.loading" /></p>}
          {search.isError && <p className="err" role="alert">{errText(search.error)}</p>}
          {search.data && (
            <>
              <p className="muted" style={{ fontSize: 13.5 }}>
                <FormattedMessage id="share.guest.found" values={{ n: search.data.results.length }} />{' '}
                <button type="button" className="btn ghost sm" onClick={() => setParams({})}><FormattedMessage id="share.guest.showAll" /></button>
              </p>
              {search.data.results.length ? (
                <ul className="guest-list">{search.data.results.map((h) => <li key={h.item.id}><GuestCard token={token} item={h.item} hit={h} words={search.data.words} q={q} /></li>)}</ul>
              ) : (
                <div className="empty"><p><FormattedMessage id="share.guest.noResults" /></p></div>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          {items.isPending && <p className="muted"><FormattedMessage id="common.loading" /></p>}
          {items.isSuccess && !all.length && <div className="empty"><p><FormattedMessage id="share.guest.emptyCategory" /></p></div>}
          <ul className="guest-list">{all.map((it) => <li key={it.id}><GuestCard token={token} item={it} /></li>)}</ul>
          {items.hasNextPage && <button type="button" className="btn" onClick={() => void items.fetchNextPage()} disabled={items.isFetchingNextPage}><FormattedMessage id="lib.more" /></button>}
        </>
      )}
    </>
  );
}

function GuestCard({ token, item, hit, words = [], q }: { token: string; item: GuestItemDto; hit?: GuestSearchHitDto; words?: string[]; q?: string }) {
  const intl = useIntl();
  const where = hit?.evidence ? formatLocator(intl, hit.evidence.locator) : '';
  const to = `/s/${token}/items/${encodeURIComponent(item.id)}${hit?.evidence ? `?chunk=${encodeURIComponent(hit.evidence.chunkId)}&q=${encodeURIComponent(q ?? '')}` : ''}`;
  return (
    <article className="result guest-card">
      <div style={{ minWidth: 0 }}>
        <div className="head">
          <span className="chip">{intl.formatMessage({ id: `kind.${item.kind}` })}</span>
          {item.categoryName && <span className="chip cat"><span className="dot" style={{ background: item.categoryColor ?? undefined }} />{item.categoryName}</span>}
          <span className="muted" style={{ fontSize: 12.5 }}><FormattedDate value={item.createdAt} month="short" day="numeric" /></span>
        </div>
        <h3><Link to={to}><HighlightWords text={item.title} words={words} /></Link></h3>
        {item.summaryShort && <p className="sum"><HighlightWords text={item.summaryShort} words={words} /></p>}
        {hit?.evidence && (
          <div className="evidence">
            <Highlight text={hit.evidence.snippet} ranges={hit.evidence.ranges} prefix={hit.evidence.prefix} suffix={hit.evidence.suffix} />
            {where && <span className="where">{where}</span>}
          </div>
        )}
      </div>
      <Thumb kind={item.kind as never} name={item.fileName} />
    </article>
  );
}

/** 공유로 보는 항목 하나 (/s/:token/items/:id) */
export function ShareItemPage() {
  const { token = '', id = '' } = useParams();
  return <GuestFrame token={token}>{() => <GuestItemView token={token} id={id} />}</GuestFrame>;
}

function GuestItemView({ token, id, single }: { token: string; id: string; single?: boolean }) {
  const { api } = useContainer();
  // 로그인한 사람이면 그 이름으로, 아니면 이름을 적는다
  const me = useMe();
  const intl = useIntl();
  const nav = useNavigate();
  const errText = useErrorText();
  const [params] = useSearchParams();
  const focus = params.get('chunk');
  const words = useMemo(() => (params.get('q') ?? '').split(/\s+/u).filter(Boolean), [params]);
  const data = useQuery({ queryKey: ['share', token, 'item', id], queryFn: () => api.shares.item(token, id), retry: false });
  const it = data.data?.item;
  const canPreview = !!it && it.hasFile && PREVIEWABLE.includes(it.kind);
  const [tab, setTab] = useState<'orig' | 'text'>('text');
  useEffect(() => { if (it) setTab(focus && it.kind !== 'pdf' ? 'text' : canPreview ? 'orig' : 'text'); }, [it, focus, canPreview]);
  const fileUrl = useMemo(() => (it?.hasFile ? api.shares.fileUrl(token, it.id) : ''), [api, token, it?.id, it?.hasFile]);
  if (data.isError) return <div className="empty" role="alert"><h2>{errText(data.error)}</h2>{!single && <p><Link to={`/s/${token}`}><FormattedMessage id="share.guest.back" /></Link></p>}</div>;
  if (!it) return <p className="muted" role="status"><FormattedMessage id="common.loading" /></p>;
  const page = typeof data.data?.chunks.find((c) => c.id === focus)?.locator.page === 'number' ? Number(data.data?.chunks.find((c) => c.id === focus)?.locator.page) : undefined;
  return (
    <>
      {!single && <a href={`/s/${token}`} className="back" onClick={(e) => { e.preventDefault(); nav(`/s/${token}`); }}>← <FormattedMessage id="share.guest.back" /></a>}
      <div className="detail guest-detail">
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="chip">{intl.formatMessage({ id: `kind.${it.kind}` })}</span>
            {it.categoryName && <span className="chip cat"><span className="dot" style={{ background: it.categoryColor ?? undefined }} />{it.categoryName}</span>}
            <span className="muted" style={{ fontSize: 13 }}><FormattedMessage id="search.savedOn" values={{ date: <FormattedDate value={it.createdAt} year="numeric" month="short" day="numeric" /> }} /></span>
          </div>
          <h1 style={{ marginTop: 8, overflowWrap: 'anywhere' }}>{it.title}</h1>
          {it.summaryShort && <p className="muted" style={{ margin: '8px 0 0', maxWidth: '70ch' }}>{it.summaryShort}</p>}
          <div className="tabs" role="tablist" style={{ marginTop: 18 }}>
            <button role="tab" aria-selected={tab === 'orig'} disabled={!canPreview} onClick={() => setTab('orig')}><FormattedMessage id="item.tab.orig" /></button>
            <button role="tab" aria-selected={tab === 'text'} onClick={() => setTab('text')}><FormattedMessage id="item.tab.text" /></button>
          </div>
          <div className="preview" role="tabpanel">
            {tab === 'orig' && canPreview ? <Original item={it} url={fileUrl} page={page} /> : <Body chunks={data.data?.chunks ?? []} focus={focus} words={words} />}
          </div>
        </div>
        <aside className="side">
          <div className="box">
            <h3><FormattedMessage id="item.ai" /></h3>
            {it.summaryLong && <p style={{ margin: '0 0 10px', fontSize: 14 }}>{it.summaryLong}</p>}
            {!!it.tags.length && <div className="tags" style={{ marginBottom: 10 }}>{it.tags.map((t) => <span key={t} className="chip">{t}</span>)}</div>}
            <dl className="meta-list">
              {it.docType && <><dt><FormattedMessage id="item.docType" /></dt><dd>{it.docType}</dd></>}
              {it.docDate && <><dt><FormattedMessage id="item.docDate" /></dt><dd>{it.docDate}</dd></>}
              <dt><FormattedMessage id="item.file" /></dt><dd style={{ overflowWrap: 'anywhere' }}>{it.fileName}</dd>
            </dl>
            <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
              {it.hasFile && <a className="btn" href={api.shares.fileUrl(token, it.id, true)} download={it.fileName}><FormattedMessage id="item.download" /></a>}
              {it.sourceUrl && <a className="btn ghost" href={it.sourceUrl} target="_blank" rel="noopener noreferrer"><FormattedMessage id="item.openSource" /></a>}
            </div>
          </div>
        </aside>
      </div>
      <Comments source={{ key: ['share', token, 'item', it.id, 'comments'], askName: !me.data, list: () => api.shares.comments(token, it.id), add: (b) => api.shares.addComment(token, it.id, b) }} />
    </>
  );
}

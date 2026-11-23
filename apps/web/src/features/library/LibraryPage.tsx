import type React from 'react';
import { ShareButton } from '../share/ShareModal';
import { InboxLink } from '../inbox/InboxPage';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage, useIntl } from 'react-intl';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { CategoryNodeDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { Thumb } from '../ingest/ItemRow';
import { Modal } from '../../ui/Modal';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';

/** 라이브러리 (FR-17·33): 카테고리 트리(모바일은 가로 칩)·카드 격자·끝없이 이어 보기 */
export function LibraryPage() {
  const { api } = useContainer();
  const intl = useIntl();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const cat = params.get('category') ?? '';
  const tree = useQuery({ queryKey: ['categories', 'tree'], queryFn: () => api.categoryTree() });
  const list = useInfiniteQuery({
    queryKey: ['items', 'library', cat],
    queryFn: ({ pageParam }) => api.library({ category: cat || undefined, cursor: pageParam, limit: 40 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const more = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = more.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => { if (es[0]?.isIntersecting && list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage(); }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [list]);
  const choose = (id: string) => setParams(id ? { category: id } : {});
  const flat: CategoryNodeDto[] = (tree.data?.tree ?? []).flatMap((n) => [n, ...n.children]);
  const selected = flat.find((c) => c.id === cat);
  const [manage, setManage] = useState(false);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  // 고르기 (FR-22 다시 분류): 카드를 눌러 고르고 아래 막대에서 처리
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const qc = useQueryClient();
  const toast = useToast();
  const errText = useErrorText();
  const togglePick = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else if (n.size < 100) n.add(id); return n; });
  const stopPicking = () => { setPicking(false); setPicked(new Set()); };
  const reclassify = useMutation({
    mutationFn: () => api.reclassify([...picked]),
    onSuccess: (r) => {
      toast(intl.formatMessage({ id: r.skipped ? 'lib.reclassify.doneSkipped' : 'lib.reclassify.done' }, { n: r.queued, skipped: r.skipped }));
      stopPicking();
      void qc.invalidateQueries({ queryKey: ['items'] });
    },
    onError: (e) => toast(errText(e)),
  });
  useEffect(() => { setPicked(new Set()); }, [cat]);

  const btn = (id: string, label: React.ReactNode, n: number, color?: string, sub = false) => (
    <button key={id || 'all'} aria-pressed={cat === id} onClick={() => choose(id)} className={sub ? 'sub' : undefined}>
      {color && <span className="dot" style={{ background: color }} />}<span className="nm">{label}</span><span className="n">{n}</span>
    </button>
  );

  return (
    <div className="page">
      <div className="lib-head">
        <h1><FormattedMessage id="nav.library" /></h1>
        <div className="row">
          <button className="btn" aria-pressed={picking} onClick={() => (picking ? stopPicking() : setPicking(true))}><FormattedMessage id={picking ? 'lib.pick.stop' : 'lib.pick'} /></button>
          {selected && <ShareButton scope="category" targetId={selected.id} label={selected.name} />}
          {selected && <button className="btn" onClick={() => setManage(true)}><FormattedMessage id="lib.manage" /></button>}
          <InboxLink />
          <Link className="btn ghost" to="/trash"><FormattedMessage id="trash.title" /></Link>
        </div>
      </div>
      <p className="muted" style={{ margin: '-6px 0 0' }}><FormattedMessage id="lib.lead" /></p>
      <div className="lib">
        <nav className="tree" aria-label={intl.formatMessage({ id: 'edit.f.category' })}>
          {btn('', intl.formatMessage({ id: 'lib.all' }), tree.data?.all ?? 0)}
          {tree.data?.tree.map((n) => (
            <div key={n.id}>
              {btn(n.id, n.name, n.total, n.color)}
              {n.children.map((c) => btn(c.id, c.name, c.total, c.color, true))}
            </div>
          ))}
          {!!tree.data?.uncategorized && btn('none', intl.formatMessage({ id: 'edit.uncategorized' }), tree.data.uncategorized)}
        </nav>
        <div>
          <div className="grid" aria-busy={list.isFetching}>
            {items.map((it) => (
              picking ? (
                <label key={it.id} className={`card pick${picked.has(it.id) ? ' on' : ''}`} data-busy={it.status !== 'ready' ? '1' : undefined}>
                  <input type="checkbox" className="pick-box" checked={picked.has(it.id)} onChange={() => togglePick(it.id)} aria-label={it.title} />
                  <Thumb kind={it.kind} name={it.fileName} />
                  <div className="body">
                    <h3>{it.title}</h3>
                    <p>{intl.formatMessage({ id: `kind.${it.kind}` })}</p>
                  </div>
                </label>
              ) :
              <article key={it.id} className="card" tabIndex={0} onClick={() => nav(`/items/${it.id}`)} onKeyDown={(e) => { if (e.key === 'Enter') nav(`/items/${it.id}`); }} data-busy={it.status !== 'ready' ? '1' : undefined}>
                <Thumb kind={it.kind} name={it.fileName} />
                <div className="body">
                  <h3>{it.title}</h3>
                  <p>{it.status !== 'ready' ? intl.formatMessage({ id: `ingest.status.${it.status}` }) : <>{intl.formatMessage({ id: `kind.${it.kind}` })} · <FormattedDate value={it.createdAt} month="short" day="numeric" /></>}</p>
                </div>
              </article>
            ))}
          </div>
          {!list.isPending && !items.length && <div className="empty"><FormattedMessage id="lib.empty" /></div>}
          <div ref={more} style={{ height: 1 }} />
          {list.hasNextPage && (
            <button className="btn" style={{ margin: '14px auto 0', display: 'flex' }} disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              <FormattedMessage id={list.isFetchingNextPage ? 'common.loading' : 'lib.more'} />
            </button>
          )}
        </div>
      </div>
      {picking && (
        <div className="pick-bar" role="toolbar" aria-label={intl.formatMessage({ id: 'lib.pick.bar' })}>
          <span role="status"><FormattedMessage id="lib.pick.count" values={{ n: picked.size }} /></span>
          <button className="btn ghost" onClick={() => setPicked(new Set(items.slice(0, 100).map((i) => i.id)))}><FormattedMessage id="lib.pick.all" /></button>
          <button className="btn primary" disabled={!picked.size || reclassify.isPending} onClick={() => reclassify.mutate()}><FormattedMessage id="lib.reclassify" values={{ n: picked.size }} /></button>
          <button className="btn ghost" onClick={stopPicking}><FormattedMessage id="common.cancel" /></button>
        </div>
      )}
      {selected && <ManageCategory open={manage} onClose={() => setManage(false)} cat={selected} all={flat} onMerged={() => choose('')} />}
    </div>
  );
}

function ManageCategory({ open, onClose, cat, all, onMerged }: { open: boolean; onClose: () => void; cat: CategoryNodeDto; all: CategoryNodeDto[]; onMerged: () => void }) {
  const { api } = useContainer();
  const qc = useQueryClient();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const [name, setName] = useState(cat.name);
  const [into, setInto] = useState('');
  useEffect(() => { setName(cat.name); setInto(''); }, [cat]);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['categories'] }); void qc.invalidateQueries({ queryKey: ['items'] }); };
  const rename = useMutation({ mutationFn: () => api.renameCategory(cat.id, name), onSuccess: () => { refresh(); toast(intl.formatMessage({ id: 'edit.saved' })); onClose(); }, onError: (e) => toast(errText(e)) });
  const merge = useMutation({ mutationFn: () => api.mergeCategory(cat.id, into), onSuccess: (r) => { refresh(); toast(intl.formatMessage({ id: 'lib.merged' }, { n: r.moved })); onClose(); onMerged(); }, onError: (e) => toast(errText(e)) });
  return (
    <Modal open={open} title={intl.formatMessage({ id: 'lib.manage.title' }, { name: cat.name })} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); rename.mutate(); }}>
        <div className="field"><label htmlFor="catName"><FormattedMessage id="lib.rename" /></label><input id="catName" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} required /></div>
        <button className="btn primary" disabled={!name.trim() || name === cat.name}><FormattedMessage id="lib.rename.do" /></button>
      </form>
      <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '16px 0' }} />
      <form onSubmit={(e) => { e.preventDefault(); if (into) merge.mutate(); }}>
        <div className="field">
          <label htmlFor="catInto"><FormattedMessage id="lib.merge" /></label>
          <select id="catInto" value={into} onChange={(e) => setInto(e.target.value)}>
            <option value="">—</option>
            {all.filter((c) => c.id !== cat.id && !cat.children.some((k) => k.id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <p className="ai-note"><FormattedMessage id="lib.merge.note" /></p>
        <button className="btn" disabled={!into}><FormattedMessage id="lib.merge.do" /></button>
      </form>
    </Modal>
  );
}

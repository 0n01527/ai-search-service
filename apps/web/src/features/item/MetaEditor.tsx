import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { useNavigate } from 'react-router';
import type { ItemDto } from '@dmi/api-contract';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';

const NEW = '__new__';

/** 제목·카테고리·태그·메모 고치기 (FR-21). 원본 파일은 바뀌지 않는다 */
export function MetaEditor({ item }: { item: ItemDto }) {
  const { api } = useContainer();
  const qc = useQueryClient();
  const intl = useIntl();
  const toast = useToast();
  const errText = useErrorText();
  const nav = useNavigate();
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api.categories(), staleTime: 60_000 });
  const [title, setTitle] = useState(item.title);
  const [cat, setCat] = useState<string>(item.categoryId ?? '');
  const [newCat, setNewCat] = useState('');
  const [tags, setTags] = useState(item.tags);
  const [tag, setTag] = useState('');
  const [memo, setMemo] = useState(item.memo);
  useEffect(() => { setTitle(item.title); setCat(item.categoryId ?? ''); setTags(item.tags); setMemo(item.memo); }, [item]);
  const t = (id: string) => intl.formatMessage({ id });
  const dirty = title !== item.title || cat !== (item.categoryId ?? '') || tags.join('\u0000') !== item.tags.join('\u0000') || memo !== item.memo || (cat === NEW && !!newCat.trim());

  const save = useMutation({
    mutationFn: () => api.items.update(item.id, {
      ...(title !== item.title ? { title } : {}),
      ...(cat === NEW ? { newCategory: newCat } : cat !== (item.categoryId ?? '') ? { categoryId: cat || null } : {}),
      ...(tags.join('\u0000') !== item.tags.join('\u0000') ? { tags } : {}),
      ...(memo !== item.memo ? { memo } : {}),
    }),
    onSuccess: (it) => {
      qc.setQueryData(['item', item.id], it);
      void qc.invalidateQueries({ queryKey: ['categories'] });
      void qc.invalidateQueries({ queryKey: ['items'] });
      setNewCat('');
      toast(t('edit.saved'), 'done');
    },
    onError: (e) => toast(errText(e), 'error'),
  });
  const trash = useMutation({
    mutationFn: () => api.items.trash(item.id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['items'] }); toast(t('edit.trashed')); nav('/', { replace: true }); },
    onError: (e) => toast(errText(e), 'error'),
  });
  const addTag = () => {
    const v = tag.replace(/^#/u, '').trim();
    if (v && !tags.includes(v)) setTags([...tags, v].slice(0, 12));
    setTag('');
  };

  return (
    <form className="box" onSubmit={(e) => { e.preventDefault(); if (dirty) save.mutate(); }}>
      <h3><FormattedMessage id="edit.title" /></h3>
      <div className="field"><label htmlFor="fTitle"><FormattedMessage id="edit.f.title" /></label><input id="fTitle" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required /></div>
      <div className="field">
        <label htmlFor="fCat"><FormattedMessage id="edit.f.category" /></label>
        <select id="fCat" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value=""><FormattedMessage id="edit.uncategorized" /></option>
          {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.parentId ? `${cats.data.find((p) => p.id === c.parentId)?.name ?? ''} / ${c.name}` : c.name}</option>)}
          <option value={NEW}>{t('edit.newCategory')}</option>
        </select>
        {cat === NEW && <input aria-label={t('edit.newCategory')} placeholder={t('edit.newCategory.ph')} value={newCat} onChange={(e) => setNewCat(e.target.value)} maxLength={61} style={{ marginTop: 6 }} />}
      </div>
      <div className="field">
        <span className="label-like"><FormattedMessage id="edit.f.tags" /></span>
        <div className="tags">
          {tags.map((x) => (
            <span key={x} className="chip">#{x} <button type="button" className="chip-x" aria-label={intl.formatMessage({ id: 'edit.removeTag' }, { tag: x })} onClick={() => setTags(tags.filter((y) => y !== x))}>×</button></span>
          ))}
        </div>
        <div className="row" style={{ marginTop: 6 }}>
          <input aria-label={t('edit.addTag')} placeholder={t('edit.addTag')} value={tag} onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} style={{ flex: 1, minWidth: 0 }} maxLength={30} />
          <button type="button" className="btn" onClick={addTag}><FormattedMessage id="edit.add" /></button>
        </div>
      </div>
      <div className="field"><label htmlFor="fMemo"><FormattedMessage id="edit.f.memo" /></label><textarea id="fMemo" value={memo} onChange={(e) => setMemo(e.target.value)} rows={3} maxLength={5000} /></div>
      <p className="ai-note"><FormattedMessage id="edit.note" /></p>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn primary" disabled={!dirty || save.isPending}><FormattedMessage id="common.save" /></button>
        <button type="button" className="btn ghost danger" style={{ marginLeft: 'auto' }} onClick={() => trash.mutate()}><FormattedMessage id="edit.toTrash" /></button>
      </div>
    </form>
  );
}

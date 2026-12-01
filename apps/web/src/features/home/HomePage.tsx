import { useEffect, useRef, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { IconSearch } from '../../ui/icons';
import { useContainer } from '../../providers';
import { useIngest, useTasks } from '../ingest/IngestProvider';
import { ItemRow, TaskRow, WaitingRow } from '../ingest/ItemRow';
import { Modal } from '../../ui/Modal';
import { PasteModal } from '../ingest/PasteModal';
import { CareerStrip } from '../career/CareerStrip';
import { Mascot } from '../../ui/Mascot';

/** 완료 표정을 보여 주는 시간 */
export const DONE_HOLD_MS = 3500;

const EXAMPLES = ['home.example.1', 'home.example.2', 'home.example.3', 'home.example.4'];

/** 홈: 큰 검색창, 드롭 카드, 예시 검색어, 처리 중·최근 항목, 통계 (FR-01·05) */
export function HomePage() {
  const intl = useIntl();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { api } = useContainer();
  const q = useIngest();
  const tasks = useTasks();
  const fileRef = useRef<HTMLInputElement>(null);
  const [paste, setPaste] = useState(false);
  const recent = useQuery({ queryKey: ['items', 'recent'], queryFn: () => api.items.list({ limit: 8 }) });
  const usage = useQuery({ queryKey: ['usage'], queryFn: () => api.usage(), staleTime: 30_000 });
  const waiting = tasks.filter((t) => t.stage === 'waiting').length;
  const [sheet, setSheet] = useState(false);
  const camRef = useRef<HTMLInputElement>(null);
  const busy = tasks.some((t) => t.stage !== 'done' && t.stage !== 'error' && t.stage !== 'awaiting');
  // 도큐리 표정: 올리는 중 > 실패가 있음 > 다 끝남 > 평소
  const allDone = !busy && tasks.length > 0 && tasks.every((t) => t.stage === 'done');
  // "다 정리했어요!"는 끝난 순간 잠깐만 (계속 떠 있으면 어색하다). 몇 초 뒤 평소 표정으로 돌아간다
  const doneKey = allDone ? tasks.map((t) => t.key).join(',') : '';
  const [quietKey, setQuietKey] = useState('');
  useEffect(() => {
    if (!doneKey) return;
    const t = setTimeout(() => setQuietKey(doneKey), DONE_HOLD_MS);
    return () => clearTimeout(t);
  }, [doneKey]);
  const mood = busy ? 'upload' : tasks.some((t) => t.stage === 'error') ? 'error' : allDone && quietKey !== doneKey ? 'done' : 'idle';

  // 처리 중이면 최근 목록도 조금씩 새로 고친다
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void recent.refetch(), 5000);
    return () => clearInterval(t);
  }, [busy, recent]);

  // 모바일 하단 탭의 "추가"(?add=1)
  useEffect(() => {
    if (params.get('add')) { setSheet(true); setParams({}, { replace: true }); }
  }, [params, setParams]);

  const search = (text: string) => { const t = text.trim(); if (t) nav(`/search?q=${encodeURIComponent(t)}`); };
  const shown = new Set(tasks.map((t) => t.itemId).filter(Boolean));
  const items = (recent.data?.items ?? []).filter((i) => !shown.has(i.id));

  return (
    <div className="page">
      <div className="home-top home-hero">
        <div>
          <h1><span className="hl"><FormattedMessage id="home.title" /></span></h1>
          <p><FormattedMessage id="home.lead" /></p>
          <span className="hand-note" aria-hidden="true"><FormattedMessage id="home.note" /></span>
        </div>
        <div className="drop home-drop taped tape-sky">
          <Mascot mood={mood} size={76} say={intl.formatMessage({ id: `dokuri.say.${mood}` })} live />
          <b><FormattedMessage id="home.drop.title" /></b>
          <span style={{ fontSize: 13 }}><FormattedMessage id="home.drop.kinds" /></span>
          <div className="row">
            <button className="btn" onClick={() => fileRef.current?.click()}><FormattedMessage id="home.drop.pick" /></button>
            <button className="btn" onClick={() => setPaste(true)}><FormattedMessage id="home.drop.paste" /></button>
          </div>
          {/* 넣은 자료가 있으면 드롭 카드 안에서 바로 보이게: 이름 + 상태 + 보기 */}
          {tasks.length > 0 && (
            <div className="drop-added" role="status">
              <b><FormattedMessage id="home.drop.added" values={{ n: tasks.length }} /></b>
              <ul>
                {tasks.slice(0, 3).map((t) => (
                  <li key={t.key} data-stage={t.stage}>
                    <span className="drop-added-mark" aria-hidden="true">{t.stage === 'done' ? '✓' : t.stage === 'error' ? '!' : '…'}</span>
                    <span className="drop-added-name" title={t.name}>{t.name}</span>
                    {t.stage === 'done' && t.itemId
                      ? <a href={`/items/${t.itemId}`} onClick={(e) => { e.preventDefault(); nav(`/items/${t.itemId}`); }}><FormattedMessage id="home.drop.open" /></a>
                      : <span className="muted"><FormattedMessage id={t.stage === 'error' ? 'home.drop.failed' : 'home.drop.working'} /></span>}
                  </li>
                ))}
              </ul>
              {tasks.length > 3 && <span className="muted"><FormattedMessage id="home.drop.more" values={{ n: tasks.length - 3 }} /></span>}
            </div>
          )}
          <input ref={fileRef} type="file" multiple hidden data-testid="file-input" onChange={(e) => { q.add(Array.from(e.target.files ?? []).map((file) => ({ type: 'file' as const, file }))); e.target.value = ''; }} />
        </div>
      </div>
      <CareerStrip />

      <div className="section-h"><h2><FormattedMessage id="home.findTitle" /></h2></div>
      <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); search(new FormData(e.currentTarget).get('q') as string); }}>
        <IconSearch />
        <label className="sr" htmlFor="q"><FormattedMessage id="home.placeholder" /></label>
        <input id="q" name="q" placeholder={intl.formatMessage({ id: 'home.placeholder' })} autoComplete="off" enterKeyHint="search" />
        <button className="btn primary go"><FormattedMessage id="home.go" /></button>
      </form>
      <div className="examples">
        {EXAMPLES.map((id) => <button key={id} type="button" onClick={() => search(intl.formatMessage({ id }))}><FormattedMessage id={id} /></button>)}
      </div>


      {/* 휴대폰은 드롭 카드가 숨으니, 올리는 중·완료·오류일 때만 도큐리 한 줄 */}
      {mood !== 'idle' && <div className="dk-status"><Mascot mood={mood} size={56} say={intl.formatMessage({ id: `dokuri.say.${mood}` })} /></div>}
      <div className="section-h"><h2><FormattedMessage id="home.recent" /></h2><a href="/library" onClick={(e) => { e.preventDefault(); nav('/library'); }}><FormattedMessage id="home.seeAll" /></a></div>
      <div className="list" aria-live="polite">
        {tasks.filter((t) => t.stage !== 'waiting').map((t) => <TaskRow key={t.key} task={t} onDismiss={() => q.dismiss(t.key)} />)}
        {waiting > 0 && <WaitingRow count={waiting} />}
        {items.map((i) => <ItemRow key={i.id} item={i} onOpen={() => nav(`/items/${i.id}`)} />)}
        {!tasks.length && !items.length && !recent.isPending && <div className="empty"><Mascot mood="idle" size={84} /><FormattedMessage id="home.empty" /></div>}
      </div>

      <div className="section-h"><h2><FormattedMessage id="home.stats" /></h2></div>
      <div className="stats">
        <div className="stat"><b>{usage.isPending && recent.isPending ? '…' : <FormattedMessage id="home.stat.count" values={{ n: usage.data?.items ?? recent.data?.items.length ?? 0, more: '' }} />}</b><span><FormattedMessage id="home.stat.countLabel" /></span></div>
        <div className="stat"><b><FormattedMessage id="home.stat.zeroTimes" /></b><span><FormattedMessage id="home.stat.searchAi" /></span></div>
        <div className="stat"><b><FormattedMessage id="home.stat.won" values={{ n: usage.data?.extraCostKrw ?? 0 }} /></b><span><FormattedMessage id="home.stat.cost" /></span></div>
      </div>
      <PasteModal open={paste} onClose={() => setPaste(false)} />
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { q.add(Array.from(e.target.files ?? []).map((file) => ({ type: 'file' as const, file }))); e.target.value = ''; }} />
      <Modal open={sheet} title={intl.formatMessage({ id: 'nav.add' })} onClose={() => setSheet(false)}>
        <div className="add-sheet">
          <button className="btn" onClick={() => { setSheet(false); fileRef.current?.click(); }}><FormattedMessage id="home.drop.pick" /></button>
          <button className="btn" onClick={() => { setSheet(false); camRef.current?.click(); }}><FormattedMessage id="home.drop.camera" /></button>
          <button className="btn" onClick={() => { setSheet(false); setPaste(true); }}><FormattedMessage id="home.drop.paste" /></button>
        </div>
      </Modal>
    </div>
  );
}

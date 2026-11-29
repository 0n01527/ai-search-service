import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useIntl } from 'react-intl';
import { useContainer } from '../../providers';
import { useToast } from '../../ui/Toast';
import { IngestQueue, sourcesFromDataTransfer } from './queue';
import type { Source } from './queue';
import { isUrl } from './kinds';

const Ctx = createContext<IngestQueue | null>(null);
export function useIngest() {
  const q = useContext(Ctx);
  if (!q) throw new Error('IngestProvider 없음');
  return q;
}
export function useTasks() {
  const q = useIngest();
  return useSyncExternalStore(q.subscribe, q.snapshot, q.snapshot);
}

/** 화면 어디든 끌어다 놓기·붙여넣기를 받아 대기열에 넣는다 */
export function IngestProvider({ children }: { children: ReactNode }) {
  const { api, extractors, ocr } = useContainer();
  const qc = useQueryClient();
  const toast = useToast();
  const intl = useIntl();
  const queue = useMemo(() => new IngestQueue(api, extractors, () => { void qc.invalidateQueries({ queryKey: ['items'] }); void qc.invalidateQueries({ queryKey: ['career'] }); }, ocr ?? null), [api, extractors, qc, ocr]);
  const [over, setOver] = useState(false);

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).some((t) => t === 'Files' || t === 'text/uri-list' || t === 'text/plain');
    const add = (s: Source[]) => {
      if (!s.length) return;
      const r = queue.add(s);
      if (r.rejected) toast(intl.formatMessage({ id: 'ingest.queueFull' }, { max: 50, rejected: r.rejected }));
    };
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; setOver(true); };
    const overFn = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) setOver(false); };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      add(sourcesFromDataTransfer(e.dataTransfer));
    };
    const paste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input,textarea,[contenteditable="true"]'))) return;
      const cd = e.clipboardData;
      if (!cd) return;
      const files = Array.from(cd.files);
      if (files.length) { e.preventDefault(); add(files.map((file) => ({ type: 'file', file: file.name ? file : new File([file], `clipboard-${Date.now()}.png`, { type: file.type }) }))); return; }
      const text = cd.getData('text/plain');
      if (text.trim()) { e.preventDefault(); add([isUrl(text) ? { type: 'url', url: text.trim() } : { type: 'text', text }]); }
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', overFn);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    document.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', overFn);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      document.removeEventListener('paste', paste);
    };
  }, [queue, toast, intl]);

  return (
    <Ctx.Provider value={queue}>
      {children}
      <div className={`overlay${over ? ' on' : ''}`} aria-hidden={!over}>
        <div>
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#D9F45A" strokeWidth="1.8" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 17v1.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V17" /></svg>
          <b>{intl.formatMessage({ id: 'ingest.overlay.title' })}</b>
          <span>{intl.formatMessage({ id: 'ingest.overlay.body' })}</span>
        </div>
      </div>
    </Ctx.Provider>
  );
}

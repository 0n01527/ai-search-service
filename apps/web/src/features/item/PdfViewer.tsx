import { useEffect, useRef, useState } from 'react';
import { FormattedMessage } from 'react-intl';

type PdfDoc = { numPages: number; getPage(n: number): Promise<PdfPage>; destroy(): Promise<void> };
type PdfPage = { getViewport(o: { scale: number }): { width: number; height: number }; render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown; canvas: HTMLCanvasElement }): { promise: Promise<void> } };

/**
 * PDF 원본 보기: 브라우저 내장 뷰어는 모바일·일부 브라우저에서 iframe으로 안 보이거나 쪽 이동이 안 돼
 * pdf.js로 쪽마다 캔버스에 그린다. 화면 가까이 온 쪽만 그리고, 근거 쪽으로 바로 이동해 테두리로 표시한다.
 */
export function PdfViewer({ url, page, title }: { url: string; page?: number; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [sizes, setSizes] = useState<{ w: number; h: number }[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let loaded: PdfDoc | null = null;
    (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default as string;
      pdfjs.GlobalWorkerOptions.workerSrc = worker;
      const d = (await pdfjs.getDocument({ url, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/' }).promise) as unknown as PdfDoc;
      loaded = d;
      const n = Math.min(d.numPages, 300);
      const ss: { w: number; h: number }[] = [];
      for (let i = 1; i <= n; i++) { const v = (await d.getPage(i)).getViewport({ scale: 1 }); ss.push({ w: v.width, h: v.height }); }
      if (alive) { setDoc(d); setSizes(ss); }
    })().catch(() => alive && setFailed(true));
    return () => { alive = false; void loaded?.destroy(); };
  }, [url]);

  // 근거 쪽으로 이동
  useEffect(() => {
    if (!doc || !page) return;
    // 바깥 창은 두고 뷰어 안에서만 스크롤한다
    const el = box.current?.querySelector<HTMLElement>(`[data-page="${page}"]`);
    if (el && box.current) box.current.scrollTop = el.offsetTop - box.current.offsetTop - 12;
  }, [doc, page]);

  // 화면 가까이 온 쪽만 그린다
  useEffect(() => {
    if (!doc || !box.current || typeof IntersectionObserver === 'undefined') return;
    const done = new Set<number>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLCanvasElement;
        const n = Number(el.dataset.page);
        if (done.has(n)) continue;
        done.add(n);
        void doc.getPage(n).catch(() => null).then((p) => {
          if (!p) return;
          const cssW = el.clientWidth || 600;
          const base = p.getViewport({ scale: 1 });
          const vp = p.getViewport({ scale: (cssW / base.width) * Math.min(window.devicePixelRatio || 1, 2) });
          el.width = Math.ceil(vp.width);
          el.height = Math.ceil(vp.height);
          const ctx = el.getContext('2d');
          if (ctx) p.render({ canvasContext: ctx, viewport: vp, canvas: el }).promise.catch(() => {});
        });
      }
    }, { root: box.current, rootMargin: '600px 0px' });
    box.current.querySelectorAll('canvas').forEach((c) => io.observe(c));
    return () => io.disconnect();
  }, [doc, sizes]);

  if (failed) return <p className="muted"><FormattedMessage id="item.pdfFailed" /> <a href={url} target="_blank" rel="noreferrer"><FormattedMessage id="item.openNewTab" /></a></p>;
  if (!doc) return <p className="muted"><FormattedMessage id="common.loading" /></p>;
  return (
    <div className="pdf-viewer" ref={box} aria-label={title}>
      {sizes.map((s, i) => (
        <canvas key={i} data-page={i + 1} className={page === i + 1 ? 'pdf-page on' : 'pdf-page'} style={{ aspectRatio: `${s.w} / ${s.h}` }} aria-label={`p.${i + 1}`} role="img" />
      ))}
    </div>
  );
}

/// <reference lib="webworker" />
/** 추출은 Web Worker에서: 큰 PDF를 읽어도 화면이 멈추지 않는다 (P12) */
import { ExtractorRegistry, csvExtractor, emlExtractor, docxExtractor, hwpExtractor, pdfExtractor, pptxExtractor, textExtractor, xlsxExtractor } from '@dmi/extractors';
import type { HwpLib, PdfLib } from '@dmi/extractors';

const origin = self.location.origin;
const registry = new ExtractorRegistry([
  csvExtractor,
  emlExtractor,
  textExtractor,
  docxExtractor,
  pptxExtractor,
  xlsxExtractor,
  // 한글 문서 라이브러리(약 730KB)는 HWP를 처음 넣을 때만 받는다
  hwpExtractor(async () => (await import('@ssabrojs/hwpxjs')) as unknown as HwpLib),
  pdfExtractor(async () => {
    // pdf.js 작업 스레드 코드를 이 Worker 안에서 바로 돌린다 (중첩 Worker 없이)
    await import('pdfjs-dist/build/pdf.worker.min.mjs');
    return (await import('pdfjs-dist')) as unknown as PdfLib;
  }, {
    cMapUrl: `${origin}/pdfjs/cmaps/`,
    standardFontDataUrl: `${origin}/pdfjs/standard_fonts/`,
    // Worker 안에서는 OffscreenCanvas로 그린다
    render: async (draw, w, h) => {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      await draw(ctx, canvas);
      return canvas.convertToBlob({ type: 'image/png' });
    },
  }),
]);

self.onmessage = async (e: MessageEvent<{ id: number; data: ArrayBuffer; name: string; mime: string }>) => {
  const { id, data, name, mime } = e.data;
  const result = await registry.extract(new Uint8Array(data), name, mime);
  (self as unknown as Worker).postMessage({ id, result });
};

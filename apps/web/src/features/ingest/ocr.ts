import { tesseractOcr } from '@dmi/extractors';
import type { Ocr, TesseractLike } from '@dmi/extractors';

/**
 * 브라우저 OCR: tesseract.js(자체 Web Worker) + 한국어·영어 LSTM 데이터.
 * 코드·언어 데이터는 우리 정적 파일(/ocr/)에서 받고, 언어 데이터는 처음 한 번만 받아 IndexedDB에 둔다.
 */
export function browserOcr(): Ocr {
  return tesseractOcr(async (langs) => {
    const { createWorker, OEM } = await import('tesseract.js');
    const base = `${location.origin}/ocr`;
    return (await createWorker(langs, OEM.LSTM_ONLY, {
      workerPath: `${base}/worker.min.js`,
      corePath: `${base}/core`,
      langPath: `${base}/lang`,
      gzip: true,
      workerBlobURL: false,
    })) as unknown as TesseractLike;
  });
}

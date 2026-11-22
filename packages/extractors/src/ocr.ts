/** OCR 포트 구현 (tesseract.js, 한국어+영어). 실행은 tesseract.js가 만드는 Web Worker 안에서 */
export interface TesseractLike {
  recognize(image: unknown): Promise<{ data: { text: string; confidence: number } }>;
  terminate(): Promise<unknown>;
}
export type CreateTesseract = (langs: string[]) => Promise<TesseractLike>;

export interface Ocr {
  recognize(image: unknown): Promise<{ text: string; confidence: number }>;
  close(): Promise<void>;
}

/** 한국어 OCR이 글자 사이에 넣는 공백을 줄인다: "기 말 고 사" → "기말고사" (한 글자씩 3개 이상 띄운 구간만) */
export function tidyOcrText(s: string): string {
  return s
    .replace(/(?<![\uAC00-\uD7A3])(?:[\uAC00-\uD7A3] ){2,}[\uAC00-\uD7A3](?![\uAC00-\uD7A3])/gu, (m) => m.replace(/ /gu, ''))
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

/** 워커 하나를 만들어 다시 쓴다 (언어 데이터는 처음 한 번만 받아 IndexedDB에 캐시) */
export function tesseractOcr(create: CreateTesseract, langs = ['kor', 'eng']): Ocr {
  let worker: Promise<TesseractLike> | null = null;
  return {
    async recognize(image) {
      worker ??= create(langs);
      const w = await worker;
      const r = await w.recognize(image);
      return { text: tidyOcrText(r.data.text), confidence: r.data.confidence };
    },
    async close() {
      if (worker) await (await worker).terminate();
      worker = null;
    },
  };
}

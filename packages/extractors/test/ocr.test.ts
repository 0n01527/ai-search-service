import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { tesseractOcr, tidyOcrText } from '@dmi/extractors';
import type { TesseractLike } from '@dmi/extractors';

const req = createRequire(import.meta.url);
const langDir = (l: string) => `${dirname(req.resolve(`@tesseract.js-data/${l}/package.json`))}/4.0.0_best_int`;

describe('OCR (tesseract.js, kor+eng)', () => {
  it('한국어 스크린샷의 핵심 단어를 읽는다', async () => {
    const { createWorker, OEM } = await import('tesseract.js');
    // 노드에서는 언어마다 폴더가 달라 kor·eng를 따로 만든 뒤 kor로 읽는다
    const ocr = tesseractOcr(async () => (await createWorker(['kor'], OEM.LSTM_ONLY, { langPath: langDir('kor'), cacheMethod: 'none', gzip: true })) as unknown as TesseractLike);
    const png = readFileSync(fileURLToPath(new URL('./fixtures/notice-screenshot.png', import.meta.url)));
    const r = await ocr.recognize(png);
    await ocr.close();
    for (const w of ['기말고사', '12월', '소켓', '본관']) expect(r.text.replace(/\s/gu, '')).toContain(w);
    expect(r.confidence).toBeGreaterThan(60);
  }, 120_000);
});

describe('OCR 글 다듬기', () => {
  it('한 글자씩 띄운 구간만 붙이고 정상 띄어쓰기는 둔다', () => {
    expect(tidyOcrText('기 말 고 사 는 오후 2시')).toBe('기말고사는 오후 2시');
    expect(tidyOcrText('소켓 프로그래밍 과제')).toBe('소켓 프로그래밍 과제');
    expect(tidyOcrText('a  \n\n\n\nb')).toBe('a\n\nb');
  });
});

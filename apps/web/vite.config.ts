import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/** pdf.js의 CMap·표준 글꼴을 /pdfjs/ 아래에 둔다: 한국어 PDF(CID 글꼴)의 글자를 뽑는 데 필요 */
function pdfjsAssets(): Plugin {
  const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  const dirs = { cmaps: join(root, 'cmaps'), standard_fonts: join(root, 'standard_fonts') };
  return {
    name: 'dmi-pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const [, dir, file] = (req.url ?? '').split('/');
        const base = dirs[dir as keyof typeof dirs];
        if (!base || !file || file.includes('..')) return next();
        try {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.end(readFileSync(join(base, decodeURIComponent(file))));
        } catch { next(); }
      });
    },
    generateBundle() {
      for (const [name, dir] of Object.entries(dirs)) {
        for (const f of readdirSync(dir)) {
          if (statSync(join(dir, f)).isFile()) this.emitFile({ type: 'asset', fileName: `pdfjs/${name}/${f}`, source: readFileSync(join(dir, f)) });
        }
      }
    },
  };
}

/** tesseract.js 작업 코드·LSTM 코어·한국어·영어 데이터를 /ocr/ 아래에 (외부 CDN 없이) */
function ocrAssets(): Plugin {
  const req = createRequire(import.meta.url);
  const pkg = (n: string) => dirname(req.resolve(`${n}/package.json`));
  const files: Record<string, string> = {
    'ocr/worker.min.js': join(pkg('tesseract.js'), 'dist/worker.min.js'),
    'ocr/lang/kor.traineddata.gz': join(pkg('@tesseract.js-data/kor'), '4.0.0_best_int/kor.traineddata.gz'),
    'ocr/lang/eng.traineddata.gz': join(pkg('@tesseract.js-data/eng'), '4.0.0_best_int/eng.traineddata.gz'),
  };
  for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) files[`ocr/core/${f}`] = join(pkg('tesseract.js-core'), f);
  return {
    name: 'dmi-ocr-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const key = (req.url ?? '').replace(/^\//u, '').split('?')[0]!;
        const src = files[key];
        if (!src) return next();
        res.setHeader('Content-Type', key.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        res.end(readFileSync(src));
      });
    },
    generateBundle() {
      for (const [fileName, src] of Object.entries(files)) this.emitFile({ type: 'asset', fileName, source: readFileSync(src) });
    },
  };
}

const demo = process.env.VITE_DEMO === '1';

export default defineConfig({
  // 시연판은 어느 주소 아래에서도 열리게 상대 경로로
  base: demo ? './' : '/',
  plugins: [react(), pdfjsAssets(), ocrAssets()],
  worker: { format: 'es' },
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});

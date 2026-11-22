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

export default defineConfig({
  plugins: [react(), pdfjsAssets()],
  worker: { format: 'es' },
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});

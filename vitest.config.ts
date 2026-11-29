import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export const alias = {
  '@dmi/core/testing': r('./packages/core/src/testing/index.ts'),
  '@dmi/core': r('./packages/core/src/index.ts'),
  '@dmi/contracts': r('./packages/contracts/src/index.ts'),
  '@dmi/adapters-local': r('./packages/adapters-local/src/index.ts'),
  '@dmi/adapters-cloudflare': r('./packages/adapters-cloudflare/src/index.ts'),
  '@dmi/adapters-node': r('./packages/adapters-node/src/index.ts'),
  '@dmi/extractors': r('./packages/extractors/src/index.ts'),
  '@dmi/i18n': r('./packages/i18n/src/index.ts'),
  '@dmi/api-contract': r('./packages/api-contract/src/index.ts'),
};

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      { resolve: { alias }, test: { name: 'unit', globals: true, include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.{ts,tsx}'], exclude: ['**/*.worker.test.ts', '**/node_modules/**'], setupFiles: ['./apps/web/test/setup.ts'], testTimeout: 20000 } },
      './apps/api/vitest.config.ts',
      { resolve: { alias }, test: { name: 'eval', globals: true, include: ['scripts/eval/**/*.eval.ts'] } },
    ],
  },
});

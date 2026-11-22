import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { fileURLToPath } from 'node:url';
import { alias } from '../../vitest.config';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** Workers 런타임(로컬 Miniflare) 안에서 도는 통합 테스트: D1·KV 실제 동작 확인 */
export default defineConfig(async () => {
  const migrations = await readD1Migrations(here('./migrations'));
  return {
    resolve: { alias },
    plugins: [
      cloudflareTest({
        main: here('./src/index.ts'),
        wrangler: { configPath: here('./wrangler.jsonc'), environment: 'local' },
        miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
      }),
    ],
    test: {
      name: 'workers',
      globals: true,
      include: [here('./test/**/*.worker.test.ts'), here('../../packages/adapters-cloudflare/test/**/*.worker.test.ts')],
    },
  };
});

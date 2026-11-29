import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', '**/dist-demo/**', '**/.wrangler/**', 'design/**', 'docs/**', '**/*.cjs'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['scripts/**', '**/*.config.{js,ts}', 'apps/runner/**'], languageOptions: { globals: globals.node } },
  { files: ['apps/web/public/sw.js'], languageOptions: { globals: globals.serviceworker } },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // P1: core는 바깥 세계를 모른다
    files: ['packages/core/src/**'],
    rules: {
      'no-restricted-globals': ['error', 'fetch', 'localStorage', 'document', 'window', 'crypto'],
      'no-restricted-syntax': ['error', { selector: "NewExpression[callee.name='Date']", message: 'Clock 포트를 주입받아 쓴다 (P5)' }, { selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']", message: 'IdGenerator 포트를 주입받아 쓴다 (P5)' }, { selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']", message: 'Clock 포트를 주입받아 쓴다 (P5)' }],
    },
  },
);

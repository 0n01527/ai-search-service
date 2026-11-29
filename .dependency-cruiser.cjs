/** 설계서 4장 '허용되는 import' (P1·P3) */
module.exports = {
  forbidden: [
    { name: 'core-is-pure', comment: 'core는 다른 패키지·외부 라이브러리를 import하지 않는다 (P1)', severity: 'error',
      from: { path: '^packages/core/src/' }, to: { pathNot: '^packages/core/src/' } },
    { name: 'adapters-only-core', comment: '어댑터는 core에만 의존한다', severity: 'error',
      from: { path: '^packages/adapters-[^/]+/src/' }, to: { path: '^(packages/(?!core|adapters-)|apps/)' } },
    { name: 'contracts-only-core', severity: 'error',
      from: { path: '^packages/contracts/' }, to: { path: '^(packages/(?!core|contracts)|apps/)' } },
    { name: 'adapters-only-in-container', comment: '구체 어댑터를 아는 곳은 container.ts와 테스트뿐 (P3)', severity: 'error',
      from: { path: '^apps/', pathNot: '(container\\.ts$|/test/|\\.test\\.ts$)' }, to: { path: '^packages/adapters-' } },
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    exclude: { path: '(node_modules|dist|\\.wrangler)' },
  },
};

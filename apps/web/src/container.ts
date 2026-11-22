/** 화면 쪽 조립 루트 (10장): 여기서만 구체 구현을 고른다 */
import type { ApiClient } from './api/client';
import { httpApiClient } from './api/http';
import { mockApiClient } from './api/mock';
import { ExtractorRegistry } from './features/ingest/extract';
import type { Extractors } from './features/ingest/extract';
import type { Ocr } from '@dmi/extractors';
import { browserOcr } from './features/ingest/ocr';

export interface Container {
  api: ApiClient;
  extractors: Extractors;
  ocr?: Ocr;
}

/** 브라우저에서는 Web Worker, 테스트(jsdom)에서는 같은 스레드 */
export const defaultExtractors = () =>
  new ExtractorRegistry(typeof Worker === 'undefined' ? undefined : () => new Worker(new URL('./features/ingest/extract.worker.ts', import.meta.url), { type: 'module' }));

export function createContainer(): Container {
  const mock = import.meta.env.VITE_API === 'mock' || new URLSearchParams(location.search).has('mock');
  const api = mock ? mockApiClient({ delayMs: 250 }) : httpApiClient();
  if (mock) (window as unknown as { __dmiMock: unknown }).__dmiMock = api;
  return { api, extractors: defaultExtractors(), ocr: browserOcr() };
}

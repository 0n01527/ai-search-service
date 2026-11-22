/** 화면 쪽 조립 루트 (10장): 여기서만 구체 구현을 고른다 */
import type { ApiClient } from './api/client';
import { httpApiClient } from './api/http';
import { mockApiClient } from './api/mock';
import { ExtractorRegistry, plainTextExtractor } from './features/ingest/extract';

export interface Container {
  api: ApiClient;
  extractors: ExtractorRegistry;
}

export const defaultExtractors = () => new ExtractorRegistry([plainTextExtractor]);

export function createContainer(): Container {
  const mock = import.meta.env.VITE_API === 'mock' || new URLSearchParams(location.search).has('mock');
  return { api: mock ? mockApiClient({ delayMs: 250 }) : httpApiClient(), extractors: defaultExtractors() };
}

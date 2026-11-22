/** 화면 쪽 조립 루트 (10장): 여기서만 구체 구현을 고른다 */
import type { ApiClient } from './api/client';
import { httpApiClient } from './api/http';
import { mockApiClient } from './api/mock';

export interface Container {
  api: ApiClient;
}

export function createContainer(): Container {
  const mock = import.meta.env.VITE_API === 'mock' || new URLSearchParams(location.search).has('mock');
  return { api: mock ? mockApiClient({ delayMs: 250 }) : httpApiClient() };
}

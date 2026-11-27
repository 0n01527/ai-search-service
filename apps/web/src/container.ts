/** 화면 쪽 조립 루트 (10장): 여기서만 구체 구현을 고른다 */
import type { ApiClient } from './api/client';
import { httpApiClient } from './api/http';
import { mockApiClient } from './api/mock';
import { ExtractorRegistry } from './features/ingest/extract';
import type { Extractors } from './features/ingest/extract';
import type { Ocr } from '@dmi/extractors';
import { browserOcr } from './features/ingest/ocr';
import { inlineLayoutRunner, workerLayoutRunner } from './features/universe/relayout';
import type { LayoutRunner } from './features/universe/relayout';
import type { SceneRenderer } from './features/universe/scene/types';
import type { SharedInbox } from './features/pwa/shared';
import { hashEmbedder, memoryCareer, memoryChunks, memoryItems, memoryJobs, memorySettings, memoryUsage } from '@dmi/adapters-local';
import type { CareerDeps } from '@dmi/core';

/** 가짜 API의 취업 준비 저장소: 서버와 같은 core 규칙을 메모리로 (Claude 다듬기는 없음) */
export function mockCareerDeps(owner = 'u_owner', now: () => number = () => Date.now()): CareerDeps {
  let n = 0;
  const settings = memorySettings();
  void settings.set(`ai_mode:${owner}`, 'workers-ai');
  return { career: memoryCareer(), items: memoryItems(), chunks: memoryChunks(), jobs: memoryJobs(), embedder: hashEmbedder(256), clock: { now }, ids: { next: () => `m${++n}` }, settings, usage: memoryUsage() };
}

export interface Container {
  api: ApiClient;
  extractors: Extractors;
  ocr?: Ocr;
  /** 지식 우주 재배치 (없으면 같은 스레드) */
  layout?: LayoutRunner;
  /** 지식 우주 그리기 (없으면 WebGL → Three.js, 테스트는 가짜) */
  scene?: () => SceneRenderer;
  /** 안드로이드 공유로 받은 것 (없으면 서비스 워커 캐시, 테스트는 가짜) */
  sharedInbox?: SharedInbox;
}

export const defaultLayoutRunner = (): LayoutRunner =>
  typeof Worker === 'undefined' ? inlineLayoutRunner() : workerLayoutRunner(() => new Worker(new URL('./features/universe/layout.worker.ts', import.meta.url), { type: 'module' }));

/** 브라우저에서는 Web Worker, 테스트(jsdom)에서는 같은 스레드 */
export const defaultExtractors = () =>
  new ExtractorRegistry(typeof Worker === 'undefined' ? undefined : () => new Worker(new URL('./features/ingest/extract.worker.ts', import.meta.url), { type: 'module' }));

export function createContainer(): Container {
  const demo = import.meta.env.VITE_DEMO === '1';
  const mock = demo || import.meta.env.VITE_API === 'mock' || new URLSearchParams(location.search).has('mock');
  const api = mock ? mockApiClient({ delayMs: demo ? 120 : 250, signedIn: demo, career: mockCareerDeps() }) : httpApiClient();
  if (mock) (window as unknown as { __dmiMock: unknown }).__dmiMock = api;
  return { api, extractors: defaultExtractors(), ocr: browserOcr(), layout: defaultLayoutRunner() };
}

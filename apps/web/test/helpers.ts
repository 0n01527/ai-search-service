import type { ApiClient } from '../src/api/client';
import { defaultExtractors } from '../src/container';
export const tc = (api: ApiClient) => ({ api, extractors: defaultExtractors() });

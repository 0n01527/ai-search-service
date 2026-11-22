import { createApp } from '../src/app';
import { memoryDeps } from './memory-deps';

describe('GET /api/health', () => {
  const app = createApp(() => memoryDeps().deps);
  it('서비스가 살아 있음을 알려준다', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, service: 'dropmyinfo' });
  });
  it('없는 API는 에러 코드만 돌려준다 (P10)', async () => {
    const res = await app.request('/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'not_found' } });
  });
});

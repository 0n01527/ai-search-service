import type { RunnerTask } from '@dmi/core';

/** 서비스 쪽 러너 API (Bearer RUNNER_TOKEN) */
export function runnerApi(base: string, token: string, runnerId: string, fetchFn: typeof fetch = fetch) {
  const call = async (path: string, init: RequestInit = {}) => {
    const r = await fetchFn(`${base.replace(/\/$/u, '')}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });
    if (!r.ok) throw new Error(`api_${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r;
  };
  return {
    heartbeat: async () => { await call('/api/runner/heartbeat', { method: 'POST', body: JSON.stringify({ runnerId }) }); },
    lease: async (limit: number) => ((await (await call('/api/runner/jobs/lease', { method: 'POST', body: JSON.stringify({ runnerId, limit }) })).json()) as { tasks: RunnerTask[] }).tasks,
    blob: async (jobId: string) => new Uint8Array(await (await call(`/api/runner/jobs/${encodeURIComponent(jobId)}/blob?runnerId=${encodeURIComponent(runnerId)}`)).arrayBuffer()),
    complete: async (t: RunnerTask, result: unknown) => (await call(`/api/runner/jobs/${encodeURIComponent(t.jobId)}/complete`, { method: 'POST', body: JSON.stringify({ runnerId, version: t.version, result }) })).json(),
    fail: async (t: RunnerTask, error: string) => (await call(`/api/runner/jobs/${encodeURIComponent(t.jobId)}/fail`, { method: 'POST', body: JSON.stringify({ runnerId, version: t.version, error }) })).json(),
  };
}
export type RunnerApi = ReturnType<typeof runnerApi>;

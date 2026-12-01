import { describe, expect, it } from 'vitest';
import { PublicJobsError } from '@dmi/core';
import { alioFetcher } from '../src/publicJobs';

const ok = (body: string, status = 200) => async (url: string | URL | Request) => { calls.push(String(url)); return new Response(body, { status }); };
let calls: string[] = [];

describe('공공기관 채용정보 어댑터', () => {
  it('apis.data.go.kr 고정 주소, Decoding 키는 한 번만 인코딩', async () => {
    calls = [];
    const r = await alioFetcher('ab+c/d==', ok(JSON.stringify({ resultCode: 200, totalCount: 0, result: [] })) as typeof fetch).list(1, 500);
    expect(r.jobs).toEqual([]);
    expect(calls[0]).toMatch(/^https:\/\/apis\.data\.go\.kr\/1051000\/recruitment\/list\?serviceKey=ab%2Bc%2Fd%3D%3D&resultType=json&ongoingYn=Y&pageNo=1&numOfRows=100$/u);
  });
  it('Encoding 키는 그대로', async () => {
    calls = [];
    await alioFetcher('ab%2Bc', ok('{"result":[]}') as typeof fetch).list(2, 10);
    expect(calls[0]).toContain('serviceKey=ab%2Bc&');
  });
  it('401·네트워크 오류는 코드로, 키는 오류에 남기지 않는다', async () => {
    await expect(alioFetcher('SECRET', ok('', 401) as typeof fetch).list(1, 10)).rejects.toEqual(new PublicJobsError('public_jobs_key'));
    const boom = (async () => { throw new Error('connect fail SECRET'); }) as typeof fetch;
    const e = await alioFetcher('SECRET', boom).list(1, 10).catch((x: unknown) => x);
    expect(e).toEqual(new PublicJobsError('public_jobs_failed'));
    expect(String((e as Error).message)).not.toContain('SECRET');
  });
});

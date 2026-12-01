import { PublicJobsError, parsePublicJobs } from '@dmi/core';
import type { PublicJobsReader } from '@dmi/core';

/**
 * 공공데이터포털 「재정경제부_공공기관 채용정보 조회서비스」 (data.go.kr 15125273).
 * 주소는 apis.data.go.kr로 고정이라 사용자가 다른 서버를 부르게 할 수 없다. 요청 10초.
 * 인증키는 .env의 DATA_GO_KR_KEY (일반 인증키 Decoding 값을 권장, Encoding 값도 받는다). 키는 오류 문구·로그에 남기지 않는다.
 */
type Fetch = typeof fetch;
const ENDPOINT = 'https://apis.data.go.kr/1051000/recruitment/list';

export function alioFetcher(serviceKey: string, f: Fetch = fetch): PublicJobsReader {
  // Encoding 키(이미 %xx가 들어 있음)는 그대로, Decoding 키는 한 번만 인코딩한다
  const key = /%[0-9A-Fa-f]{2}/u.test(serviceKey) ? serviceKey : encodeURIComponent(serviceKey);
  return {
    async list(page, rows) {
      const qs = `serviceKey=${key}&resultType=json&ongoingYn=Y&pageNo=${Math.max(1, Math.floor(page))}&numOfRows=${Math.min(100, Math.max(1, Math.floor(rows)))}`;
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 10_000);
      try {
        const res = await f(`${ENDPOINT}?${qs}`, { headers: { accept: 'application/json' }, signal: ctl.signal, redirect: 'error' });
        const text = await res.text();
        if (res.status === 401 || res.status === 403) throw new PublicJobsError('public_jobs_key');
        if (res.status === 429) throw new PublicJobsError('public_jobs_rate');
        if (!res.ok && !text.trim()) throw new PublicJobsError('public_jobs_failed');
        return parsePublicJobs(text);
      } catch (e) {
        throw e instanceof PublicJobsError ? e : new PublicJobsError('public_jobs_failed');
      } finally { clearTimeout(t); }
    },
  };
}

import { GithubError } from '@dmi/core';
import type { GithubReader, GithubRepoDetail, GithubRepoInfo } from '@dmi/core';

/**
 * GitHub 공개 REST API (2026-12 포트폴리오 분석). 로그인·토큰 없이 공개 저장소만 읽는다 (비로그인은 시간당 60회).
 * 주소는 api.github.com으로 고정이라 사용자가 다른 서버를 부르게 할 수 없다. 각 요청 8초, README 200KB 상한.
 */
type Fetch = typeof fetch;
const API = 'https://api.github.com';
const HEADERS = { accept: 'application/vnd.github+json', 'user-agent': 'jobdori-portfolio-check', 'x-github-api-version': '2022-11-28' };
const seg = (s: string) => encodeURIComponent(s);

interface RawRepo { name: string; full_name: string; description: string | null; language: string | null; stargazers_count: number; fork: boolean; pushed_at: string; html_url: string; topics?: string[]; homepage: string | null }
const info = (r: RawRepo): GithubRepoInfo => ({ name: r.name, fullName: r.full_name, description: r.description ?? '', language: r.language, stars: r.stargazers_count ?? 0, fork: !!r.fork, pushedAt: r.pushed_at ?? '', htmlUrl: r.html_url, topics: r.topics ?? [], homepage: r.homepage || null });

export function githubFetcher(f: Fetch = fetch): GithubReader {
  async function get(path: string, accept?: string): Promise<Response> {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await f(`${API}${path}`, { headers: accept ? { ...HEADERS, accept } : HEADERS, signal: ctl.signal, redirect: 'follow' });
      if (res.status === 404) throw new GithubError('github_not_found');
      if (res.status === 403 || res.status === 429) throw new GithubError(res.headers.get('x-ratelimit-remaining') === '0' || res.status === 429 ? 'github_rate' : 'github_failed');
      if (!res.ok) throw new GithubError('github_failed');
      return res;
    } catch (e) {
      throw e instanceof GithubError ? e : new GithubError('github_failed');
    } finally { clearTimeout(t); }
  }
  const json = async <T>(path: string) => (await (await get(path)).json()) as T;
  const optional = async <T>(p: Promise<T>, fallback: T) => { try { return await p; } catch (e) { if (e instanceof GithubError && e.code === 'github_not_found') return fallback; throw e; } };
  return {
    async repos(login) {
      const list = await json<RawRepo[]>(`/users/${seg(login)}/repos?per_page=30&sort=pushed`);
      return list.map(info);
    },
    async repo(owner, name) {
      const base = `/repos/${seg(owner)}/${seg(name)}`;
      const [raw, readme, languages, commits, root, flows] = await Promise.all([
        json<RawRepo>(base),
        optional((async () => (await (await get(`${base}/readme`, 'application/vnd.github.raw')).text()).slice(0, 200_000))(), ''),
        optional(json<Record<string, number>>(`${base}/languages`), {}),
        optional(json<{ commit: { message: string; author?: { date?: string } } }[]>(`${base}/commits?per_page=50`), []),
        optional(json<{ name: string; type: string }[]>(`${base}/contents`), []),
        optional(json<{ name: string }[]>(`${base}/contents/.github/workflows`), []),
      ]);
      const files = [...root.map((x) => x.name), ...flows.map((x) => `.github/workflows/${x.name}`)];
      // src/test 같은 흔한 테스트 폴더는 한 단계만 더 본다
      if (root.some((x) => x.name === 'src' && x.type === 'dir')) {
        const src = await optional(json<{ name: string }[]>(`${base}/contents/src`), []);
        files.push(...src.map((x) => `src/${x.name}`));
      }
      return { ...info(raw), readme, languages, commits: commits.map((c) => ({ message: c.commit.message, date: c.commit.author?.date ?? '' })), files } satisfies GithubRepoDetail;
    },
  };
}

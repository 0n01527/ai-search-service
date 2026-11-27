/** 화면(apps/web/dist) 내보내기: 없는 경로는 index.html(SPA), 보안 헤더는 public/_headers 그대로 (Workers 정적 자산과 같은 규칙) */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8', '.traineddata': 'application/octet-stream', '.gz': 'application/gzip', '.map': 'application/json',
};

export interface HeaderRule { pattern: string; headers: [string, string][] }
/** `_headers` 파일: 경로 줄 다음에 들여 쓴 "이름: 값" 줄들 */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split(/\r?\n/u)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/u.test(line)) { rules.push({ pattern: line.trim(), headers: [] }); continue; }
    const i = line.indexOf(':');
    if (i > 0 && rules.length) rules.at(-1)!.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return rules;
}
const matches = (pattern: string, path: string) => pattern.endsWith('*') ? path.startsWith(pattern.slice(0, -1)) : path === pattern;

export function staticHandler(dir: string, opts: { https: boolean }) {
  const root = resolve(dir);
  const rules = existsSync(join(root, '_headers')) ? parseHeaders(readFileSync(join(root, '_headers'), 'utf8')) : [];
  return (pathname: string): Response => {
    let path = decodeURIComponent(pathname);
    let file = resolve(root, `.${path}`);
    if (!file.startsWith(root + sep) && file !== root) return new Response('Not found', { status: 404 });
    const isFile = existsSync(file) && statSync(file).isFile();
    if (!isFile || path === '/_headers') {
      // 파일처럼 생긴 경로(확장자)가 없으면 404, 아니면 화면 라우팅
      if (extname(path) && path !== '/') return new Response('Not found', { status: 404 });
      file = join(root, 'index.html');
      path = '/index.html';
    }
    const headers = new Headers({ 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    for (const r of rules) if (matches(r.pattern, path)) for (const [k, v] of r.headers) {
      // http(내 PC)에서는 HSTS를 보내지 않는다
      if (!opts.https && k.toLowerCase() === 'strict-transport-security') continue;
      headers.set(k, v);
    }
    if (path === '/index.html') headers.set('cache-control', 'no-cache');
    return new Response(readFileSync(file), { headers });
  };
}

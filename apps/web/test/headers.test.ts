import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** 정적 화면 보안 헤더 (Day 58): Workers 정적 자산이 읽는 _headers */
describe('_headers', () => {
  const txt = readFileSync(resolve(process.cwd(), 'apps/web/public/_headers'), 'utf8');
  const csp = txt.match(/Content-Security-Policy: (.+)/u)![1]!;
  const dir = (name: string) => csp.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${name} `)) ?? '';
  it('스크립트는 우리 파일만 (eval·인라인 스크립트 없음, OCR wasm만)', () => {
    expect(dir('script-src')).toBe("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).not.toMatch(/'unsafe-eval'|script-src[^;]*'unsafe-inline'/u);
  });
  it('다른 사이트에 끼워 넣기·플러그인·base 바꾸기 막기, 연결은 같은 출처만', () => {
    expect(dir('frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(dir('object-src')).toBe("object-src 'none'");
    expect(dir('base-uri')).toBe("base-uri 'none'");
    expect(dir('connect-src')).toBe("connect-src 'self'");
    expect(txt).toMatch(/X-Frame-Options: DENY/u);
    expect(txt).toMatch(/Strict-Transport-Security: max-age=\d{7,}/u);
  });
});

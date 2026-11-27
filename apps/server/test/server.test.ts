import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardBilling, readConfig } from '../src/config';
import { parseHeaders, staticHandler } from '../src/static';

describe('설정', () => {
  it('종량제 키가 있으면 시작을 거부한다 (구독만, 비용 0원)', () => {
    expect(guardBilling({ ANTHROPIC_API_KEY: 'sk-ant-api' })).toMatch(/ANTHROPIC_API_KEY/u);
    expect(guardBilling({ CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-x' })).toBeNull();
  });
  it('구독 토큰이 없거나 DMI_LLM=fake면 러너를 켜지 않는다', () => {
    expect(readConfig({}).runner.enabled).toBe(false);
    expect(readConfig({ CLAUDE_CODE_OAUTH_TOKEN: 't' }).runner.enabled).toBe(true);
    expect(readConfig({ CLAUDE_CODE_OAUTH_TOKEN: 't', DMI_LLM: 'fake' }).runner.enabled).toBe(false);
  });
  it('계정은 이메일과 8자 이상 비밀번호가 있을 때만, 러너 비밀은 매번 새로', () => {
    expect(readConfig({ DMI_OWNER_EMAIL: 'Me@X.com', DMI_OWNER_PASSWORD: 'short' }).owner).toBeNull();
    expect(readConfig({ DMI_OWNER_EMAIL: 'Me@X.com', DMI_OWNER_PASSWORD: 'password1' }).owner?.email).toBe('me@x.com');
    expect(readConfig({}).runnerToken).not.toBe(readConfig({}).runnerToken);
    expect(readConfig({}).runnerToken.length).toBeGreaterThanOrEqual(32);
  });
});

describe('화면 정적 파일', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dmi-web-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>');
  writeFileSync(join(dir, 'assets', 'a.js'), 'console.log(1)');
  writeFileSync(join(dir, '_headers'), '/*\n  Content-Security-Policy: default-src \'self\'\n  Strict-Transport-Security: max-age=1\n\n/assets/*\n  Cache-Control: immutable\n');
  const serve = staticHandler(dir, { https: false });

  it('_headers를 읽어 경로마다 붙이고, http에서는 HSTS를 빼다', () => {
    const r = serve('/assets/a.js');
    expect(r.headers.get('content-security-policy')).toBe("default-src 'self'");
    expect(r.headers.get('cache-control')).toBe('immutable');
    expect(r.headers.get('strict-transport-security')).toBeNull();
    expect(r.headers.get('content-type')).toMatch(/javascript/u);
  });
  it('화면 주소는 index.html, 없는 파일은 404, _headers와 폴더 밖은 내보내지 않는다', async () => {
    expect(await serve('/postings/abc').text()).toContain('<title>x</title>');
    expect(serve('/assets/none.js').status).toBe(404);
    expect(await serve('/_headers').text()).toContain('<title>x</title>');
    expect(serve('/../../etc/passwd').status).not.toBe(200);
  });
  it('parseHeaders는 주석과 빈 줄을 건너뛴다', () => {
    expect(parseHeaders('# c\n/a\n  X: 1\n\n/b\n  Y: 2: 3\n')).toEqual([{ pattern: '/a', headers: [['X', '1']] }, { pattern: '/b', headers: [['Y', '2: 3']] }]);
  });
});

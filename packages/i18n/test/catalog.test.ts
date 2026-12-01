import { CATALOGS, SUPPORTED_LOCALES, messagesFor, pickLocale } from '@dmi/i18n';
import { ERROR_CODES } from '@dmi/api-contract';

describe('번역 카탈로그', () => {
  const keys = (l: (typeof SUPPORTED_LOCALES)[number]) => Object.keys(CATALOGS[l]).sort();
  it.each(SUPPORTED_LOCALES.filter((l) => l !== 'ko'))('ko와 %s의 키가 같다', (l) => {
    expect(keys(l)).toEqual(keys('ko'));
  });
  it('모든 API 오류 코드에 문구가 있다', () => {
    for (const l of SUPPORTED_LOCALES) for (const code of ERROR_CODES) expect(CATALOGS[l][`errors.${code}`], `${l} errors.${code}`).toBeTruthy();
  });
  it('처리 대기열의 모든 작업 종류에 이름이 있다 (core JobKind와 같게 유지)', () => {
    const kinds = ['embed', 'classify', 'extract', 'fetch', 'answer', 'reclassify', 'purge', 'career', 'career_ai', 'career_gap', 'career_interview'];
    for (const l of SUPPORTED_LOCALES) for (const k of kinds) expect(CATALOGS[l][`queue.kind.${k}`], `${l} queue.kind.${k}`).toBeTruthy();
  });
  it('키는 화면.요소 형식', () => {
    for (const k of keys('ko')) expect(k).toMatch(/^[a-z][a-zA-Z]*(\.[A-Za-z0-9_-]+)+$/u);
  });
  it('ICU 자리표시자가 언어마다 같다', () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)/gu)].map((m) => m[1]).sort();
    for (const k of keys('ko')) expect(ph(CATALOGS.en[k] ?? ''), k).toEqual(ph(CATALOGS.ko[k] ?? ''));
  });
});

describe('언어 고르기', () => {
  it('계정 → 기기 → 브라우저 → 한국어', () => {
    expect(pickLocale({ account: 'en', stored: 'ko' })).toBe('en');
    expect(pickLocale({ account: null, stored: 'en' })).toBe('en');
    expect(pickLocale({ navigator: ['ja-JP', 'en-US'] })).toBe('en');
    expect(pickLocale({ navigator: ['ja'] })).toBe('ko');
  });
  it('없는 키는 영어로 채운다', () => {
    expect(messagesFor('ko')['app.name']).toBe('잡도리');
  });
});

describe('ICU 따옴표 함정', () => {
  it("작은따옴표로 감싼 {자리}는 ICU에서 글자 그대로 나오므로 쓰지 않는다", async () => {
    for (const loc of ['ko', 'en'] as const) {
      const cat = (await import(`../locales/${loc}.json`)).default as Record<string, string>;
      const bad = Object.entries(cat).filter(([, v]) => /'\{/u.test(v)).map(([k]) => `${loc}:${k}`);
      expect(bad).toEqual([]);
    }
  });
});

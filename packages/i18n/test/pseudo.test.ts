import { IntlMessageFormat } from 'intl-messageformat';
import { CATALOGS, pseudoCatalog, pseudoMessage } from '@dmi/i18n';

describe('가짜 언어 (Day 51)', () => {
  it('글은 늘리고 바꾸되 ICU 자리표시·복수형 문법은 그대로', () => {
    expect(pseudoMessage('Save')).toBe('⟦Šáṽé ··⟧');
    const p = pseudoMessage('{n, plural, one {# item} other {# items}} in {name}');
    expect(new IntlMessageFormat(p, 'en').format({ n: 2, name: 'UDP' })).toMatch(/^⟦2 íţéɱš ·+ íñ ·+ UDP⟧$/u);
    expect(new IntlMessageFormat(p, 'en').format({ n: 1, name: 'x' })).toMatch(/^⟦1 íţéɱ/u);
    expect(pseudoMessage('Hi {name}!')).toBe('⟦Ĥí · {name}! ·⟧');
  });
  it('영어 카탈로그 전부가 가짜 언어로 바꿔도 오류 없이 만들어지고, 원문보다 길다', () => {
    const p = pseudoCatalog(CATALOGS.en);
    const values = new Proxy({}, { get: (_t, k) => (k === 'b' ? (c: unknown) => c : 3), has: () => true }) as Record<string, number>;
    for (const [k, v] of Object.entries(p)) {
      const out = [new IntlMessageFormat(v, 'en').format(values)].flat(9).join('');
      expect(out.startsWith('⟦') && out.endsWith('⟧'), k).toBe(true);
      expect(out.length, k).toBeGreaterThanOrEqual([new IntlMessageFormat(CATALOGS.en[k]!, 'en').format(values)].flat(9).join('').length);
    }
  });
});

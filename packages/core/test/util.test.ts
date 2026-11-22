import { utcDay, dayStart, cosine, decodeCursor, encodeCursor } from '@dmi/core';
describe('날짜 도구', () => {
  it.each([
    [Date.UTC(2026, 10, 21, 23, 59), '2026-11-21'],
    [Date.UTC(2024, 1, 29), '2024-02-29'],
    [Date.UTC(1999, 11, 31, 12), '1999-12-31'],
    [0, '1970-01-01'],
  ])('%d → %s', (ms, day) => {
    expect(utcDay(ms)).toBe(day);
    expect(utcDay(dayStart(day))).toBe(day);
  });
  it('dayStart는 0시다', () => expect(dayStart('2026-11-21')).toBe(Date.UTC(2026, 10, 21)));
  it('코사인', () => expect(cosine(new Float32Array([1, 0]), new Float32Array([1, 0]))).toBeCloseTo(1));
  it('커서 왕복', () => expect(decodeCursor(encodeCursor(5, 'a:b'))).toEqual({ createdAt: 5, id: 'a:b' }));
});

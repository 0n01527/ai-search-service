import { STORAGE_LEVELS, storageLevel } from '../src/career/storage';

describe('도토리 창고: 경험 카드(도토리)가 쌓이면 창고가 넓어지고 도큐리 볼이 빵빵해진다', () => {
  it('5단계: 0·3·6·10·15개에서 넓어진다', () => {
    expect(STORAGE_LEVELS.map((l) => l.min)).toEqual([0, 3, 6, 10, 15]);
    expect([0, 2, 3, 5, 6, 9, 10, 14, 15, 40].map((n) => storageLevel(n).level)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });
  it('다음 단계까지 남은 도토리와 진행률, 마지막 단계는 남은 것이 없다', () => {
    expect(storageLevel(4)).toMatchObject({ level: 2, toNext: 2, progress: 1 / 3 });
    expect(storageLevel(20)).toMatchObject({ level: 5, toNext: 0, progress: 1 });
  });
  it('음수나 소수는 0 이상 정수로', () => {
    expect(storageLevel(-3).level).toBe(1);
    expect(storageLevel(3.7).level).toBe(2);
  });
});

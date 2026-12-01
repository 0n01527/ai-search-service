// @vitest-environment jsdom
/** 도토리 창고: 경험 카드가 쌓이면 창고가 넓어지고 도큐리 볼이 빵빵해진다 (지식 우주 대신) */
import { render, screen, cleanup, within } from '@testing-library/react';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { mockCareerDeps } from '../src/container';
import { tc } from './helpers';

afterEach(cleanup);

const withCards = async (n: number) => {
  const api = mockApiClient({ signedIn: true, processMs: 0, career: mockCareerDeps() });
  for (let i = 0; i < n; i += 1) await api.career.createExperience({ title: `경험 ${i + 1}`, a: 'MySQL 인덱스로 조회를 줄였다', competencyIds: ['sql'] });
  return api;
};

describe('도토리 창고', () => {
  it('옆 메뉴에 지식 우주 대신 도토리 창고가 있고, 옛 우주 주소는 창고로 간다', async () => {
    render(<App container={tc(await withCards(0))} memory={['/universe']} locale="ko" />);
    expect(await screen.findByRole('heading', { level: 1, name: '도토리 창고' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: '도토리 창고' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: '지식 우주' })).toBeNull();
  });
  it('경험 카드 4장 = 도토리 4개 → 2단계 도토리 바구니, 다음 단계까지 2개', async () => {
    render(<App container={tc(await withCards(4))} memory={['/storage']} locale="ko" />);
    expect(await screen.findByText('2단계 · 도토리 바구니')).toBeInTheDocument();
    expect(screen.getByText('도토리 4개')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '다음 단계까지' })).toHaveAttribute('aria-valuenow', '33');
    expect(screen.getByText(/2개 더 모으면 나무 창고 단계로 넓어져요/u)).toBeInTheDocument();
  });
  it('갈래별 도토리: 경험이 있는 역량 수를 갈래마다 보여 준다', async () => {
    render(<App container={tc(await withCards(1))} memory={['/storage']} locale="ko" />);
    const shelf = await screen.findByRole('list', { name: '갈래별 도토리' });
    expect(within(shelf).getByText('데이터·AI')).toBeInTheDocument();
  });
});

import { acornPile } from '../src/features/storage/StoragePage';
describe('창고 속 도토리 배치', () => {
  it.each([[3, { w: 150, h: 110 }], [6, { w: 230, h: 160 }], [12, { w: 270, h: 185 }], [40, { w: 300, h: 210 }]])('%i개는 벽 안쪽에, 줄마다 가운데로', (n, shape) => {
    const pile = acornPile(n, shape);
    const left = 160 - shape.w / 2 + 14, right = 160 + shape.w / 2 - 14;
    for (const a of pile) { expect(a.x - 9 * 1.15).toBeGreaterThanOrEqual(left); expect(a.x + 9 * 1.15).toBeLessThanOrEqual(right); }
    const first = pile.filter((a) => a.y === pile[0]!.y);
    expect((first[0]!.x + first[first.length - 1]!.x) / 2).toBeCloseTo(160);
  });
});

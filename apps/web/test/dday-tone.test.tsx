// @vitest-environment jsdom
import { render, cleanup } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { CATALOGS } from '@dmi/i18n';
const ko = CATALOGS.ko;
import { DDay, TicketStub, ddayTone } from '../src/features/career/common';

afterEach(cleanup);

describe('마감 색: 다가오면 빨강, 좀 남으면 노랑, 많이 남으면 파랑', () => {
  it('남은 날로 색을 정한다 (7일까지 빨강, 14일까지 노랑, 그 뒤 파랑)', () => {
    expect([0, 5, 7, 8, 12, 14, 15, 20].map(ddayTone)).toEqual(['soon', 'soon', 'soon', 'mid', 'mid', 'mid', 'far', 'far']);
    expect(ddayTone(-1)).toBe('past');
    expect(ddayTone(null)).toBe('none');
  });
  it('보드 칩과 탑승권 조각이 같은 색을 쓰고, 조각은 D-5를 한 줄로 쓴다', () => {
    const { container } = render(<IntlProvider locale="ko" messages={ko}><DDay d={12} /><TicketStub d={5} /></IntlProvider>);
    expect(container.querySelector('.dday')!.className).toContain('mid');
    const stub = container.querySelector('.stub')!;
    expect(stub.className).toContain('soon');
    expect(stub.querySelectorAll('b')).toHaveLength(1);
    expect(stub.textContent).toBe('D-5');
  });
});

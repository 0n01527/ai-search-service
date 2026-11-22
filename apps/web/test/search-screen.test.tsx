// @vitest-environment jsdom
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

async function seeded() {
  const api = mockApiClient({ signedIn: true, processMs: 0 });
  await api.items.create({ meta: { fileName: 'udp.pdf', mime: 'application/pdf', size: 1, sha256: 'a'.repeat(64), kind: 'pdf', textLength: 10 }, chunks: [{ text: '서론' }, { text: 'UDP 소켓은 데이터 경계가 있다', locator: { page: 7 } }], storeOriginal: false });
  await api.items.create({ meta: { fileName: 'lunch.txt', mime: 'text/plain', size: 1, sha256: 'b'.repeat(64), kind: 'text', textLength: 10 }, chunks: [{ text: '김치찌개' }], storeOriginal: false });
  return api;
}

describe('검색 결과 화면 (FR-13·16·18)', () => {
  it('홈에서 검색하면 해석 칩·형광펜·근거 위치가 보인다', async () => {
    render(<App container={tc(await seeded())} memory={['/']} locale="ko" />);
    await userEvent.type(await screen.findByLabelText('예: 지난주에 받은 소켓 자료'), '소켓 찾아줘{enter}');
    const card = await screen.findByRole('article', { name: 'udp.pdf' });
    expect(within(card).getByText('소켓', { selector: 'mark' })).toBeInTheDocument();
    expect(within(card).getByText('근거 위치: udp.pdf · p.7')).toBeInTheDocument();
    expect(screen.getByText('단어: 소켓')).toBeInTheDocument();
    expect(screen.getByText('1건 찾았어요')).toBeInTheDocument();
  });
  it('결과가 없으면 안내를 보여준다', async () => {
    render(<App container={tc(await seeded())} memory={['/search?q=%ED%8C%8C%EC%9D%B4%EC%8D%AC']} locale="ko" />);
    expect(await screen.findByText('찾은 자료가 없어요')).toBeInTheDocument();
  });
  it('종류 필터를 고르면 URL에 담기고 결과가 줄어든다', async () => {
    render(<App container={tc(await seeded())} memory={['/search?q=%EC%86%8C%EC%BC%93']} locale="ko" />);
    await screen.findByRole('article', { name: 'udp.pdf' });
    await userEvent.click(screen.getByLabelText('캡처·이미지'));
    expect(await screen.findByText('찾은 자료가 없어요')).toBeInTheDocument();
  });
});

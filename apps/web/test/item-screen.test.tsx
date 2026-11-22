// @vitest-environment jsdom
import { render, screen, cleanup, within } from '@testing-library/react';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

async function seeded() {
  const api = mockApiClient({ signedIn: true, processMs: 0 });
  const a = await api.items.create({ meta: { fileName: 'udp.txt', mime: 'text/plain', size: 1, sha256: 'a'.repeat(64), kind: 'text', textLength: 10 }, chunks: [{ text: '서론 문장', locator: { page: 1 } }, { text: 'UDP 소켓은 경계가 있다', locator: { page: 7 } }], storeOriginal: false });
  await api.items.create({ meta: { fileName: 'udp2.txt', mime: 'text/plain', size: 1, sha256: 'b'.repeat(64), kind: 'text', textLength: 10 }, chunks: [{ text: 'UDP 소켓 sendto' }], storeOriginal: false });
  return { api, id: a.item.id };
}

describe('항목 상세 (FR-18·19)', () => {
  it('검색 결과에서 들어오면 근거 조각이 강조되고 낱말에 형광펜', async () => {
    const { api, id } = await seeded();
    render(<App container={tc(api)} memory={[`/items/${id}?q=${encodeURIComponent('소켓')}&chunk=${id}:1`]} locale="ko" />);
    const focused = await screen.findByText((_, el) => el?.getAttribute('data-chunk') === `${id}:1`);
    expect(focused).toHaveClass('focus-chunk');
    expect(within(focused).getByText('소켓', { selector: 'mark' })).toBeInTheDocument();
    expect(within(focused).getByText('p.7')).toBeInTheDocument();
    expect(await screen.findByText('udp2.txt')).toBeInTheDocument();
  });
  it('없는(남의) 항목은 찾을 수 없다고 알려준다', async () => {
    render(<App container={tc(mockApiClient({ signedIn: true }))} memory={['/items/nope']} locale="ko" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('찾을 수 없어요.');
  });
});

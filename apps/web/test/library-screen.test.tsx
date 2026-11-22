// @vitest-environment jsdom
import { render, screen, cleanup, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('라이브러리 (FR-17)', () => {
  it('카테고리를 고르면 그 항목만 보인다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    const a = await api.items.create({ meta: { fileName: 'a.txt', mime: 'text/plain', size: 1, sha256: 'a'.repeat(64), kind: 'text', textLength: 1 }, chunks: [{ text: 'x' }], storeOriginal: false });
    await api.items.create({ meta: { fileName: 'b.txt', mime: 'text/plain', size: 1, sha256: 'b'.repeat(64), kind: 'text', textLength: 1 }, chunks: [{ text: 'y' }], storeOriginal: false });
    await api.items.update(a.item.id, { newCategory: '네트워크' });
    render(<App container={tc(api)} memory={['/library']} locale="ko" />);
    expect(await screen.findByText('a.txt')).toBeInTheDocument();
    expect(screen.getByText('b.txt')).toBeInTheDocument();
    const tree = screen.getByRole('navigation', { name: '카테고리' });
    await userEvent.click(within(tree).getByRole('button', { name: /네트워크/u }));
    await waitFor(() => expect(screen.queryByText('b.txt')).toBeNull());
    expect(screen.getByText('a.txt')).toBeInTheDocument();
  });
});

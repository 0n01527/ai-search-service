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

describe('고른 항목 다시 분류 (FR-22)', () => {
  it('고르기 → 두 개 고르고 다시 분류 → 알림', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    for (const n of ['a.txt', 'b.txt', 'c.txt']) await api.items.create({ meta: { fileName: n, mime: 'text/plain', size: 1, sha256: n.padEnd(64, '0'), kind: 'text', textLength: 3 }, chunks: [{ text: n }], storeOriginal: false });
    render(<App container={tc(api)} memory={['/library']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: '고르기' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'a.txt' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'b.txt' }));
    const bar = screen.getByRole('toolbar', { name: '고른 자료로 할 일' });
    expect(within(bar).getByText('2개 고름')).toBeInTheDocument();
    await userEvent.click(within(bar).getByRole('button', { name: '다시 분류 (2)' }));
    expect(await screen.findByText('2개를 다시 분류하고 있어요. 끝나면 카테고리가 바뀌어요.')).toBeInTheDocument();
    expect(screen.queryByRole('toolbar', { name: '고른 자료로 할 일' })).toBeNull();
  });
});

describe('자료함 폴더 (2026-12)', () => {
  it('확장자별 폴더로 묶고, 첫 폴더만 펼쳐 둔다. 접힌 폴더를 누르면 목록이 나온다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    for (const n of ['a.md', 'b.md', 'c.txt']) await api.items.create({ meta: { fileName: n, mime: 'text/plain', size: 1, sha256: n.padEnd(64, '0'), kind: 'text', textLength: 3 }, chunks: [{ text: n }], storeOriginal: false });
    render(<App container={tc(api)} memory={['/library']} locale="ko" />);
    const md = await screen.findByRole('button', { name: /MD\s*2/u });
    const txt = screen.getByRole('button', { name: /TXT\s*1/u });
    expect(md).toHaveAttribute('aria-expanded', 'true');
    expect(txt).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('link', { name: /a\.md/u })).toBeInTheDocument();
    expect(screen.queryByText('c.txt')).toBeNull();
    await userEvent.click(txt);
    expect(await screen.findByRole('link', { name: /c\.txt/u })).toBeInTheDocument();
  });
});

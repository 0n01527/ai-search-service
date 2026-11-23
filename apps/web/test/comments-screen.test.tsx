// @vitest-environment jsdom
import { render, screen, cleanup, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('댓글 (FR-28)', () => {
  it('손님이 스크립트를 써도 글자 그대로 보이고, 주인은 자기 자료에서 지울 수 있다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    const a = await api.items.create({ meta: { fileName: 'udp.txt', mime: 'text/plain', size: 1, sha256: 'a'.repeat(64), kind: 'text', textLength: 3 }, chunks: [{ text: 'UDP' }], storeOriginal: false });
    const s = await api.shares.create({ scope: 'item', targetId: a.item.id, access: 'link', expires: '7d' });
    await api.logout();

    render(<App container={tc(api)} memory={[s.path]} locale="ko" />);
    const box = await screen.findByRole('region', { name: /^댓글/u });
    await userEvent.type(within(box).getByLabelText('내 이름'), '민아');
    await userEvent.type(within(box).getByLabelText('댓글 쓰기'), '<script>alert(1)</script>');
    await userEvent.click(within(box).getByRole('button', { name: '올리기' }));
    expect(await within(box).findByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(within(box).getByText('손님')).toBeInTheDocument();
    expect(within(box).queryByRole('button', { name: /지우기/u })).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    cleanup();

    await api.login('doyun@hoseo.ac.kr', 'password1');
    render(<App container={tc(api)} memory={[`/items/${a.item.id}`]} locale="ko" />);
    const mine = await screen.findByRole('region', { name: '댓글 1' });
    expect(within(mine).getByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(document.querySelector('script')).toBeNull();
    expect(within(mine).queryByLabelText('내 이름')).toBeNull();
    await userEvent.type(within(mine).getByLabelText('댓글 쓰기'), '확인했어요');
    await userEvent.click(within(mine).getByRole('button', { name: '올리기' }));
    expect(await within(mine).findByText('확인했어요')).toBeInTheDocument();
    await userEvent.click(within(mine).getByRole('button', { name: '민아 님 댓글 지우기' }));
    await waitFor(() => expect(within(mine).queryByText('<script>alert(1)</script>')).toBeNull());
    expect(await screen.findByRole('region', { name: '댓글 1' })).toBeInTheDocument();
  });
});

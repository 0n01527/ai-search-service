// @vitest-environment jsdom
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('메타데이터 편집과 휴지통 (FR-21)', () => {
  it('제목·태그를 고쳐 저장하고, 휴지통으로 보냈다가 되살린다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    const { item } = await api.items.create({ meta: { fileName: 'a.txt', mime: 'text/plain', size: 1, sha256: 'a'.repeat(64), kind: 'text', textLength: 1 }, chunks: [{ text: '본문' }], storeOriginal: false });
    render(<App container={tc(api)} memory={[`/items/${item.id}`]} locale="ko" />);
    const title = await screen.findByLabelText('제목');
    await userEvent.clear(title);
    await userEvent.type(title, '내가 지은 제목');
    await userEvent.type(screen.getByPlaceholderText('태그 추가'), '시험{enter}');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(async () => expect(await api.items.get(item.id)).toMatchObject({ title: '내가 지은 제목', tags: expect.arrayContaining(['시험']) }));
    await userEvent.click(screen.getByRole('button', { name: '휴지통으로' }));
    await waitFor(async () => expect(await api.items.listTrash()).toHaveLength(1));
    cleanup();
    render(<App container={tc(api)} memory={['/trash']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: '되살리기' }));
    await waitFor(async () => expect(await api.items.listTrash()).toHaveLength(0));
  });
});

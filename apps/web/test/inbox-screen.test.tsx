// @vitest-environment jsdom
import { render, screen, cleanup, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('받은 자료함 (FR-27)', () => {
  it('게스트가 보낸 자료는 승인 전엔 라이브러리에 없고, 승인하면 들어간다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    const a = await api.items.create({ meta: { fileName: 'udp.txt', mime: 'text/plain', size: 1, sha256: 'a'.repeat(64), kind: 'text', textLength: 3 }, chunks: [{ text: 'UDP' }], storeOriginal: false });
    await api.items.update(a.item.id, { newCategory: '네트워크' });
    const cat = (await api.categories())[0]!;
    const s = await api.shares.create({ scope: 'category', targetId: cat.id, access: 'link', expires: '7d', canUpload: true });
    await api.logout();

    // 게스트: 이름·한마디·파일
    render(<App container={tc(api)} memory={[s.path]} locale="ko" />);
    const box = await screen.findByRole('region', { name: '오도윤 님에게 자료 보내기' });
    await userEvent.type(within(box).getByLabelText('내 이름'), '민아');
    await userEvent.type(within(box).getByLabelText('한마디 (선택)'), '7주차 자료');
    await userEvent.upload(within(box).getByLabelText('파일'), new File(['TCP 소켓 과제 정리'], 'tcp-hw.txt', { type: 'text/plain' }));
    await userEvent.click(within(box).getByRole('button', { name: '보내기' }));
    expect(await within(box).findByText('보냈어요')).toBeInTheDocument();
    cleanup();

    // 주인: 라이브러리에는 아직 없음 → 받은 자료함에서 승인
    await api.login('doyun@hoseo.ac.kr', 'password1');
    render(<App container={tc(api)} memory={['/library']} locale="ko" />);
    await screen.findByText('udp.txt');
    expect(screen.queryByText('tcp-hw.txt')).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: /받은 자료함/u }));
    const row = (await screen.findByRole('link', { name: 'tcp-hw.txt' })).closest('article')!;
    expect(within(row).getByText(/민아 님이 보냄 · 네트워크/u)).toBeInTheDocument();
    expect(within(row).getByText('“7주차 자료”')).toBeInTheDocument();
    expect((await api.search({ q: 'TCP' })).results).toEqual([]);
    await userEvent.click(within(row).getByRole('button', { name: 'tcp-hw.txt 승인' }));
    expect(await screen.findByText('승인했어요. AI가 정리하고 나면 검색에 나와요.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('아직 받은 자료가 없어요.')).toBeInTheDocument());
    await waitFor(async () => expect((await api.search({ q: 'TCP' })).results.map((r) => r.item.fileName)).toEqual(['tcp-hw.txt']));
  });
  it('보내기를 켜지 않은 공유에는 보내기 칸이 없다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    const a = await api.items.create({ meta: { fileName: 'udp.txt', mime: 'text/plain', size: 1, sha256: 'b'.repeat(64), kind: 'text', textLength: 3 }, chunks: [{ text: 'UDP' }], storeOriginal: false });
    await api.items.update(a.item.id, { newCategory: '네트워크' });
    const s = await api.shares.create({ scope: 'category', targetId: (await api.categories())[0]!.id, access: 'link', expires: '7d' });
    await api.logout();
    render(<App container={tc(api)} memory={[s.path]} locale="ko" />);
    await screen.findByRole('link', { name: 'udp.txt' });
    expect(screen.queryByRole('region', { name: /자료 보내기/u })).toBeNull();
  });
});

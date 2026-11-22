// @vitest-environment jsdom
import { render, screen, cleanup, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

async function setup() {
  const api = mockApiClient({ signedIn: true, processMs: 0 });
  // 회원 한 명 (초대 가입) 만들고 다시 소유자로
  await api.logout();
  await api.signup({ code: 'HOSEO-7K2F', email: 'mina@hoseo.ac.kr', password: 'password2', displayName: '민아' });
  await api.logout();
  await api.login('doyun@hoseo.ac.kr', 'password1');
  const a = await api.items.create({ meta: { fileName: 'udp.txt', mime: 'text/plain', size: 1, sha256: 'a'.repeat(64), kind: 'text', textLength: 9 }, chunks: [{ text: 'UDP 소켓 정리' }], storeOriginal: false });
  await api.items.update(a.item.id, { newCategory: '네트워크' });
  return { api, id: a.item.id };
}

describe('공유 링크 (FR-26)', () => {
  it('항목 화면에서 링크를 만들고 복사한다', async () => {
    const { api, id } = await setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<App container={tc(api)} memory={[`/items/${id}`]} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: '공유' }));
    const dlg = await screen.findByRole('dialog', { name: '공유 링크 만들기' });
    expect(within(dlg).getByText('항목: udp.txt')).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole('button', { name: '링크 만들기' }));
    const link = await within(dlg).findByLabelText('공유 링크');
    expect((link as HTMLInputElement).value).toMatch(/^http:\/\/localhost(:\d+)?\/s\/[A-Za-z0-9_-]{22}$/u);
    await userEvent.click(within(dlg).getByRole('button', { name: '링크 복사' }));
    expect(writeText).toHaveBeenCalledWith((link as HTMLInputElement).value);
    expect(await screen.findByText('링크를 복사했어요.')).toBeInTheDocument();
  });
  it('회원에게만: 없는 이메일은 알려 주고, 회원 이메일이면 그 사람 이름이 보인다', async () => {
    const { api } = await setup();
    render(<App container={tc(api)} memory={['/library']} locale="ko" />);
    await userEvent.click(await within(await screen.findByRole('navigation', { name: '카테고리' })).findByRole('button', { name: /네트워크/u }));
    await userEvent.click(await screen.findByRole('button', { name: '공유' }));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByText('카테고리: 네트워크')).toBeInTheDocument();
    await userEvent.selectOptions(within(dlg).getByLabelText('받는 사람'), 'members');
    await userEvent.type(within(dlg).getByLabelText('회원 이메일'), 'who@ex.com');
    await userEvent.click(within(dlg).getByRole('button', { name: '링크 만들기' }));
    expect(await within(dlg).findByRole('alert')).toHaveTextContent('who@ex.com은(는) 이 서비스의 회원이 아니에요');
    await userEvent.clear(within(dlg).getByLabelText('회원 이메일'));
    await userEvent.type(within(dlg).getByLabelText('회원 이메일'), 'MINA@hoseo.ac.kr');
    await userEvent.selectOptions(within(dlg).getByLabelText('만료'), 'never');
    await userEvent.click(within(dlg).getByRole('button', { name: '링크 만들기' }));
    expect(await within(dlg).findByText(/민아 님만 열 수 있어요/u)).toBeInTheDocument();
  });
  it('설정의 공유 링크 표에서 회수하면 상태가 바뀌고 링크가 열리지 않는다', async () => {
    const { api, id } = await setup();
    const s = await api.shares.create({ scope: 'item', targetId: id, access: 'link', expires: '7d' });
    render(<App container={tc(api)} memory={['/settings']} locale="ko" />);
    const row = (await screen.findByText(/항목: udp\.txt/u)).closest('tr')!;
    expect(within(row).getByText('링크가 있는 누구나 (읽기)')).toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: 'udp.txt 공유 링크 회수' }));
    await waitFor(() => expect(within((screen.getByText(/항목: udp\.txt/u)).closest('tr')!).getByText('회수함')).toBeInTheDocument());
    await expect(api.shares.open(s.path.slice(3))).rejects.toMatchObject({ code: 'SHARE_REVOKED' });
  });
  it('검색 결과의 공유 버튼은 카드를 열지 않는다', async () => {
    const { api } = await setup();
    render(<App container={tc(api)} memory={['/search?q=UDP']} locale="ko" />);
    const card = await screen.findByRole('article', { name: 'udp.txt' });
    await userEvent.click(within(card).getByRole('button', { name: '공유' }));
    expect(await screen.findByRole('dialog', { name: '공유 링크 만들기' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('article', { name: 'udp.txt' })).toBeInTheDocument();
  });
});

describe('공유로 연 화면 (로그인 없이)', () => {
  it('링크가 있는 누구나: 누가 무엇을 공유했는지 보인다', async () => {
    const { api } = await setup();
    const cat = (await api.categories())[0]!;
    const s = await api.shares.create({ scope: 'category', targetId: cat.id, access: 'link', expires: '30d' });
    await api.logout();
    render(<App container={tc(api)} memory={[s.path]} locale="ko" />);
    expect(await screen.findByRole('heading', { name: '네트워크' })).toBeInTheDocument();
    expect(screen.getByText(/오도윤 님이 공유했어요/u)).toBeInTheDocument();
    expect(screen.getByText('읽기 전용')).toBeInTheDocument();
  });
  it('회원 전용이면 로그인하러 가는 버튼 (돌아올 주소를 붙여서)', async () => {
    const { api, id } = await setup();
    const s = await api.shares.create({ scope: 'item', targetId: id, access: 'members', emails: ['mina@hoseo.ac.kr'], expires: '7d' });
    await api.logout();
    render(<App container={tc(api)} memory={[s.path]} locale="ko" />);
    expect(await screen.findByRole('heading', { name: '로그인이 필요한 공유예요' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '로그인' })).toHaveAttribute('href', `/login?next=${encodeURIComponent(s.path)}`);
  });
  it('로그인한 뒤 next 주소로 돌아간다 (다른 사이트 주소는 무시)', async () => {
    const { api, id } = await setup();
    const s = await api.shares.create({ scope: 'item', targetId: id, access: 'members', emails: ['mina@hoseo.ac.kr'], expires: '7d' });
    await api.logout();
    render(<App container={tc(api)} memory={[`/login?next=${encodeURIComponent(s.path)}`]} locale="ko" />);
    await userEvent.type(await screen.findByLabelText('이메일'), 'mina@hoseo.ac.kr');
    await userEvent.type(screen.getByLabelText('비밀번호'), 'password2');
    await userEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByRole('heading', { name: 'udp.txt' })).toBeInTheDocument();
    cleanup();
    await api.logout();
    render(<App container={tc(api)} memory={['/login?next=//evil.example/x']} locale="ko" />);
    await userEvent.type(await screen.findByLabelText('이메일'), 'mina@hoseo.ac.kr');
    await userEvent.type(screen.getByLabelText('비밀번호'), 'password2');
    await userEvent.click(screen.getByRole('button', { name: '로그인' }));
    // 바깥 주소로 가지 않고 앱 첫 화면으로
    expect((await screen.findAllByRole('navigation', { name: '주 메뉴' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('heading', { name: 'udp.txt' })).toBeNull();
  });
  it('없는 링크·회수된 링크는 알려 준다', async () => {
    const { api } = await setup();
    await api.logout();
    render(<App container={tc(api)} memory={['/s/AAAAAAAAAAAAAAAAAAAAAA']} locale="ko" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('찾을 수 없어요.');
    expect(screen.getByText('공유한 사람에게 새 링크를 받아 주세요.')).toBeInTheDocument();
  });
});

describe('공유 범위 안에서 읽기·검색 (OpenShare)', () => {
  async function shared(scope: 'category' | 'item') {
    const { api, id } = await setup();
    const out = await api.items.create({ meta: { fileName: 'diary.txt', mime: 'text/plain', size: 1, sha256: 'f'.repeat(64), kind: 'text', textLength: 9 }, chunks: [{ text: '일기 UDP 공부 싫다' }], storeOriginal: false });
    const cat = (await api.categories())[0]!;
    const s = await api.shares.create({ scope, targetId: scope === 'category' ? cat.id : id, access: 'link', expires: '7d' });
    await api.logout();
    return { api, id, outId: out.item.id, path: s.path };
  }
  it('카테고리 공유: 범위 안 자료만 보이고, 찾으면 근거와 함께, 누르면 그 위치로', async () => {
    const { api, path } = await shared('category');
    render(<App container={tc(api)} memory={[path]} locale="ko" />);
    expect(await screen.findByRole('link', { name: 'udp.txt' })).toBeInTheDocument();
    expect(screen.queryByText('diary.txt')).toBeNull();
    await userEvent.type(screen.getByLabelText('공유된 자료에서 찾기'), 'UDP{Enter}');
    expect(await screen.findByText('1개 찾았어요.')).toBeInTheDocument();
    expect(screen.queryByText('diary.txt')).toBeNull();
    // 찾은 낱말에 형광펜이 칠해져 이름이 나뉜다
    await userEvent.click(screen.getByRole('link', { name: /udp/u }));
    expect(await screen.findByRole('heading', { name: 'udp.txt', level: 1 })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.focus-chunk')).toHaveTextContent('UDP 소켓 정리'));
    // 메모·편집 같은 주인 기능은 없다
    expect(screen.queryByRole('button', { name: '공유' })).toBeNull();
    expect(screen.queryByRole('button', { name: /저장/u })).toBeNull();
  });
  it('항목 공유: 목록 없이 바로 그 항목', async () => {
    const { api, path } = await shared('item');
    render(<App container={tc(api)} memory={[path]} locale="ko" />);
    expect(await screen.findByRole('heading', { name: 'udp.txt', level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/오도윤 님이 공유했어요/u)).toBeInTheDocument();
  });
  it('범위 밖 항목 주소를 직접 열어도 찾을 수 없다', async () => {
    const { api, path, outId } = await shared('category');
    render(<App container={tc(api)} memory={[`${path}/items/${outId}`]} locale="ko" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('찾을 수 없어요.');
    expect(screen.queryByText('일기 UDP 공부 싫다')).toBeNull();
  });
});

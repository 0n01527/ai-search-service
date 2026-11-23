// @vitest-environment jsdom
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('계정 관리 (FR-37)', () => {
  it('비밀번호 바꾸기: 틀리면 그 자리에서 알려 주고, 맞으면 새 비밀번호로 로그인된다', async () => {
    const api = mockApiClient({ signedIn: true });
    render(<App container={tc(api)} memory={['/settings']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: '비밀번호 바꾸기' }));
    const form = screen.getByRole('form', { name: '비밀번호 바꾸기' });
    const save = within(form).getByRole('button', { name: '바꾸기' });
    await userEvent.type(within(form).getByLabelText('지금 비밀번호'), 'wrong-one');
    await userEvent.type(within(form).getByLabelText('새 비밀번호'), 'password9');
    await userEvent.type(within(form).getByLabelText('새 비밀번호 한 번 더'), 'password8');
    expect(within(form).getByText('새 비밀번호가 서로 달라요.')).toBeInTheDocument();
    expect(save).toBeDisabled();
    await userEvent.type(within(form).getByLabelText('새 비밀번호 한 번 더'), '{Backspace}9');
    await userEvent.click(save);
    expect(await within(form).findByRole('alert')).toHaveTextContent('지금 비밀번호가 맞지 않아요.');
    // 403이라 로그아웃되지 않는다
    expect(await api.me()).not.toBeNull();
    await userEvent.clear(within(form).getByLabelText('지금 비밀번호'));
    await userEvent.type(within(form).getByLabelText('지금 비밀번호'), 'password1');
    await userEvent.click(save);
    expect(await screen.findByText('비밀번호를 바꿨어요. 다른 기기의 로그인은 끊었어요.')).toBeInTheDocument();
    await api.logout();
    await expect(api.login('doyun@hoseo.ac.kr', 'password1')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(await api.login('doyun@hoseo.ac.kr', 'password9')).toMatchObject({ role: 'owner' });
  });

  it('회원 탈퇴: 이메일을 그대로 적어야 버튼이 켜지고, 지우면 로그인 화면으로 가고 다시 로그인할 수 없다', async () => {
    const api = mockApiClient({ signedIn: false, processMs: 0 });
    await api.signup({ code: 'HOSEO-7K2F', email: 'mina@ex.com', password: 'password2', displayName: '민아', locale: 'ko' });
    await api.items.create({ meta: { fileName: 'mina.txt', mime: 'text/plain', size: 1, sha256: 'e'.repeat(64), kind: 'text', textLength: 2 }, chunks: [{ text: '민아' }], storeOriginal: false });
    render(<App container={tc(api)} memory={['/settings']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: '탈퇴하기' }));
    const dlg = screen.getByRole('dialog', { name: '탈퇴하고 모든 자료 지우기' });
    expect(within(dlg).getByText('되돌릴 수 없어요. 필요한 자료는 먼저 내려받아 두세요.')).toBeInTheDocument();
    const go = within(dlg).getByRole('button', { name: '영구 삭제' });
    await userEvent.type(within(dlg).getByLabelText('비밀번호'), 'nope-nope');
    await userEvent.type(within(dlg).getByLabelText(/이메일 mina@ex.com을 그대로/u), 'mina@ex.co');
    expect(go).toBeDisabled();
    await userEvent.type(within(dlg).getByLabelText(/이메일 mina@ex.com을 그대로/u), 'm');
    await userEvent.click(go);
    expect(await within(dlg).findByRole('alert')).toHaveTextContent('지금 비밀번호가 맞지 않아요.');
    await userEvent.clear(within(dlg).getByLabelText('비밀번호'));
    await userEvent.type(within(dlg).getByLabelText('비밀번호'), 'password2');
    await userEvent.click(go);
    expect(await screen.findByText('탈퇴했어요. 모든 자료를 지웠어요.')).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: '로그인' })).toBeInTheDocument();
    await expect(api.login('mina@ex.com', 'password2')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(api._items).toHaveLength(0);
  });

  it('소유자에게는 탈퇴 버튼 대신 이유가 보인다', async () => {
    render(<App container={tc(mockApiClient({ signedIn: true }))} memory={['/settings']} locale="ko" />);
    expect(await screen.findByText(/소유자 계정은 탈퇴할 수 없어요/u)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '탈퇴하기' })).toBeNull();
  });
});

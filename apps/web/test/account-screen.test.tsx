// @vitest-environment jsdom
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('계정 관리 (비밀번호)', () => {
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


});

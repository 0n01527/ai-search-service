// @vitest-environment jsdom
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('관리자 화면', () => {
  it('초대 코드를 만들면 모달에 코드와 가입 링크가 보인다', async () => {
    render(<App container={tc(mockApiClient({ signedIn: true }))} memory={['/settings']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: '초대 코드 만들기' }));
    const dialog = await screen.findByRole('dialog', { name: '초대 코드를 만들었어요' });
    const code = (within(dialog).getByLabelText('초대 코드') as HTMLInputElement).value;
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/u);
    expect((within(dialog).getByLabelText('가입 링크') as HTMLInputElement).value).toContain(`/login?invite=${code}`);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findAllByText(code)).not.toHaveLength(0);
  });
  it('회원을 정지하면 상태가 바뀐다', async () => {
    const api = mockApiClient({ signedIn: true });
    await api.logout();
    await api.signup({ code: 'HOSEO-7K2F', email: 'm@ex.com', password: 'password2', displayName: '친구' });
    await api.logout();
    await api.login('doyun@hoseo.ac.kr', 'password1');
    render(<App container={tc(api)} memory={['/settings']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: '정지' }));
    expect(await screen.findByText('정지됨')).toBeInTheDocument();
    await expect(api.login('m@ex.com', 'password2')).rejects.toMatchObject({ code: 'ACCOUNT_SUSPENDED' });
  });
  it('회원에게는 관리자 상자가 안 보인다', async () => {
    const api = mockApiClient();
    await api.signup({ code: 'HOSEO-7K2F', email: 'm@ex.com', password: 'password2', displayName: '친구' });
    render(<App container={tc(api)} memory={['/settings']} locale="ko" />);
    expect(await screen.findByText('내 계정')).toBeInTheDocument();
    expect(screen.queryByText('회원 · 초대 코드')).toBeNull();
  });
});

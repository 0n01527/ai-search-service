// @vitest-environment jsdom
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('로그인·초대 가입 화면 (MockApiClient)', () => {
  it('로그인하지 않으면 로그인 화면으로 보낸다', async () => {
    render(<App container={tc(mockApiClient())} memory={['/library']} locale="ko" />);
    expect(await screen.findByRole('tab', { name: '로그인' })).toHaveAttribute('aria-selected', 'true');
  });
  it('틀린 비밀번호는 카탈로그 문장으로 알려준다', async () => {
    render(<App container={tc(mockApiClient())} memory={['/login']} locale="ko" />);
    await userEvent.type(await screen.findByLabelText('이메일'), 'doyun@hoseo.ac.kr');
    await userEvent.type(screen.getByLabelText('비밀번호'), 'wrongpass');
    await userEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('이메일이나 비밀번호가 맞지 않아요.');
  });
  it('로그인하면 셸과 사용자 카드가 나오고, 로그아웃하면 돌아간다', async () => {
    render(<App container={tc(mockApiClient())} memory={['/login']} locale="ko" />);
    await userEvent.type(await screen.findByLabelText('이메일'), 'doyun@hoseo.ac.kr');
    await userEvent.type(screen.getByLabelText('비밀번호'), 'password1');
    await userEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByText('오도윤')).toBeInTheDocument();
    expect(screen.getByText('관리자')).toBeInTheDocument();
    await userEvent.click(screen.getAllByTitle('로그아웃')[0]!);
    expect(await screen.findByRole('tab', { name: '초대 코드로 가입' })).toBeInTheDocument();
  });
  it('초대 코드로 가입하면 환영 화면으로 가고, 쓴 코드는 다시 못 쓴다', async () => {
    const api = mockApiClient();
    render(<App container={tc(api)} memory={['/login']} locale="ko" />);
    await userEvent.click(await screen.findByRole('tab', { name: '초대 코드로 가입' }));
    await userEvent.type(screen.getByLabelText('초대 코드'), 'hoseo-7k2f');
    await userEvent.type(screen.getByLabelText('이메일'), 'friend@ex.com');
    await userEvent.type(screen.getByLabelText('비밀번호'), 'password2');
    await userEvent.click(screen.getByRole('button', { name: '가입하고 시작하기' }));
    await waitFor(() => expect(api.users).toHaveLength(2));
    expect(await screen.findByText('회원')).toBeInTheDocument();
    await expect(api.signup({ code: 'HOSEO-7K2F', email: 'x@ex.com', password: 'password3' })).rejects.toMatchObject({ code: 'INVITE_USED' });
  });
  it('영어로 바꾸면 문구와 <html lang>이 바뀐다', async () => {
    render(<App container={tc(mockApiClient())} memory={['/login']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: 'English' }));
    expect(await screen.findByRole('tab', { name: 'Log in' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
  });
});

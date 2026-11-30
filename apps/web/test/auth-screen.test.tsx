// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('로그인 화면 (MockApiClient) — 계정 하나, 가입 없음', () => {
  it('로그인하지 않으면 첫 화면(도토리를 누르면 로그인)으로 보낸다', async () => {
    render(<App container={tc(mockApiClient())} memory={['/library']} locale="ko" />);
    expect(await screen.findByRole('button', { name: '도토리를 눌러 로그인하기' })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByLabelText('초대 코드')).toBeNull();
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
    expect(screen.getByText('내 계정')).toBeInTheDocument();
    await userEvent.click(screen.getAllByTitle('로그아웃')[0]!);
    expect(await screen.findByRole('button', { name: '도토리를 눌러 로그인하기' })).toBeInTheDocument();
  });
  it('영어로 바꾸면 문구와 <html lang>이 바뀐다', async () => {
    render(<App container={tc(mockApiClient())} memory={['/login']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: 'English' }));
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
  });
});

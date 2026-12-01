// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('첫 화면 (가을 숲의 도큐리) → 도토리 → 로그인 → 폴더로 폴짝 → 홈', () => {
  it('로그인하지 않고 들어오면 첫 화면을 보여 준다: 이름·한 줄 소개·도토리 버튼', async () => {
    render(<App container={tc(mockApiClient())} memory={['/']} locale="ko" />);
    expect(await screen.findByRole('heading', { level: 1, name: '잡도리' })).toBeInTheDocument();
    expect(screen.getByText('취업은 잡도리, 자료는 도큐리')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '도토리를 눌러 로그인하기' })).toBeInTheDocument();
    expect(screen.getByText('도토리를 눌러 시작해요!')).toBeInTheDocument();
  });
  it('도토리를 누르면 로그인 화면으로 간다 (위쪽 로그인 링크도 같은 곳)', async () => {
    render(<App container={tc(mockApiClient())} memory={['/welcome']} locale="ko" />);
    expect(await screen.findByRole('link', { name: '로그인' })).toHaveAttribute('href', '/login');
    await userEvent.click(screen.getByRole('button', { name: '도토리를 눌러 로그인하기' }));
    expect(await screen.findByLabelText('이메일')).toBeInTheDocument();
  });
  it('그림은 꾸밈이라 화면 읽기에서 숨긴다', async () => {
    render(<App container={tc(mockApiClient())} memory={['/welcome']} locale="ko" />);
    await screen.findByRole('button', { name: '도토리를 눌러 로그인하기' });
    const scene = document.querySelector('.ld-scene')!;
    expect(scene.getAttribute('aria-hidden')).toBe('true');
    expect(document.querySelector('.ld-dk img')).toHaveAttribute('alt', '');
  });
  it('로그인했어도 첫 화면을 보여 주고, 도토리를 누르면 홈으로', async () => {
    render(<App container={tc(mockApiClient({ signedIn: true, processMs: 0 }))} memory={['/welcome']} locale="ko" />);
    expect(await screen.findByRole('link', { name: '들어가기' })).toHaveAttribute('href', '/');
    await userEvent.click(document.querySelector('.ld-acorn') as HTMLElement);
    expect(await screen.findByText('자료 주세요!', {}, { timeout: 3000 })).toBeInTheDocument();
  });
  it('로그인하면 홈, 로그아웃하면 첫 화면으로 돌아간다', async () => {
    render(<App container={tc(mockApiClient())} memory={['/login']} locale="ko" />);
    await userEvent.type(await screen.findByLabelText('이메일'), 'doyun@hoseo.ac.kr');
    await userEvent.type(screen.getByLabelText('비밀번호'), 'password1');
    await userEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(await screen.findByText('오도윤')).toBeInTheDocument();
    await userEvent.click(screen.getAllByTitle('로그아웃')[0]!);
    expect(await screen.findByRole('button', { name: '도토리를 눌러 로그인하기' })).toBeInTheDocument();
  });
  it('영어 화면', async () => {
    render(<App container={tc(mockApiClient())} memory={['/welcome']} locale="en" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Jobdori' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Press the acorn to log in' })).toBeInTheDocument();
  });
});

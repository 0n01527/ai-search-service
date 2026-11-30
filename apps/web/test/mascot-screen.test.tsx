// @vitest-environment jsdom
/** 마스코트 도큐리: 표정(평소·올릴 때·완료·오류)이 화면 상태를 따라가고, 뜻은 언제나 글로도 전한다 */
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);
const mood = (el: Element | null) => el?.closest('.dokuri')?.getAttribute('data-mood');

describe('도큐리', () => {
  it('홈 드롭 카드: 평소 → 파일을 넣으면 다 정리했어요 (말풍선 글과 표정이 같이)', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    render(<App container={tc(api)} memory={['/']} locale="ko" />);
    const idle = await screen.findByText('자료를 주면 도큐리가 정리해요');
    expect(mood(idle)).toBe('idle');
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [new File(['UDP 소켓은 경계가 있다'], 'udp.txt', { type: 'text/plain' })] } });
    const done = await screen.findByText('다 정리했어요!', {}, { timeout: 8000 });
    expect(mood(done)).toBe('done');
  });
  it('빈 화면에는 평소 표정, 없는 자료(오류)에는 오류 표정. 그림은 화면 읽기에서 숨긴다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    render(<App container={tc(api)} memory={['/trash']} locale="ko" />);
    await waitFor(() => expect(document.querySelector('.empty .dokuri')).not.toBeNull());
    expect(document.querySelector('.empty .dokuri')!.getAttribute('data-mood')).toBe('idle');
    expect(document.querySelector('.empty .dokuri img')).toHaveAttribute('alt', '');
    cleanup();
    render(<App container={tc(api)} memory={['/items/nope']} locale="ko" />);
    const alert = await screen.findByRole('alert');
    expect(alert.querySelector('.dokuri')!.getAttribute('data-mood')).toBe('error');
  });
  it('로그인 화면에서 인사한다', async () => {
    render(<App container={tc(mockApiClient({ signedIn: false }))} memory={['/login']} locale="ko" />);
    expect(await screen.findByText('안녕하세요, 도큐리예요!')).toBeInTheDocument();
  });
});

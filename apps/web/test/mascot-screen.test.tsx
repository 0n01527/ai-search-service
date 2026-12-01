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
    const idle = await screen.findByText('자료 주세요!');
    expect(mood(idle)).toBe('idle');
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [new File(['UDP 소켓은 경계가 있다'], 'udp.txt', { type: 'text/plain' })] } });
    // 드롭 카드와 휴대폰용 상태 줄 둘 다 같은 표정 (화면 폭에 따라 하나만 보인다)
    const done = await screen.findAllByText('다 정리했어요!', {}, { timeout: 8000 });
    expect(done.map(mood)).toEqual(['done', 'done']);
    // 드롭 카드 안에서 무엇을 넣었는지 바로 보인다
    expect(screen.getByText('자료 1개를 넣었어요')).toBeInTheDocument();
    expect(screen.getAllByText('udp.txt').length).toBeGreaterThan(0);
    // 끝난 뒤 잠깐만 보이고 평소 표정으로 돌아간다 (계속 떠 있으면 어색하다)
    await waitFor(() => expect(screen.queryByText('다 정리했어요!')).toBeNull(), { timeout: 6000 });
    expect(mood(screen.getByText('자료 주세요!'))).toBe('idle');
  }, 20000);
  it('로고를 누르면 찾기 처음 화면으로 간다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    render(<App container={tc(api)} memory={['/storage']} locale="ko" />);
    const logos = await screen.findAllByRole('link', { name: '잡도리 처음 화면(찾기)으로' });
    expect(logos.length).toBeGreaterThan(0);
    fireEvent.click(logos[0]!);
    expect(await screen.findByText('자료 주세요!')).toBeInTheDocument();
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
  it('없는 주소는 "곧 채워져요"가 아니라 없는 화면이라고 말하고 홈으로 돌려보낸다. 옛 /welcome은 홈으로', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    render(<App container={tc(api)} memory={['/nowhere']} locale="ko" />);
    const box = await screen.findByRole('alert');
    expect(box).toHaveTextContent('주소가 바뀌었거나 없는 화면이에요.');
    expect(box.querySelector('.dokuri')!.getAttribute('data-mood')).toBe('error');
    expect(screen.getByRole('link', { name: '처음으로' })).toHaveAttribute('href', '/');
    cleanup();
    render(<App container={tc(api)} memory={['/welcome']} locale="ko" />);
    expect(await screen.findByText('자료 주세요!')).toBeInTheDocument();
  });
  it('로그인 화면에서 인사한다', async () => {
    render(<App container={tc(mockApiClient({ signedIn: false }))} memory={['/login']} locale="ko" />);
    expect(await screen.findByText('안녕하세요, 도큐리예요!')).toBeInTheDocument();
  });
  it('홈 취업 준비 요약: 불러오는 동안 "0장"·"공고를 넣어 보세요" 같은 틀린 숫자를 보이지 않는다 (느린 노트북에서 보였음)', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    const never = () => new Promise<never>(() => {});
    api.career.experiences = never; api.career.postings = never;
    render(<App container={tc(api)} memory={['/']} locale="ko" />);
    const strip = await waitFor(() => { const el = document.querySelector('.career-strip'); if (!el) throw new Error('no strip'); return el as HTMLElement; });
    expect(strip).not.toHaveTextContent('0장');
    expect(strip).not.toHaveTextContent('공고를 넣어 마감을 챙기세요');
    expect(strip).not.toHaveTextContent('0 / 0곳');
    expect(strip).toHaveTextContent('…');
  });
});

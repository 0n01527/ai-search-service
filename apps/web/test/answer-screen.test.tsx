// @vitest-environment jsdom
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

async function seed(member = false) {
  const api = mockApiClient({ signedIn: true, processMs: 0 });
  if (member) {
    await api.logout();
    await api.signup({ code: 'HOSEO-7K2F', email: 'mina@hoseo.ac.kr', password: 'password2', displayName: '민아' });
  }
  const mk = (n: string, text: string) => api.items.create({ meta: { fileName: n, mime: 'text/plain', size: 1, sha256: n.padEnd(64, '0'), kind: 'text', textLength: text.length }, chunks: [{ text, locator: { page: 2 } }], storeOriginal: false });
  await mk('udp.txt', 'UDP 소켓은 데이터 경계가 있다. sendto 세 번은 recvfrom 세 번.');
  await mk('tcp.txt', 'TCP 소켓은 스트림이라 경계가 없다.');
  return api;
}

describe('요약 답변 화면 (FR-20)', () => {
  it('질문 모드("정리해줘")면 결과와 함께 요약이 뜨고, 근거 번호를 누르면 그 결과 카드로 간다', async () => {
    const api = await seed();
    render(<App container={tc(api)} memory={[`/search?q=${encodeURIComponent('소켓 경계 정리해줘')}`]} locale="ko" />);
    const panel = await screen.findByRole('region', { name: '찾은 자료로 만든 요약' });
    // 소유자는 구독 러너를 기다린다
    expect(await within(panel).findByText('구독 AI가 정리하는 중이에요')).toBeInTheDocument();
    // 기다리는 동안 "처리:" 줄에 <b> 같은 태그가 글자로 보이지 않는다 (실제 브라우저 점검에서 나옴)
    expect(panel.textContent).not.toMatch(/<\/?b>/u);
    const cite = await within(panel).findByRole('button', { name: /^근거 1:/u }, { timeout: 6000 });
    expect(within(panel).getByText(/Claude 구독/u)).toBeInTheDocument();
    await userEvent.click(cite);
    const card = document.getElementById(`result-${(await api.items.list()).items.find((i) => cite.getAttribute('title') === i.title)!.id}`)!;
    expect(card).toHaveFocus();
    expect(card).toHaveClass('flash');
  }, 15_000);
  it('그냥 검색이면 버튼을 눌러야 요약하고, 같은 질문은 저장된 답변을 다시 쓴다', async () => {
    const api = await seed(true);
    render(<App container={tc(api)} memory={['/search?q=소켓']} locale="ko" />);
    await screen.findByText('2건 찾았어요');
    expect(screen.queryByRole('region', { name: '찾은 자료로 만든 요약' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: '찾은 자료로 요약해줘' }));
    const panel = await screen.findByRole('region', { name: '찾은 자료로 만든 요약' });
    // 회원은 무료 AI로 바로
    expect(await within(panel).findByText(/규칙 \(내 PC 안\)/u)).toBeInTheDocument();
    cleanup();
    render(<App container={tc(api)} memory={['/search?q=소켓']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: '찾은 자료로 요약해줘' }));
    expect(await screen.findByText(/저장된 답변 재사용/u)).toBeInTheDocument();
  });
  it('근거가 없으면 그렇다고 알려 준다 (영어)', async () => {
    const api = await seed();
    await api.patchMe({ locale: 'en' });
    render(<App container={tc(api)} memory={[`/search?q=${encodeURIComponent('summarize quantum physics')}`]} locale="en" />);
    expect(await screen.findByText(/No results|Nothing/u)).toBeInTheDocument();
  });
});

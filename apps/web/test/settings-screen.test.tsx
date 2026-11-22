// @vitest-environment jsdom
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('AI 처리 방식과 대기열 (FR-30)', () => {
  it('소유자는 구독·무료 AI·끄기 중에서 고르고, 바꾸면 저장된다', async () => {
    const api = mockApiClient({ signedIn: true });
    render(<App container={tc(api)} memory={['/settings']} locale="ko" />);
    expect(await screen.findByText('이번 달 추가 비용. Claude Pro 구독과 Cloudflare 무료 한도만 써요.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Claude 구독/u)).toBeChecked();
    await userEvent.click(screen.getByLabelText(/AI 끄기/u));
    await waitFor(async () => expect((await api.usage()).aiMode).toBe('off'));
    expect(await screen.findByText('처리 방식을 바꿨어요. 새로 넣는 자료부터 적용돼요.')).toBeInTheDocument();
  });
  it('레일에 저장 공간 게이지와 추가 비용 0원', async () => {
    render(<App container={tc(mockApiClient({ signedIn: true }))} memory={['/']} locale="ko" />);
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText(/AI 추가 비용 0원/u)).toBeInTheDocument();
    expect(screen.getByText('0원')).toBeInTheDocument();
  });
});

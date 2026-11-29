// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);

describe('설정 (FR-30)', () => {
  it('레일에 저장 공간 게이지와 추가 비용 0원', async () => {
    render(<App container={tc(mockApiClient({ signedIn: true }))} memory={['/']} locale="ko" />);
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText(/AI 추가 비용 0원/u)).toBeInTheDocument();
    expect(screen.getByText('0원')).toBeInTheDocument();
  });
});

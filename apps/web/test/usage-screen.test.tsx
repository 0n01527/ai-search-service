// @vitest-environment jsdom
import { render, screen, cleanup, within } from '@testing-library/react';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);
const meta = (sha: string, name: string) => ({ fileName: name, mime: 'text/plain', size: 2 * 1048576, sha256: sha.repeat(64), kind: 'text' as const, textLength: 9 });

describe('사용량 대시보드 (FR-29·34)', () => {
  it('설정의 막대·통계 표 숫자가 호출 기록 합계와 같다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    // 저장 2건(분류 900/120 + 임베딩 40 토큰씩), 같은 파일 다시 1번
    await api.items.create({ meta: meta('a', 'udp.txt'), chunks: [{ text: 'UDP 소켓은 경계가 있다' }], storeOriginal: false });
    await api.items.create({ meta: meta('b', 'tcp.txt'), chunks: [{ text: 'TCP 소켓은 스트림이다' }], storeOriginal: false });
    await api.items.create({ meta: meta('a', 'udp-again.txt'), chunks: [{ text: 'UDP 소켓은 경계가 있다' }], storeOriginal: false });
    // 검색 2번 + 답변 2번(안에서 검색 1번씩, 두 번째는 저장해 둔 답)
    await api.search({ q: '소켓' });
    await api.search({ q: 'UDP' });
    await api.answer({ q: 'UDP 소켓 경계', prefer: 'workers-ai' });
    expect(await api.answer({ q: 'UDP 소켓 경계', prefer: 'workers-ai' })).toMatchObject({ cached: true });

    render(<App container={tc(api)} memory={['/settings']} locale="ko" />);
    const box = await screen.findByRole('region', { name: 'AI 사용량 (최근 7일)' });
    const row = async (name: string) => (await within(box).findByRole('rowheader', { name })).closest('tr')!;
    expect(within(await row('저장 1건당 평균')).getByText('AI 호출 2번 · 토큰 1,060')).toBeInTheDocument();
    expect(within(await row('검색 1건당 LLM 호출')).getByText('0번')).toBeInTheDocument();
    expect(within(await row('같은 파일 다시 저장 (AI 안 씀)')).getByText('1번')).toBeInTheDocument();
    expect(within(await row('저장해 둔 답으로 바로 답함')).getByText('1번')).toBeInTheDocument();
    expect(within(await row('모두 합해서')).getByText('5번 · 입력 3,120 / 출력 420 토큰')).toBeInTheDocument();
    expect(within(await row('추가 비용')).getByText('0원')).toBeInTheDocument();

    // 7일 막대: 오늘만 차 있고 엿새는 0, 막대마다 키보드로 읽을 수 있는 설명
    const bars = within(box).getAllByRole('listitem');
    expect(bars).toHaveLength(7);
    expect(bars[6]).toHaveAccessibleName(/AI 호출 5번, 토큰 3,540, 저장 2건, 검색 4번$/u);
    expect(bars.slice(0, 6).every((b) => /AI 호출 0번/u.test(b.getAttribute('aria-label')!))).toBe(true);

    // 공급자별: 소유자 분류 2번은 구독, 임베딩 2 + 답변 1은 Workers AI
    const prov = within(box).getByRole('table', { name: '어디서 처리했나' });
    const calls = (name: string) => within(prov).getByRole('rowheader', { name }).closest('tr')!.querySelectorAll('td')[0]!.textContent;
    expect([calls('Claude 구독 (노트북)'), calls('Cloudflare 무료 AI')]).toEqual(['2', '3']);

    // 서버 계산과 화면이 같은 출처: 보고서 합계 = 기록 합계
    const r = await api.usageReport(7);
    expect(r.days.reduce((s, d) => s + d.calls, 0)).toBe(r.totals.calls);
    expect(r.providers.reduce((s, p) => s + p.calls, 0)).toBe(r.totals.calls);
  });
  it('관리자 회원 표에 자료 수·저장 공간·오늘 AI가 나온다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    await api.items.create({ meta: meta('c', 'net.txt'), chunks: [{ text: '네트워크' }], storeOriginal: false });
    render(<App container={tc(api)} memory={['/settings']} locale="ko" />);
    const tr = (await screen.findAllByText('오도윤', { selector: 'td > b' }))[0]!.closest('tr')!;
    expect(within(tr).getByText('2 / 600MB')).toBeInTheDocument();
    expect(within(tr).getAllByText('1')).toHaveLength(2);
  });
});

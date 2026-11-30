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
    // 맨 위 한 줄: 몇 번 맡겼고 돈은 0원
    expect(await within(box).findByText('최근 7일 동안 AI에게 일을 5번 맡겼어요. 추가로 낸 돈은 0원이에요.')).toBeInTheDocument();

    // 카드 세 장: Claude 2번(분류) / 내 PC 3번(임베딩 2 + 규칙 답변 1) / AI 없이 끝낸 일 = 검색 4 + 같은 파일 1 + 저장해 둔 답 1
    const tile = (name: string) => within(box).getByRole('group', { name });
    expect(within(tile('Claude가 한 일')).getByText('2번')).toBeInTheDocument();
    expect(within(tile('내 PC가 직접 한 일')).getByText('3번')).toBeInTheDocument();
    expect(within(tile('AI 없이 바로 끝낸 일')).getByText('6번')).toBeInTheDocument();
    expect(within(tile('AI 없이 바로 끝낸 일')).getByText('검색 4번 · 같은 파일 1번 · 저장해 둔 답 1번')).toBeInTheDocument();

    // 무엇에 썼나: 쉬운 이름 + 설명, 많이 쓴 순서
    const uses = within(within(box).getByRole('list', { name: '무엇에 썼나' })).getAllByRole('listitem');
    expect(uses.map((li) => li.querySelector('.uu-name')!.textContent)).toEqual(['자료 정리', '의미 검색 준비', '질문에 답하기']);
    expect(uses[0]).toHaveTextContent('제목·요약·분류·태그 붙이기');
    expect(uses[0]).toHaveTextContent('2번');

    // 어려운 숫자는 접어 둔다: 토큰 설명이 같이 있다
    const more = within(box).getByText('숫자 자세히 보기').closest('details')!;
    expect(more).not.toHaveAttribute('open');
    expect(within(more).getByText(/토큰은 AI가 글을 읽고 쓸 때 세는 글자 조각/u)).toBeInTheDocument();
    const row = (name: string) => within(more).getByRole('rowheader', { name }).closest('tr')!;
    expect(within(row('자료 1건 저장할 때 평균')).getByText('AI 2번 · 토큰 1,060')).toBeInTheDocument();
    expect(within(row('검색 1번에 AI를 부른 횟수')).getByText('0번')).toBeInTheDocument();
    expect(within(row('모두 합해서')).getByText('5번 · 읽은 토큰 3,120 / 쓴 토큰 420')).toBeInTheDocument();

    // 7일 막대: 오늘만 차 있고 엿새는 0, 막대마다 키보드로 읽을 수 있는 설명
    const bars = within(box.querySelector('.uc-bars') as HTMLElement).getAllByRole('listitem');
    expect(bars).toHaveLength(7);
    expect(bars[6]).toHaveAccessibleName(/AI 5번 · 자료 저장 2건 · 검색 4번$/u);
    expect(bars.slice(0, 6).every((b) => /AI 0번/u.test(b.getAttribute('aria-label')!))).toBe(true);

    // 처리한 곳: Claude 2번, 내 PC 3번
    const prov = within(more).getByRole('table', { name: '어디서 처리했나' });
    const calls = (name: string) => within(prov).getByRole('rowheader', { name }).closest('tr')!.querySelectorAll('td')[0]!.textContent;
    expect([calls('Claude (내 구독)'), calls('내 PC (의미 검색 준비·규칙)')]).toEqual(['2', '3']);

    // 서버 계산과 화면이 같은 출처: 보고서 합계 = 기록 합계
    const r = await api.usageReport(7);
    expect(r.days.reduce((s, d) => s + d.calls, 0)).toBe(r.totals.calls);
    expect(r.providers.reduce((s, p) => s + p.calls, 0)).toBe(r.totals.calls);
  });

});

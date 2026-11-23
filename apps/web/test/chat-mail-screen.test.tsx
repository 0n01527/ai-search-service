// @vitest-environment jsdom
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { tc } from './helpers';

afterEach(cleanup);
const KAKAO = `네트워크 스터디 님과 카카오톡 대화
저장한 날짜 : 2026-11-21 09:12:03

2026년 11월 20일 금요일
2026년 11월 20일 오후 3:05, 민아 : 소켓 과제 마감이 언제였죠?
2026년 11월 20일 오후 3:06, 도윤 : 금요일 자정이요
`;

describe('카톡·이메일 수집 (FR-04)', () => {
  it('카톡 대화를 넣으면 대화로 저장되고, 찾으면 "언제·누가"가 근거 위치로 보인다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    render(<App container={tc(api)} memory={['/']} locale="ko" />);
    fireEvent.change(await screen.findByTestId('file-input'), { target: { files: [new File([KAKAO], 'KakaoTalk_20261121.txt', { type: 'text/plain' })] } });
    await waitFor(async () => expect((await api.items.list()).items.map((i) => [i.kind, i.title])).toEqual([['chat', '네트워크 스터디 카카오톡 대화']]));
    cleanup();
    render(<App container={tc(api)} memory={['/search?q=마감']} locale="ko" />);
    expect(await screen.findByText(/2026-11-20 15:05 · 민아, 도윤/u)).toBeInTheDocument();
  });
  it('.eml을 넣으면 메일로, 제목이 항목 이름이 된다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    render(<App container={tc(api)} memory={['/']} locale="ko" />);
    const eml = readFileSync(resolve(process.cwd(), 'packages/extractors/test/fixtures/mail/utf8-multipart.eml'));
    fireEvent.change(await screen.findByTestId('file-input'), { target: { files: [new File([eml], '과제 안내.eml', { type: 'message/rfc822' })] } });
    await waitFor(async () => expect((await api.items.list()).items.map((i) => [i.kind, i.title])).toEqual([['mail', '네트워크 프로그래밍 7주차 과제 안내']]));
    expect((await api.search({ q: '에코 서버' })).results).toHaveLength(1);
  });
});

describe('유튜브 자막 위치 (FR-04, Day 55)', () => {
  it('자막 조각은 "자막 03:12"로 보이고, 상세에서 그 장면부터 연다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    const r = await api.items.create({ meta: { fileName: 'https://youtu.be/dQw4w9WgXcQ', mime: 'video/youtube', size: 1, sha256: 'e'.repeat(64), kind: 'video', title: 'UDP 소켓 강의', sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', textLength: 20 }, chunks: [{ text: '데이터그램은 경계가 있습니다', locator: { time: '03:12' } }], storeOriginal: false });
    render(<App container={tc(api)} memory={['/search?q=데이터그램']} locale="ko" />);
    expect(await screen.findByText(/자막 03:12/u)).toBeInTheDocument();
    cleanup();
    render(<App container={tc(api)} memory={[`/items/${r.item.id}?chunk=${encodeURIComponent(`${r.item.id}:0`)}`]} locale="ko" />);
    const link = await screen.findByRole('link', { name: '03:12 장면 열기' });
    expect(link).toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=192s');
  });
});

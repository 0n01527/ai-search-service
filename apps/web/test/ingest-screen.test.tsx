// @vitest-environment jsdom
/// <reference types="node" />
import { render, screen, cleanup, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { IngestQueue, MAX_WAITING } from '../src/features/ingest/queue';
import { defaultExtractors } from '../src/container';
import { tc } from './helpers';
import { existsSync, readFileSync } from 'node:fs';

afterEach(cleanup);

// jsdom에는 Blob.text·arrayBuffer와 crypto.subtle이 있지만 File은 Blob을 그대로 쓴다
const txt = (name: string, body: string) => new File([body], name, { type: 'text/plain' });

describe('드롭 화면과 처리 중 카드 (FR-01·05)', () => {
  it('파일을 고르면 처리 중 카드가 바로 뜨고, 처리가 끝나면 "저장했어요"', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 50 });
    render(<App container={tc(api)} memory={['/']} locale="ko" />);
    const input = await screen.findByTestId('file-input');
    fireEvent.change(input, { target: { files: [txt('소켓.txt', 'UDP 소켓은 경계가 있다.\n\nTCP는 스트림이다.')] } });
    expect(await screen.findByRole('heading', { name: '소켓.txt' })).toBeInTheDocument();
    await waitFor(async () => expect((await api.items.list()).items).toHaveLength(1));
    await waitFor(() => expect(screen.getByText('저장했어요')).toBeInTheDocument(), { timeout: 8000 });
  }, 15_000);
  it('같은 파일을 또 넣으면 "이미 저장한 파일"', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    render(<App container={tc(api)} memory={['/']} locale="ko" />);
    const input = await screen.findByTestId('file-input');
    fireEvent.change(input, { target: { files: [txt('a.txt', '같은 내용')] } });
    await waitFor(async () => expect((await api.items.list()).items).toHaveLength(1));
    fireEvent.change(input, { target: { files: [txt('b.txt', '같은 내용')] } });
    expect(await screen.findByText('이미 저장한 파일이에요. 기존 항목을 열어요.')).toBeInTheDocument();
    expect((await api.items.list()).items).toHaveLength(1);
  });
  it('링크·글 붙여넣기: 링크 두 줄은 두 항목', async () => {
    const api = mockApiClient({ signedIn: true });
    render(<App container={tc(api)} memory={['/']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: '링크·글 붙여넣기' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('링크·글 붙여넣기'), 'https://a.example/x{enter}https://b.example/y');
    await userEvent.click(within(dialog).getByRole('button', { name: '저장' }));
    await waitFor(async () => expect((await api.items.list()).items.map((i) => i.kind)).toEqual(['url', 'url']));
  });
  it('대기열은 50개까지만 받는다', () => {
    const q = new IngestQueue(mockApiClient({ signedIn: true, delayMs: 10_000 }), defaultExtractors());
    const files = Array.from({ length: MAX_WAITING + 10 }, (_, i) => ({ type: 'text' as const, text: `메모 ${i}` }));
    const r = q.add(files);
    // 동시에 2개가 바로 시작하므로 대기는 50 - 2 + 2
    expect(r.accepted).toBe(MAX_WAITING);
    expect(r.rejected).toBe(10);
  });
});

describe('추가 형식 PPTX·XLSX (FR-03)', () => {
  // 저장소 루트에서도 apps/web에서도 돌 수 있게
  const fixture = (n: string) => [`${process.cwd()}/packages/extractors/test/fixtures/${n}`, `${process.cwd()}/../../packages/extractors/test/fixtures/${n}`].find((p) => existsSync(p))!;
  const fx = (n: string, type: string) => new File([readFileSync(fixture(n))], n, { type });
  it('슬라이드·시트 위치가 붙은 조각으로 저장되고, 검색 근거에 "슬라이드 2"가 보인다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    render(<App container={tc(api)} memory={['/']} locale="ko" />);
    const input = await screen.findByTestId('file-input');
    fireEvent.change(input, { target: { files: [fx('presentation.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'), fx('budget.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')] } });
    await waitFor(async () => expect((await api.items.list()).items).toHaveLength(2), { timeout: 8000 });
    const items = (await api.items.list()).items;
    const ppt = items.find((i) => i.fileName === 'presentation.pptx')!;
    expect(ppt).toMatchObject({ kind: 'ppt', title: '소프트웨어공학 중간 발표' });
    expect((await api.items.chunks(ppt.id)).some((c) => c.locator.slide === 2 && c.text.includes('발표자 노트'))).toBe(true);
    const xls = items.find((i) => i.fileName === 'budget.xlsx')!;
    expect((await api.items.chunks(xls.id)).every((c) => c.locator.sheet)).toBe(true);
    const s = await api.search({ q: '매칭 점수' });
    expect(s.results[0]?.item.fileName).toBe('presentation.pptx');
    expect(s.results[0]?.evidence?.locator).toMatchObject({ slide: 2 });
  }, 15_000);
});

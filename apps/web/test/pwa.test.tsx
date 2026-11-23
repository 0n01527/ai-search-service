// @vitest-environment jsdom
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { sourcesFromShare } from '../src/features/pwa/shared';
import type { SharedInbox } from '../src/features/pwa/shared';
import { tc } from './helpers';

afterEach(cleanup);
const share = (p: Partial<{ title: string; text: string; url: string; files: File[] }>) => ({ title: '', text: '', url: '', files: [], ...p });

describe('안드로이드 공유 받기 (FR-01, Web Share Target)', () => {
  it('공유 내용을 넣을 거리로: 파일·링크(앱이 text에 넣은 링크 포함)·긴 글', () => {
    const f = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
    expect(sourcesFromShare(share({ files: [f] }))).toEqual([{ type: 'file', file: f }]);
    expect(sourcesFromShare(share({ url: 'https://ex.com/a' }))).toEqual([{ type: 'url', url: 'https://ex.com/a' }]);
    // 유튜브·크롬은 "제목 https://…"를 text에 넣는다: 링크만 저장
    expect(sourcesFromShare(share({ title: '강의', text: 'UDP 강의 https://youtu.be/abc).' }))).toEqual([{ type: 'url', url: 'https://youtu.be/abc' }]);
    expect(sourcesFromShare(share({ title: '메모', text: '오늘 회의: 소켓 과제 마감 금요일' }))).toEqual([{ type: 'text', text: '오늘 회의: 소켓 과제 마감 금요일', title: '메모' }]);
    const long = '긴 글 '.repeat(30);
    expect(sourcesFromShare(share({ text: `${long} https://ex.com/b` })).map((s) => s.type)).toEqual(['url', 'text']);
    expect(sourcesFromShare(share({}))).toEqual([]);
  });
  it('/share 화면: 공유받은 파일과 링크를 바로 넣고 홈으로 간다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0 });
    let taken = 0;
    const inbox: SharedInbox = { take: async () => (taken++ ? null : share({ files: [new File(['UDP 소켓 공유 메모'], 'shared.txt', { type: 'text/plain' })], url: 'https://ex.com/lecture' })) };
    render(<App container={{ ...tc(api), sharedInbox: inbox }} memory={['/share']} locale="ko" />);
    expect(await screen.findByText('공유한 2개를 넣었어요. AI가 정리하는 중이에요.')).toBeInTheDocument();
    await waitFor(async () => expect((await api.items.list()).items.map((i) => i.fileName).sort()).toEqual(['https://ex.com/lecture', 'shared.txt'].sort()));
    expect(taken).toBe(1);
  });
  it('서비스 워커가 아직 없던 첫 공유·빈 공유는 이유를 알려 준다', async () => {
    const api = mockApiClient({ signedIn: true });
    render(<App container={{ ...tc(api), sharedInbox: { take: async () => null } }} memory={['/share?error=nosw']} locale="ko" />);
    expect(await screen.findByText(/DropMyInfo를 한 번 연 뒤 다시 공유해 주세요/u)).toBeInTheDocument();
    cleanup();
    render(<App container={{ ...tc(api), sharedInbox: { take: async () => null } }} memory={['/share']} locale="ko" />);
    expect(await screen.findByText(/공유받은 것이 없어요/u)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '직접 추가하기' })).toBeInTheDocument();
  });
  it('매니페스트: 설치 조건(이름·아이콘 192·512·maskable·standalone)과 공유 대상', () => {
    const m = JSON.parse(readFileSync(resolve(process.cwd(), 'apps/web/public/manifest.webmanifest'), 'utf8'));
    expect(m).toMatchObject({ name: 'DropMyInfo', display: 'standalone', start_url: expect.stringMatching(/^\//u), share_target: { action: '/share-target', method: 'POST', enctype: 'multipart/form-data' } });
    const sizes = m.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes}:${i.purpose}`);
    expect(sizes).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']));
    expect(m.share_target.params.files[0].name).toBe('files');
    const sw = readFileSync(resolve(process.cwd(), 'apps/web/public/sw.js'), 'utf8');
    // 개인 자료(API)는 서비스 워커가 캐시하지 않는다
    expect(sw).toMatch(/url\.pathname\.startsWith\('\/api\/'\)/u);
  });
});

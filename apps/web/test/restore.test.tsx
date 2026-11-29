// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { defaultExtractors } from '../src/container';
import { ExportSession } from '../src/features/export/exporter';
import { RestoreError, restoreZip, textChunks } from '../src/features/export/restore';
import { readZip, writeZip } from '../src/features/export/zip';
import { sha256Hex } from '../src/features/ingest/extract';
import { tc } from './helpers';

afterEach(cleanup);
const enc = new TextEncoder();

async function exported() {
  const api = mockApiClient({ signedIn: true, delayMs: 0, processMs: 0 });
  const add = async (name: string, body: string, keep: boolean, cat?: string) => {
    const data = enc.encode(body);
    const r = await api.items.create({ meta: { fileName: name, mime: 'text/plain', size: data.length, sha256: await sha256Hex(data.buffer as ArrayBuffer), kind: 'text', textLength: body.length }, chunks: [{ text: body }], storeOriginal: keep });
    if (keep) await api.items.uploadFile(r.item.id, new Blob([data], { type: 'text/plain' }));
    if (cat) await api.items.update(r.item.id, { newCategory: cat });
    await api.items.update(r.item.id, { tags: ['시험'], memo: `${name} 메모` });
    return r.item.id;
  };
  await add('udp.txt', 'UDP 소켓은 데이터 경계가 있다', true, '네트워크/소켓');
  await add('tcp.txt', 'TCP는 스트림이라 경계가 없다', true, '네트워크/소켓');
  await add('memo.txt', '원본 없이 본문만 남긴 메모', false);
  const r = await new ExportSession(api).run(() => {});
  return { api, zip: r.zip, manifest: r.manifest };
}
const fresh = () => mockApiClient({ signedIn: true, delayMs: 0, processMs: 60_000 });

describe('zip 복원 (FR-31)', () => {
  it('빈 계정에 복원하면 항목·카테고리·태그·메모·요약이 그대로, 다시 넣으면 모두 건너뛴다', async () => {
    const { zip, manifest } = await exported();
    const b = fresh();
    const seen: number[] = [];
    const r1 = await restoreZip({ api: b, extractors: defaultExtractors() }, zip, (p) => seen.push(p.done));
    expect(r1).toEqual({ total: 3, restored: 3, skipped: 0, failed: [] });
    expect(seen.at(-1)).toBe(3);
    const back = await b.exportManifest();
    const pick = (m: typeof back) => m.items.map((i) => ({ title: i.title, category: i.category, tags: i.tags, memo: i.memo, summaryShort: i.summaryShort, hasFile: i.hasFile, sha256: i.sha256 })).sort((x, y) => x.title.localeCompare(y.title));
    expect(pick(back)).toEqual(pick(manifest));
    expect(back.categories.map((c) => c.path)).toEqual(expect.arrayContaining([['네트워크'], ['네트워크', '소켓']]));
    // AI 요약이 이미 있으니 처리 대기 없이 바로 정리됨 (processMs가 커도)
    expect((await b.items.list()).items.every((i) => i.status === 'ready')).toBe(true);
    // 검색: 본문을 다시 뽑아 넣었다
    expect((await b.search({ q: '스트림' })).results.map((h) => h.item.fileName)).toEqual(['tcp.txt']);
    expect((await b.search({ q: '메모' })).results.map((h) => h.item.fileName)).toContain('memo.txt');
    // 원본도 같은 바이트
    const udp = back.items.find((i) => i.fileName === 'udp.txt')!;
    expect(await sha256Hex((await b.items.fileBytes(udp.id)).buffer as ArrayBuffer)).toBe(udp.sha256);

    const r2 = await restoreZip({ api: b, extractors: defaultExtractors() }, zip);
    expect(r2).toEqual({ total: 3, restored: 0, skipped: 3, failed: [] });
    expect((await b.items.list()).items).toHaveLength(3);
  });
  it('원본이 바뀐(해시가 다른) 항목은 넣지 않고 나머지는 넣는다', async () => {
    const { zip, manifest } = await exported();
    const entries = await readZip(zip);
    const udpPath = Object.values(manifest.files).find((f) => f.path.endsWith('udp.txt'))!.path;
    const tampered = writeZip(await Promise.all(entries.map(async (e) => ({ path: e.path, data: e.path === udpPath ? enc.encode('바꿔치기') : await e.read() }))));
    const r = await restoreZip({ api: fresh(), extractors: defaultExtractors() }, tampered);
    expect(r.restored).toBe(2);
    expect(r.failed).toEqual([{ title: 'udp.txt', reason: 'sha256_mismatch' }]);
  });
  it('zip이 아니거나 manifest가 없으면 알아듣게 거절', async () => {
    await expect(restoreZip({ api: fresh(), extractors: defaultExtractors() }, new Blob(['hello']))).rejects.toThrow(RestoreError);
    await expect(restoreZip({ api: fresh(), extractors: defaultExtractors() }, writeZip([{ path: 'a.txt', data: enc.encode('x') }]))).rejects.toThrow('RESTORE_NO_MANIFEST');
    await expect(restoreZip({ api: fresh(), extractors: defaultExtractors() }, writeZip([{ path: 'manifest.json', data: enc.encode('{"format":"other"}') }]))).rejects.toThrow('RESTORE_BAD_MANIFEST');
  });
  it('본문 텍스트 조각: 링크 주소 줄을 빼고 문단으로', () => {
    expect(textChunks('https://ex.com/a\n\n첫 문단\n\n둘째 문단', 'https://ex.com/a').map((c) => c.text).join('|')).toMatch(/^첫 문단/u);
  });
  it('설정 화면: zip을 고르면 결과를 알려 준다', async () => {
    const { zip } = await exported();
    const b = fresh();
    render(<App container={tc(b)} memory={['/settings']} locale="ko" />);
    await screen.findByRole('button', { name: 'zip 파일 고르기' });
    await userEvent.upload(screen.getByLabelText('복원할 zip 파일'), new File([zip], 'dropmyinfo.zip', { type: 'application/zip' }));
    expect(await screen.findByText('3개를 되살렸어요. 0개는 이미 있어 건너뛰었어요.', {}, { timeout: 5000 })).toBeInTheDocument();
    await userEvent.upload(screen.getByLabelText('복원할 zip 파일'), new File(['nope'], 'x.zip', { type: 'application/zip' }));
    expect(await screen.findByText('zip 파일이 아니거나 손상됐어요.')).toBeInTheDocument();
  });
});

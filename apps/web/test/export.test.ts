import { mockApiClient } from '../src/api/mock';
import { ExportSession } from '../src/features/export/exporter';
import type { ExportZipManifest } from '../src/features/export/exporter';
import { crc32, readZip, safeName, uniquePath, writeZip } from '../src/features/export/zip';
import { sha256Hex } from '../src/features/ingest/extract';

const enc = new TextEncoder();
const dec = new TextDecoder();
/** Python zipfile(deflate)로 만든 zip: 폴더 항목 + "폴더/메모.txt" */
const PY_DEFLATE = 'UEsDBBQAAAgIAHQreF2Uw9RHFAAAACYCAAARAAAA7Y+0642UL+uplOuqqC50eHQLdQlQeNPW82bPZIXQUeYoEzsTAFBLAwQUAAAACAB0K3hdAAAAAAIAAAAAAAAABAAAAGRpci8DAFBLAQIUAxQAAAgIAHQreF2Uw9RHFAAAACYCAAARAAAAAAAAAAAAAACAAQAAAADtj7TrjZQv66mU66qoLnR4dFBLAQIUAxQAAAAIAHQreF0AAAAAAgAAAAAAAAAEAAAAAAAAAAAAEAD9QUMAAABkaXIvUEsFBgAAAAACAAIAcQAAAGcAAAAAAA==';

describe('zip 쓰기·읽기', () => {
  it('한글 이름과 큰 파일을 저장 방식으로 묶고 그대로 읽는다', async () => {
    const big = new Uint8Array(300_000).map((_, i) => (i * 7) % 256);
    const z = writeZip([{ path: 'manifest.json', data: enc.encode('{"a":1}') }, { path: 'files/네트워크/소켓 강의.pdf', data: big }]);
    const es = await readZip(z);
    expect(es.map((e) => [e.path, e.size])).toEqual([['manifest.json', 7], ['files/네트워크/소켓 강의.pdf', 300_000]]);
    expect(dec.decode(await es[0]!.read())).toBe('{"a":1}');
    expect(await es[1]!.read()).toEqual(big);
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926);
  });
  it('다른 도구가 deflate로 묶은 zip도 읽고, 폴더 항목은 건너뛴다', async () => {
    const bytes = Uint8Array.from(atob(PY_DEFLATE), (c) => c.charCodeAt(0));
    const es = await readZip(new Blob([bytes]));
    expect(es.map((e) => e.path)).toEqual(['폴더/메모.txt']);
    expect(dec.decode(await es[0]!.read())).toBe('UDP 소켓 '.repeat(50));
  });
  it('손상된 내용·zip이 아닌 파일은 알아챈다', async () => {
    const good = new Uint8Array(await writeZip([{ path: 'a.txt', data: enc.encode('hello world') }]).arrayBuffer());
    const bad = good.slice(); bad[35] = bad[35]! ^ 0xff; // 내용 한 바이트
    await expect((await readZip(new Blob([bad])))[0]!.read()).rejects.toThrow(/손상/u);
    await expect(readZip(new Blob([enc.encode('not a zip')]))).rejects.toThrow(/zip/u);
  });
  it('파일 이름: 금지 문자·예약어·긴 이름, 같은 이름은 (2)', () => {
    expect(safeName('a/b:c*?.pdf')).toBe('a_b_c__.pdf');
    expect(safeName('  ..  ')).toBe('untitled');
    expect(safeName('CON.txt')).toBe('_CON.txt');
    const long = safeName(`${'가'.repeat(150)}.pdf`);
    expect([...long].length).toBe(100);
    expect(long.endsWith('.pdf')).toBe(true);
    const taken = new Set<string>();
    expect([uniquePath('files/a.pdf', taken), uniquePath('files/A.pdf', taken), uniquePath('files/a.pdf', taken)]).toEqual(['files/a.pdf', 'files/A (2).pdf', 'files/a (3).pdf']);
  });
});

describe('전체 내보내기 (FR-31)', () => {
  async function seeded() {
    const api = mockApiClient({ signedIn: true, delayMs: 0, processMs: 0 });
    const add = async (name: string, body: string, opts: { keep: boolean; cat?: string; sha?: string }) => {
      const data = enc.encode(body);
      const sha = opts.sha ?? (await sha256Hex(data.buffer as ArrayBuffer));
      const r = await api.items.create({ meta: { fileName: name, mime: 'text/plain', size: data.length, sha256: sha, kind: 'text', textLength: body.length }, chunks: [{ text: body }], storeOriginal: opts.keep });
      if (opts.keep) await api.items.uploadFile(r.item.id, new Blob([data], { type: 'text/plain' }));
      if (opts.cat) await api.items.update(r.item.id, { newCategory: opts.cat });
      return r.item.id;
    };
    await add('udp.txt', 'UDP 소켓은 경계가 있다', { keep: true, cat: '네트워크' });
    await add('udp.txt', '다른 내용의 같은 이름', { keep: true, cat: '네트워크' });
    await add('memo.txt', '원본 없이 본문만', { keep: false });
    return api;
  }
  it('zip 안 파일 수·해시가 서버 목록과 같고, 같은 이름은 (2), 원본 없는 항목은 본문 텍스트', async () => {
    const api = await seeded();
    const seen: number[] = [];
    const r = await new ExportSession(api).run((p) => seen.push(p.done));
    expect(r.failed).toEqual([]);
    expect(r.fileName).toMatch(/^dropmyinfo-\d{4}-\d{2}-\d{2}\.zip$/u);
    const server = await api.exportManifest();
    const entries = await readZip(r.zip);
    expect(entries.map((e) => e.path).sort()).toEqual(['README.txt', 'files/네트워크/udp (2).txt', 'files/네트워크/udp.txt', 'manifest.json', 'text/memo.txt']);
    const man = JSON.parse(dec.decode(await entries.find((e) => e.path === 'manifest.json')!.read())) as ExportZipManifest;
    expect(man.items.map((i) => i.id)).toEqual(server.items.map((i) => i.id));
    for (const it of server.items.filter((i) => i.hasFile)) {
      const f = man.files[it.id]!;
      const bytes = await entries.find((e) => e.path === f.path)!.read();
      expect(await sha256Hex(bytes.buffer as ArrayBuffer)).toBe(it.sha256);
    }
    const memo = server.items.find((i) => !i.hasFile)!;
    expect(man.files[memo.id]!.kind).toBe('text');
    expect(dec.decode(await entries.find((e) => e.path === 'text/memo.txt')!.read())).toBe('원본 없이 본문만');
    expect(man.items.find((i) => i.hasFile)!.category).toEqual(['네트워크']);
    expect(Math.max(...seen)).toBe(3);
  });
  it('네트워크가 끊긴 파일은 실패로 두고, 이어 받으면 남은 것만 다시 받는다', async () => {
    const api = await seeded();
    const real = api.items.fileBytes.bind(api.items);
    const calls: string[] = [];
    let broken = true;
    api.items.fileBytes = async (id) => { calls.push(id); if (broken && calls.length === 1) throw new Error('NETWORK'); return real(id); };
    const s = new ExportSession(api, { concurrency: 1 });
    const first = await s.run(() => {});
    expect(first.failed).toHaveLength(1);
    expect(s.pending).toBe(1);
    broken = false;
    const before = calls.length;
    const second = await s.run(() => {});
    expect(second.failed).toEqual([]);
    expect(calls.length - before).toBe(1);
    expect(Object.keys(second.manifest.files)).toHaveLength(3);
  });
  it('받은 원본의 해시가 목록과 다르면 실패로 알린다 (몰래 바뀐 파일을 담지 않는다)', async () => {
    const api = mockApiClient({ signedIn: true, delayMs: 0, processMs: 0 });
    const r = await api.items.create({ meta: { fileName: 'x.txt', mime: 'text/plain', size: 3, sha256: 'f'.repeat(64), kind: 'text', textLength: 3 }, chunks: [{ text: 'abc' }], storeOriginal: true });
    await api.items.uploadFile(r.item.id, new Blob(['abc']));
    const out = await new ExportSession(api).run(() => {});
    expect(out.failed).toEqual([{ id: r.item.id, title: 'x.txt', reason: 'sha256_mismatch' }]);
  });
});

/**
 * 아주 작은 ZIP 쓰기·읽기 (의존성 없음).
 * - 쓰기: 저장(압축 안 함) 방식. 원본 대부분(PDF·DOCX·이미지)이 이미 압축돼 있어 다시 줄여도 거의 안 줄고, CPU만 든다.
 *   이름은 UTF-8 표시(비트 11)를 켜서 한글 파일명이 Windows·macOS 압축 풀기에서 깨지지 않게 한다.
 * - 읽기: 저장·deflate 둘 다. deflate는 브라우저의 DecompressionStream('deflate-raw')로 푼다 (사용자가 다시 묶은 zip도 복원되게).
 * ZIP64는 다루지 않는다: 소유자 저장 한도(600MB)가 4GB보다 한참 작다.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array, crc = 0): number {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d: Date): { time: number; date: number } {
  const y = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export interface ZipInput { path: string; data: Uint8Array; modified?: Date }

/** 파일들을 zip Blob으로. 큰 파일도 복사하지 않고 Blob 조각으로 잇는다 */
export function writeZip(files: ZipInput[]): Blob {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const seen = new Set<string>();
  for (const f of files) {
    if (seen.has(f.path)) throw new Error(`zip: 같은 경로 ${f.path}`);
    seen.add(f.path);
    const name = enc.encode(f.path);
    const crc = crc32(f.data);
    const { time, date } = dosTime(f.modified ?? new Date());
    const size = f.data.length;
    if (size > 0xfffffffe || offset > 0xfffffffe) throw new Error('zip: 4GB를 넘는 파일은 묶지 않는다');

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // 풀 때 필요한 버전 2.0
    local.setUint16(6, 0x0800, true); // UTF-8 이름
    local.setUint16(8, 0, true); // 저장
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(local.buffer, name as BlobPart, f.data as BlobPart);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 0x0314, true); // 만든 곳: Unix, 2.0
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, size, true);
    cd.setUint32(24, size, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(38, (0o100644 << 16) >>> 0, true); // 일반 파일, rw-r--r--
    cd.setUint32(42, offset, true);
    const entry = new Uint8Array(46 + name.length);
    entry.set(new Uint8Array(cd.buffer), 0);
    entry.set(name, 46);
    central.push(entry);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...(central as BlobPart[]), end.buffer], { type: 'application/zip' });
}

export interface ZipEntry {
  path: string;
  size: number;
  crc: number;
  /** 내용을 읽는다 (CRC가 맞지 않으면 실패) */
  read(): Promise<Uint8Array>;
}

async function bytesOf(b: Blob): Promise<Uint8Array> {
  if (typeof b.arrayBuffer === 'function') return new Uint8Array(await b.arrayBuffer());
  // 오래된 브라우저·jsdom
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => rej(r.error);
    r.readAsArrayBuffer(b);
  });
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('zip: 이 브라우저는 압축된 zip을 풀 수 없다');
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** zip을 읽어 항목 목록을 준다 (내용은 필요할 때 하나씩 푼다) */
export async function readZip(zip: Blob): Promise<ZipEntry[]> {
  const tailLen = Math.min(zip.size, 22 + 0xffff);
  const tail = await bytesOf(zip.slice(zip.size - tailLen));
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip: 끝 레코드가 없다 (zip 파일이 아니거나 잘렸다)');
  const count = tv.getUint16(eocd + 10, true);
  const cdSize = tv.getUint32(eocd + 12, true);
  const cdOffset = tv.getUint32(eocd + 16, true);
  if (cdOffset === 0xffffffff) throw new Error('zip: ZIP64는 지원하지 않는다');
  const cd = await bytesOf(zip.slice(cdOffset, cdOffset + cdSize));
  const v = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const utf8 = new TextDecoder('utf-8');
  const out: ZipEntry[] = [];
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('zip: 중앙 디렉터리가 깨졌다');
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const csize = v.getUint32(p + 20, true);
    const usize = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const localOffset = v.getUint32(p + 42, true);
    const nameBytes = cd.subarray(p + 46, p + 46 + nameLen);
    // UTF-8 표시가 없어도 요즘 도구는 대개 UTF-8로 쓴다
    const path = utf8.decode(nameBytes);
    void flags;
    p += 46 + nameLen + extraLen + commentLen;
    if (path.endsWith('/')) continue; // 폴더
    if (method !== 0 && method !== 8) throw new Error(`zip: ${path}의 압축 방식 ${method}은 지원하지 않는다`);
    out.push({
      path, size: usize, crc,
      async read() {
        const lh = await bytesOf(zip.slice(localOffset, localOffset + 30));
        const lv = new DataView(lh.buffer, lh.byteOffset, lh.byteLength);
        if (lv.getUint32(0, true) !== 0x04034b50) throw new Error(`zip: ${path}의 머리가 깨졌다`);
        const start = localOffset + 30 + lv.getUint16(26, true) + lv.getUint16(28, true);
        const raw = await bytesOf(zip.slice(start, start + csize));
        const data = method === 0 ? raw : await inflateRaw(raw);
        if (data.length !== usize || crc32(data) !== crc) throw new Error(`zip: ${path}의 내용이 손상됐다`);
        return data;
      },
    });
  }
  return out;
}

/** zip 안 경로로 쓸 수 있게: 금지 문자·제어 문자를 바꾸고 너무 길면 줄인다 (확장자는 남긴다) */
export function safeName(name: string, fallback = 'untitled'): string {
  // eslint-disable-next-line no-control-regex -- 제어 문자를 일부러 걸러 낸다
  let s = name.normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/gu, '_').replace(/^[\s.]+|[\s.]+$/gu, '').trim();
  if (!s || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/iu.test(s)) s = s ? `_${s}` : fallback;
  if ([...s].length > 100) {
    const dot = s.lastIndexOf('.');
    const ext = dot > 0 && s.length - dot <= 10 ? s.slice(dot) : '';
    s = [...s.slice(0, s.length - ext.length)].slice(0, 100 - ext.length).join('') + ext;
  }
  return s;
}

/** 같은 경로가 있으면 "이름 (2).pdf"처럼 */
export function uniquePath(path: string, taken: Set<string>): string {
  if (!taken.has(path.toLowerCase())) { taken.add(path.toLowerCase()); return path; }
  const slash = path.lastIndexOf('/');
  const dir = path.slice(0, slash + 1), file = path.slice(slash + 1);
  const dot = file.lastIndexOf('.');
  const base = dot > 0 ? file.slice(0, dot) : file, ext = dot > 0 ? file.slice(dot) : '';
  for (let n = 2; ; n++) {
    const p = `${dir}${base} (${n})${ext}`;
    if (!taken.has(p.toLowerCase())) { taken.add(p.toLowerCase()); return p; }
  }
}

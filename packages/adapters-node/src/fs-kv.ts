import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

/**
 * 원본 파일을 디스크(/data/files)에 둔다. KV와 같은 모양(get·getWithMetadata·put·delete)이라 kvBlobs 어댑터를 그대로 쓴다.
 * 키는 `blob/<userId>/<sha256>` 꼴이고, 폴더 밖으로 나가는 키는 거부한다.
 */
export function fsKv(root: string) {
  const base = resolve(root);
  const pathOf = (key: string) => {
    const p = resolve(base, key);
    if (!p.startsWith(base + sep)) throw new Error('bad_key');
    return p;
  };
  const metaOf = (p: string) => `${p}.meta.json`;
  async function bytes(data: unknown): Promise<Uint8Array> {
    if (typeof data === 'string') return new TextEncoder().encode(data);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    return new Uint8Array(await new Response(data as ReadableStream).arrayBuffer());
  }
  return {
    async put(key: string, data: unknown, opts?: { metadata?: unknown }) {
      const p = pathOf(key);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, await bytes(data));
      writeFileSync(metaOf(p), JSON.stringify(opts?.metadata ?? null));
    },
    async getWithMetadata(key: string) {
      const p = pathOf(key);
      if (!existsSync(p)) return { value: null, metadata: null };
      const buf = readFileSync(p);
      const metadata = existsSync(metaOf(p)) ? JSON.parse(readFileSync(metaOf(p), 'utf8')) : null;
      return { value: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), metadata };
    },
    async get(key: string) {
      const r = await this.getWithMetadata(key);
      return r.value;
    },
    async delete(key: string) {
      const p = pathOf(key);
      rmSync(p, { force: true });
      rmSync(metaOf(p), { force: true });
    },
  };
}
export const blobDir = (dataDir: string) => join(dataDir, 'files');

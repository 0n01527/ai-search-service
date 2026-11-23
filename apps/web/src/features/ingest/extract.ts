import { ExtractorRegistry as Registry, csvExtractor, docxExtractor, emlExtractor, pptxExtractor, textExtractor, xlsxExtractor } from '@dmi/extractors';
import type { ExtractResult } from '@dmi/extractors';

export type { ExtractResult };

/** 오래된 브라우저·테스트 환경(jsdom)에는 Blob.arrayBuffer가 없을 수 있다 */
export function readBytes(b: Blob): Promise<ArrayBuffer> {
  if (typeof b.arrayBuffer === 'function') return b.arrayBuffer();
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as ArrayBuffer);
    r.onerror = () => rej(r.error);
    r.readAsArrayBuffer(b);
  });
}

const isBlob = (x: unknown): x is Blob => typeof x === 'object' && x !== null && typeof (x as Blob).slice === 'function' && typeof (x as Blob).size === 'number' && !ArrayBuffer.isView(x);

/** 문자열·Blob·ArrayBuffer·Uint8Array 모두 받는다 (jsdom처럼 realm이 다른 ArrayBuffer도: instanceof를 쓰지 않는다) */
export async function sha256Hex(data: Blob | string | ArrayBuffer | Uint8Array): Promise<string> {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data)
    : isBlob(data) ? new Uint8Array(await readBytes(data))
    : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
    : new Uint8Array(data as ArrayBuffer).slice();
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** 화면 쪽 추출 포트: 가능하면 Web Worker에서, 아니면 같은 스레드에서(텍스트·DOCX만) */
export interface Extractors {
  extract(data: ArrayBuffer, name: string, mime: string): Promise<ExtractResult>;
}

const LARGE = 25 * 1024 * 1024;

export class ExtractorRegistry implements Extractors {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, (r: ExtractResult) => void>();
  // Worker가 없을 때 같은 스레드에서도 돌릴 수 있는 가벼운 것들 (zip·XML·글만)
  private local = new Registry([csvExtractor, emlExtractor, textExtractor, docxExtractor, pptxExtractor, xlsxExtractor]);
  constructor(private readonly makeWorker?: () => Worker) {}

  async extract(data: ArrayBuffer, name: string, mime: string): Promise<ExtractResult> {
    if (data.byteLength > LARGE) return { blocks: [], needsExtraction: true };
    const w = this.getWorker();
    if (!w) return this.local.extract(new Uint8Array(data), name, mime);
    const id = ++this.seq;
    return new Promise((res) => {
      const timer = setTimeout(() => { this.pending.delete(id); res({ blocks: [], needsExtraction: true }); }, 120_000);
      this.pending.set(id, (r) => { clearTimeout(timer); res(r); });
      // 복사본을 넘긴다: 원본 ArrayBuffer는 sha256·업로드에 계속 쓴다
      const copy = data.slice(0);
      w.postMessage({ id, data: copy, name, mime }, [copy]);
    });
  }

  private getWorker(): Worker | null {
    if (this.worker || !this.makeWorker) return this.worker;
    try {
      this.worker = this.makeWorker();
      this.worker.onmessage = (e: MessageEvent<{ id: number; result: ExtractResult }>) => { this.pending.get(e.data.id)?.(e.data.result); this.pending.delete(e.data.id); };
      this.worker.onerror = () => { for (const f of this.pending.values()) f({ blocks: [], needsExtraction: true }); this.pending.clear(); this.worker = null; };
    } catch {
      this.worker = null;
    }
    return this.worker;
  }
}

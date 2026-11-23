import type { ExportItemDto, ExportManifestDto } from '@dmi/api-contract';
import type { ApiClient } from '../../api/client';
import { sha256Hex } from '../ingest/extract';
import { safeName, uniquePath, writeZip } from './zip';
import type { ZipInput } from './zip';

/**
 * 전체 내보내기 (FR-31, P12): 서버에는 목록만 묻고, 원본은 브라우저가 하나씩 받아 zip으로 묶는다.
 * - 원본은 받은 뒤 sha256을 다시 재서 서버 목록과 맞는지 본다 (zip에 든 파일 = 서버에 있던 파일).
 * - 원본을 남기지 않은 항목(링크·텍스트만 저장)은 추출한 본문을 text/…txt로 넣는다.
 * - 중간에 끊기면 받은 것은 그대로 두고 남은 것만 이어 받는다 (같은 화면 안에서).
 */
export interface ExportFileEntry { path: string; kind: 'original' | 'text'; sha256: string; size: number }
export interface ExportZipManifest extends ExportManifestDto { files: Record<string, ExportFileEntry> }
export interface ExportProgress { done: number; total: number; bytes: number; current: string | null }
export interface ExportResult { zip: Blob; fileName: string; manifest: ExportZipManifest; failed: { id: string; title: string; reason: string }[] }

const textOf = (chunks: { ord: number; text: string }[]) => [...chunks].sort((a, b) => a.ord - b.ord).map((c) => c.text).join('\n\n');

export class ExportSession {
  private manifest: ExportManifestDto | null = null;
  private got = new Map<string, { entry: ExportFileEntry; data: Uint8Array }>();
  private failed = new Map<string, { id: string; title: string; reason: string }>();
  private taken = new Set<string>();
  constructor(private api: Pick<ApiClient, 'exportManifest' | 'items'>, private opts: { concurrency?: number } = {}) {}

  get pending(): number { return this.manifest ? this.manifest.items.length - this.got.size : 0; }

  /** 처음이면 목록을 받고, 이미 받은 것은 건너뛰고 나머지를 받는다 */
  async run(onProgress: (p: ExportProgress) => void, signal?: AbortSignal): Promise<ExportResult> {
    this.manifest ??= await this.api.exportManifest();
    const m = this.manifest;
    this.failed.clear();
    const todo = m.items.filter((i) => !this.got.has(i.id));
    const total = m.items.length;
    let bytes = [...this.got.values()].reduce((s, g) => s + g.data.length, 0);
    const report = (current: string | null) => onProgress({ done: this.got.size, total, bytes, current });
    report(null);
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        if (signal?.aborted) throw new DOMException('내보내기를 멈췄어요', 'AbortError');
        const it = todo[next++]!;
        report(it.title);
        try {
          const g = await this.fetchOne(it);
          this.got.set(it.id, g);
          bytes += g.data.length;
        } catch (e) {
          this.failed.set(it.id, { id: it.id, title: it.title, reason: e instanceof Error ? e.message : String(e) });
        }
        report(null);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, this.opts.concurrency ?? 3) }, worker));
    if (signal?.aborted) throw new DOMException('내보내기를 멈췄어요', 'AbortError');
    return this.build();
  }

  private async fetchOne(it: ExportItemDto): Promise<{ entry: ExportFileEntry; data: Uint8Array }> {
    const dir = it.category.map((c) => safeName(c)).join('/');
    if (it.hasFile) {
      const data = await this.api.items.fileBytes(it.id);
      const sha = await sha256Hex(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
      if (sha !== it.sha256) throw new Error('sha256_mismatch');
      const path = uniquePath(`files/${dir ? `${dir}/` : ''}${safeName(it.fileName)}`, this.taken);
      return { entry: { path, kind: 'original', sha256: sha, size: data.length }, data };
    }
    // 원본이 없으면 추출 본문 (링크는 주소를 맨 위에)
    const chunks = await this.api.items.chunks(it.id);
    const body = (it.sourceUrl ? `${it.sourceUrl}\n\n` : '') + textOf(chunks);
    const data = new TextEncoder().encode(body);
    const base = safeName(it.title || it.fileName).replace(/\.txt$/iu, '');
    const path = uniquePath(`text/${dir ? `${dir}/` : ''}${base}.txt`, this.taken);
    return { entry: { path, kind: 'text', sha256: await sha256Hex(data.buffer as ArrayBuffer), size: data.length }, data };
  }

  private build(): ExportResult {
    const m = this.manifest!;
    // 목록 순서대로 (zip 안에서도 최근 것이 위)
    const files: Record<string, ExportFileEntry> = {};
    const inputs: ZipInput[] = [];
    for (const it of m.items) {
      const g = this.got.get(it.id);
      if (!g) continue;
      files[it.id] = g.entry;
      inputs.push({ path: g.entry.path, data: g.data, modified: new Date(it.updatedAt) });
    }
    const manifest: ExportZipManifest = { ...m, files };
    const enc = new TextEncoder();
    const readme = [
      'DropMyInfo 내보내기 / export',
      '',
      `- 항목 ${Object.keys(files).length}개 / ${Object.keys(files).length} items`,
      '- files/ : 올린 원본 (카테고리 폴더별) / original files by category',
      '- text/ : 원본을 남기지 않은 항목의 본문 / extracted text when no original was kept',
      '- manifest.json : 제목·요약·태그·카테고리·메모. DropMyInfo 설정 > 복원에서 이 zip을 그대로 넣으면 돌아옵니다.',
      '                  titles, summaries, tags, categories, memos. Restore this zip in Settings > Restore.',
    ].join('\n');
    const zip = writeZip([
      { path: 'manifest.json', data: enc.encode(JSON.stringify(manifest, null, 2)) },
      { path: 'README.txt', data: enc.encode(readme) },
      ...inputs,
    ]);
    const day = new Date(m.exportedAt).toISOString().slice(0, 10);
    return { zip, fileName: `dropmyinfo-${day}.zip`, manifest, failed: [...this.failed.values()] };
  }
}

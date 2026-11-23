import { chunkBlocks, LIMITS } from '@dmi/core';
import { exportZipManifestDto } from '@dmi/api-contract';
import type { ExportFileEntryDto, ExportItemDto, ExportZipManifestDto, RestoreMetaDto } from '@dmi/api-contract';
import type { Ocr } from '@dmi/extractors';
import type { ApiClient } from '../../api/client';
import { ApiError } from '../../api/client';
import { prepareFile } from '../ingest/queue';
import type { Extractors } from '../ingest/extract';
import { sha256Hex } from '../ingest/extract';
import { readZip } from './zip';
import type { ZipEntry } from './zip';

/**
 * zip 복원 (FR-31). 내보내기 zip을 브라우저에서 풀어 한 건씩 다시 넣는다.
 * - 이미 있는 파일(sha256 같음)은 건너뛴다: 같은 zip을 두 번 넣어도 그대로
 * - 원본은 sha256을 다시 재서 manifest와 다르면 넣지 않는다
 * - 본문은 원본에서 다시 뽑는다 (서버는 원본을 읽지 않는다, P12). 원본이 없던 항목은 text/…txt가 본문
 * - 요약·태그·카테고리·메모는 manifest 그대로: AI를 다시 부르지 않는다
 */
export interface RestoreProgress { done: number; total: number; current: string | null }
export interface RestoreReport { total: number; restored: number; skipped: number; failed: { title: string; reason: string }[] }

export class RestoreError extends Error {}

const toRestoreMeta = (it: ExportItemDto): RestoreMetaDto => ({
  category: it.category.slice(0, 5), title: it.title.slice(0, 200), summaryShort: it.summaryShort.slice(0, 500), summaryLong: it.summaryLong.slice(0, 4000), docType: it.docType.slice(0, 40),
  tags: it.tags.slice(0, 30), docDate: it.docDate, entities: it.entities.slice(0, 40), memo: it.memo.slice(0, 5000), userEdited: it.userEdited, aiProvider: it.aiProvider, createdAt: it.createdAt,
});

/** text/…txt를 조각으로: 빈 줄로 나눈 문단을 묶는다 (링크 항목은 첫 줄의 주소를 뺀다) */
export function textChunks(text: string, sourceUrl: string | null) {
  let body = text.replace(/\r\n?/gu, '\n');
  if (sourceUrl && body.startsWith(sourceUrl)) body = body.slice(sourceUrl.length).replace(/^\n+/u, '');
  const blocks = body.split(/\n\s*\n/u).map((t) => t.trim()).filter(Boolean).map((t) => ({ text: t, locator: {} }));
  return chunkBlocks(blocks).map((c) => ({ text: c.text, locator: c.locator }));
}

export async function readRestoreZip(file: Blob) {
  let entries: ZipEntry[];
  try { entries = await readZip(file); } catch { throw new RestoreError('RESTORE_NOT_ZIP'); }
  const m = entries.find((e) => e.path === 'manifest.json');
  if (!m) throw new RestoreError('RESTORE_NO_MANIFEST');
  let parsed: ExportZipManifestDto;
  try { parsed = exportZipManifestDto.parse(JSON.parse(new TextDecoder().decode(await m.read()))); } catch { throw new RestoreError('RESTORE_BAD_MANIFEST'); }
  return { manifest: parsed, entries: new Map(entries.map((e) => [e.path, e])) };
}

export async function restoreZip(
  deps: { api: Pick<ApiClient, 'items'>; extractors: Extractors; ocr?: Ocr | null },
  file: Blob, onProgress: (p: RestoreProgress) => void = () => {}, signal?: AbortSignal,
): Promise<RestoreReport> {
  const { manifest, entries } = await readRestoreZip(file);
  // 오래된 것부터 넣어 화면의 최근 순서가 원래와 같게
  const items = [...manifest.items].sort((a, b) => a.createdAt - b.createdAt);
  const report: RestoreReport = { total: items.length, restored: 0, skipped: 0, failed: [] };
  let done = 0;
  for (const it of items) {
    if (signal?.aborted) throw new DOMException('복원을 멈췄어요', 'AbortError');
    onProgress({ done, total: items.length, current: it.title });
    try {
      const outcome = await restoreOne(deps, it, manifest.files[it.id], entries);
      if (outcome === 'skipped') report.skipped++;
      else report.restored++;
    } catch (e) {
      report.failed.push({ title: it.title, reason: e instanceof ApiError ? e.code : e instanceof Error ? e.message : String(e) });
    }
    done++;
  }
  onProgress({ done, total: items.length, current: null });
  return report;
}

async function restoreOne(
  { api, extractors, ocr }: { api: Pick<ApiClient, 'items'>; extractors: Extractors; ocr?: Ocr | null },
  it: ExportItemDto, f: ExportFileEntryDto | undefined, entries: Map<string, ZipEntry>,
): Promise<'restored' | 'skipped'> {
  const entry = f ? entries.get(f.path) : undefined;
  if (!f || !entry) throw new Error('missing_in_zip');
  const original = f.kind === 'original';
  // 먼저 중복 확인: 이미 있으면 풀지도 뽑지도 않는다
  const pre = await api.items.precheck({ sha256: it.sha256, size: it.size, storeOriginal: original });
  if (pre.duplicate) return 'skipped';
  if (pre.error) throw new ApiError(pre.error.code, pre.error.params ?? {});

  const data = await entry.read();
  let meta, chunks, blob: Blob | null = null;
  if (original) {
    const sha = await sha256Hex(data);
    if (sha !== it.sha256) throw new Error('sha256_mismatch');
    blob = new File([data as BlobPart], it.fileName, { type: it.mime });
    const prepared = await prepareFile(extractors, ocr ?? null, blob as File);
    meta = { ...prepared.meta, fileName: it.fileName, mime: it.mime, kind: it.kind, title: it.title, sourceUrl: it.sourceUrl };
    chunks = prepared.chunks;
  } else {
    chunks = textChunks(new TextDecoder().decode(data), it.sourceUrl);
    meta = { fileName: it.fileName, mime: it.mime, size: it.size, sha256: it.sha256, kind: it.kind, title: it.title, sourceUrl: it.sourceUrl, textLength: chunks.reduce((s, c) => s + c.text.length, 0), docDate: it.docDate };
  }
  const first = chunks.slice(0, LIMITS.chunksPerRequest);
  const r = await api.items.create({ meta: { ...meta, chunkCount: chunks.length }, chunks: first, storeOriginal: original, restore: toRestoreMeta(it) });
  if (r.duplicate) return 'skipped';
  for (let start = first.length; start < chunks.length; start += LIMITS.chunksPerRequest) {
    await api.items.appendChunks(r.item.id, start, chunks.slice(start, start + LIMITS.chunksPerRequest), chunks.length);
  }
  if (r.needsFile && blob) await api.items.uploadFile(r.item.id, blob);
  return 'restored';
}

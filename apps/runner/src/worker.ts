import { ExtractorRegistry, csvExtractor, docxExtractor, hwpExtractor, pdfExtractor, pptxExtractor, textExtractor, xlsxExtractor } from '@dmi/extractors';
import type { HwpLib, PdfLib } from '@dmi/extractors';
import type { RunnerTask } from '@dmi/core';
import type { RunnerApi } from './api';
import type { ClaudeResult } from './claude';

export interface RunnerDepsLocal {
  api: RunnerApi;
  /** model을 주면 그 모델로 (답변은 상위 모델) */
  claude: (a: { system: string; prompt: string; model?: string }) => Promise<ClaudeResult>;
  log: (msg: string) => void;
  answerModel?: string;
}

/** 노드에서 쓰는 추출기: 브라우저가 못 읽은 HWP 등을 러너가 대신 읽는다 */
export const nodeExtractors = new ExtractorRegistry([
  csvExtractor,
  textExtractor,
  docxExtractor,
  pptxExtractor,
  xlsxExtractor,
  hwpExtractor(async () => (await import('@ssabrojs/hwpxjs')) as unknown as HwpLib),
  pdfExtractor(async () => (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfLib),
]);

/** 일감 하나 처리: 실패는 서버에 알려 다시 시도하게 한다 */
export async function handleTask(d: RunnerDepsLocal, t: RunnerTask): Promise<'done' | 'failed'> {
  try {
    if (t.kind === 'classify') {
      const r = await d.claude({ system: t.system, prompt: t.prompt });
      await d.api.complete(t, { kind: 'classify', text: r.text, inputTokens: r.inputTokens, outputTokens: r.outputTokens, model: r.model, ms: r.ms });
      d.log(`분류 완료 ${t.jobId} (${r.inputTokens}+${r.outputTokens} 토큰, ${r.ms}ms)`);
    } else if (t.kind === 'answer') {
      // 사람이 기다리는 요약 답변: 분류보다 상위 모델로 (설계 D-28)
      const r = await d.claude({ system: t.system, prompt: t.prompt, model: d.answerModel });
      await d.api.complete(t, { kind: 'answer', text: r.text, inputTokens: r.inputTokens, outputTokens: r.outputTokens, model: r.model, ms: r.ms });
      d.log(`답변 완료 ${t.jobId} (${r.inputTokens}+${r.outputTokens} 토큰, ${r.ms}ms)`);
    } else if (t.kind === 'career') {
      // 갭 분석·면접 질문은 판단이 들어가 답변 모델로, 공고·경험 해석은 기본 모델로
      const r = await d.claude({ system: t.system, prompt: t.prompt, model: t.tier === 'smart' ? d.answerModel : undefined });
      const done = await d.api.complete(t, { kind: 'career', text: r.text, inputTokens: r.inputTokens, outputTokens: r.outputTokens, model: r.model, ms: r.ms }) as { applied?: string; reason?: string } | undefined;
      // 서버가 Claude 결과를 쓰지 않았으면 까닭을 같이 남긴다 (stale·bad_output·no_matches …)
      const how = done?.applied === 'rules' ? ` → 규칙 유지 (${done.reason ?? '?'})` : done?.applied === 'runner' ? ' → Claude 반영' : '';
      d.log(`취업 준비 완료 ${t.jobId} (${r.inputTokens}+${r.outputTokens} 토큰, ${r.ms}ms)${how}`);
      // 형식이 안 맞아 버려졌으면 답 앞부분을 남겨 원인을 볼 수 있게 (내 PC 로그에만, 120자)
      if (done?.reason === 'bad_output' || done?.reason === 'no_matches') d.log(`  응답 앞부분: ${r.text.replace(/\s+/gu, ' ').slice(0, 120)}`);
    } else {
      const bytes = await d.api.blob(t.jobId);
      const ex = await nodeExtractors.extract(bytes, t.fileName, t.mime);
      if (ex.needsExtraction || !ex.blocks.length) throw new Error('extract_failed');
      await d.api.complete(t, { kind: 'extract', title: ex.title, blocks: ex.blocks.slice(0, 5000) });
      d.log(`추출 완료 ${t.fileName} (블록 ${ex.blocks.length}개)`);
    }
    return 'done';
  } catch (e) {
    d.log(`실패 ${t.jobId}: ${String(e).slice(0, 200)}`);
    await d.api.fail(t, String(e).slice(0, 900)).catch(() => {});
    return 'failed';
  }
}

/** 한 바퀴: 하트비트 겸 임대 → 차례로 처리. 일이 없으면 0 */
export async function tick(d: RunnerDepsLocal, limit = 2): Promise<number> {
  const tasks = await d.api.lease(limit);
  for (const t of tasks) await handleTask(d, t);
  return tasks.length;
}

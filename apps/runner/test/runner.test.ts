import { fileURLToPath } from 'node:url';
import { parseClaudeJson, runClaude } from '../src/claude';
import { handleTask, tick } from '../src/worker';
import type { RunnerApi } from '../src/api';
import type { RunnerTask } from '@dmi/core';
import { asJobId } from '@dmi/core';
import { readFileSync } from 'node:fs';

const fake = fileURLToPath(new URL('./fake-claude.mjs', import.meta.url));

describe('claude -p 호출', () => {
  it('도구를 끄고 stdin으로 프롬프트를 보내며, JSON 결과·토큰을 읽는다', async () => {
    const r = await runClaude({ bin: fake, model: 'haiku', system: '시스템', prompt: 'file: 소켓.pdf\n<document>본문</document>' });
    expect(JSON.parse(r.text).title).toBe('정리: 소켓.pdf');
    expect(r).toMatchObject({ inputTokens: 900, outputTokens: 90, model: 'claude-haiku-x' });
  });
  it('종료 코드가 0이 아니거나 오류 결과면 실패', async () => {
    await expect(runClaude({ bin: fake, model: 'haiku', system: 's', prompt: 'FAIL' })).rejects.toThrow('claude_exit_2');
    expect(() => parseClaudeJson('{"type":"result","subtype":"error_max_turns","is_error":true}', 'm', 0)).toThrow('claude_error');
  });
});

function fakeApi(tasks: RunnerTask[]) {
  const done: unknown[] = [], failed: string[] = [];
  const api: RunnerApi = {
    heartbeat: async () => {},
    lease: async () => tasks.splice(0),
    blob: async () => new Uint8Array(readFileSync(fileURLToPath(new URL('../../../packages/extractors/test/fixtures/os-assignment.hwpx', import.meta.url)))),
    complete: async (_t, r) => { done.push(r); return {}; },
    fail: async (_t, e) => { failed.push(e); return {}; },
  };
  return { api, done, failed };
}

describe('러너 일감 처리', () => {
  it('분류는 claude 결과를, 추출은 노드 HWP 추출 결과를 보고한다', async () => {
    const { api, done } = fakeApi([
      { jobId: asJobId('a:classify:0'), version: 1, kind: 'classify', system: 's', prompt: 'file: a.pdf', locale: 'ko' },
      { jobId: asJobId('b:extract:0'), version: 1, kind: 'extract', fileName: '과제.hwp', mime: 'application/x-hwp', size: 3 },
    ]);
    const n = await tick({ api, log: () => {}, claude: (a) => runClaude({ bin: fake, model: 'haiku', ...a }) });
    expect(n).toBe(2);
    expect(done[0]).toMatchObject({ kind: 'classify', inputTokens: 900 });
    expect(done[1]).toMatchObject({ kind: 'extract', title: '운영체제 과제 안내' });
  });
  it('답변은 상위 모델로 부르고 결과를 그대로 보고한다', async () => {
    const { api, done } = fakeApi([{ jobId: asJobId('ans:1'), version: 1, kind: 'answer', system: 's', prompt: 'question: 소켓', locale: 'ko' }]);
    const models: (string | undefined)[] = [];
    await tick({ api, log: () => {}, answerModel: 'sonnet', claude: async (a) => { models.push(a.model); return { text: '{"answer":"답 [1]","citations":[1]}', inputTokens: 10, outputTokens: 5, model: a.model ?? 'haiku', ms: 3 }; } });
    expect(models).toEqual(['sonnet']);
    expect(done[0]).toMatchObject({ kind: 'answer', text: '{"answer":"답 [1]","citations":[1]}', model: 'sonnet' });
  });
  it('취업 준비 결과를 서버가 쓰지 않으면 그 까닭을 로그에 남긴다', async () => {
    const { api } = fakeApi([]);
    api.complete = async () => ({ applied: 'rules', reason: 'stale' });
    const logs: string[] = [];
    await handleTask({ api, log: (m) => logs.push(m), claude: async () => ({ text: '{}', inputTokens: 1, outputTokens: 1, model: 'sonnet', ms: 1 }) }, { jobId: asJobId('p:career_gap:f'), version: 0, kind: 'career', system: '', prompt: '', locale: 'ko', tier: 'smart' } as RunnerTask);
    expect(logs[0]).toMatch(/규칙 유지 \(stale\)$/u);
    // 형식 문제면 답 앞부분도 남긴다
    api.complete = async () => ({ applied: 'rules', reason: 'no_matches' });
    await handleTask({ api, log: (m) => logs.push(m), claude: async () => ({ text: '{"matches":[{"req":"SQL 활용"}]}', inputTokens: 1, outputTokens: 1, model: 'sonnet', ms: 1 }) }, { jobId: asJobId('p:career_gap:g'), version: 0, kind: 'career', system: '', prompt: '', locale: 'ko', tier: 'smart' } as RunnerTask);
    expect(logs.at(-1)).toMatch(/응답 앞부분: \{"matches"/u);
  });
  it('claude가 실패하면 서버에 실패를 알린다', async () => {
    const { api, failed } = fakeApi([]);
    const r = await handleTask({ api, log: () => {}, claude: async () => { throw new Error('claude 없음'); } }, { jobId: asJobId('x'), version: 0, kind: 'classify', system: '', prompt: '', locale: 'ko' });
    expect(r).toBe('failed');
    expect(failed[0]).toContain('claude 없음');
  });
});

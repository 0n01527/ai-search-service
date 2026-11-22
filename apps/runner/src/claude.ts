import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface ClaudeResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
  ms: number;
}

/**
 * claude -p 한 번 호출 (Claude Pro 구독, API 키 없음).
 * 도구를 모두 끄고(--tools ""), 시스템 프롬프트를 통째로 바꾸고, 세션을 남기지 않는다.
 * 프롬프트는 stdin으로: 문서 본문이 명령줄 길이 한도에 걸리지 않게.
 * 빈 임시 폴더에서 실행해 어떤 프로젝트의 CLAUDE.md도 읽지 않게 한다.
 */
export function runClaude(a: { bin: string; model: string; system: string; prompt: string; timeoutMs?: number }): Promise<ClaudeResult> {
  const args = ['-p', '--output-format', 'json', '--model', a.model, '--tools', '', '--system-prompt', a.system, '--no-session-persistence', '--max-turns', '1', '--disable-slash-commands'];
  const cwd = mkdtempSync(join(tmpdir(), 'dmi-runner-'));
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const p = spawn(a.bin, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, DISABLE_AUTOUPDATER: '1' } });
    let out = '', errOut = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('claude_timeout')); }, a.timeoutMs ?? 120_000);
    p.stdout.on('data', (b: Buffer) => { out += b.toString('utf8'); });
    p.stderr.on('data', (b: Buffer) => { errOut += b.toString('utf8'); });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude_exit_${code}: ${errOut.slice(0, 300)}`));
      try { resolve(parseClaudeJson(out, a.model, Date.now() - t0)); } catch (e) { reject(e); }
    });
    p.stdin.end(a.prompt);
  });
}

/** --output-format json 결과: { type:"result", subtype, is_error, result, usage:{input_tokens, output_tokens, …} } */
export function parseClaudeJson(stdout: string, model: string, ms: number): ClaudeResult {
  const line = stdout.trim().split('\n').filter(Boolean).pop() ?? '';
  const j = JSON.parse(line) as { is_error?: boolean; subtype?: string; result?: string; usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }; modelUsage?: Record<string, unknown> };
  if (j.is_error || (j.subtype && j.subtype !== 'success')) throw new Error(`claude_error: ${String(j.result ?? j.subtype).slice(0, 300)}`);
  const u = j.usage ?? {};
  return {
    text: j.result ?? '',
    inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
    outputTokens: u.output_tokens ?? 0,
    model: Object.keys(j.modelUsage ?? {})[0] ?? model,
    ms,
  };
}

/**
 * DropMyInfo — 내 PC 전용 서버 (Docker 컨테이너 안에서 실행).
 * 1) SQLite 열기·마이그레이션 2) 처음이면 내 계정 만들기 3) HTTP(API + 화면) 4) 작업 루프(Cron 대신) 5) Claude 러너(자식 프로세스)
 */
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { runCloudJobs } from '../../api/src/jobs';
import { ensureOwner, syncAiMode } from './bootstrap';
import { guardBilling, readConfig } from './config';
import { openRuntime } from './container';
import { startHttp } from './server';

const log = (m: string) => console.log(`[${new Date().toISOString()}] ${m}`);

const billing = guardBilling(process.env);
if (billing) { console.error(billing); process.exit(2); }

const cfg = readConfig(process.env);
const rt = openRuntime(cfg);
if (rt.migrations.length) log(`마이그레이션 ${rt.migrations.length}개 적용: ${rt.migrations.join(', ')}`);

const owner = await ensureOwner(rt.deps(), cfg.owner);
if (owner === 'created') log(`내 계정을 만들었어요: ${cfg.owner?.email} (로그인 뒤 설정에서 비밀번호를 바꾸고 .env의 DMI_OWNER_PASSWORD를 지우세요)`);
await syncAiMode(rt.deps(), cfg.runner.enabled);
if (owner === 'missing') log('계정이 없어요: .env에 DMI_OWNER_EMAIL과 DMI_OWNER_PASSWORD(8자 이상)를 넣고 다시 시작하세요');

const server = await startHttp({ deps: rt.deps, env: rt.env, webDir: cfg.webDir, port: cfg.port, host: cfg.host, https: cfg.https, log });
log(`http://localhost:${cfg.port} 에서 열렸어요 (임베딩 ${cfg.embedder}, Claude ${cfg.runner.enabled ? '켜짐' : '꺼짐 → 규칙 분류'})`);

// 작업 루프: 임베딩·휴지통 비우기·멈춘 작업 풀기·Claude가 없을 때 규칙 분류. 한 번에 하나만 돈다
let busy = false;
const loop = setInterval(async () => {
  if (busy) return;
  busy = true;
  try {
    const s = await runCloudJobs(rt.deps());
    if (Object.values(s).some((n) => n > 0)) log(`[jobs] ${JSON.stringify(s)}`);
  } catch (e) {
    log(`[jobs] ${String(e).slice(0, 300)}`);
  } finally {
    busy = false;
  }
}, cfg.jobIntervalMs);

// Claude 러너: 같은 컨테이너 안 자식 프로세스. 죽으면 30초 뒤 다시
let runner: ChildProcess | null = null;
let stopping = false;
function startRunner() {
  if (!cfg.runner.enabled || stopping) return;
  runner = spawn(process.execPath, [cfg.runner.script], {
    env: {
      ...process.env,
      DMI_URL: `http://127.0.0.1:${cfg.port}`, RUNNER_TOKEN: cfg.runnerToken, RUNNER_ID: 'container',
      CLAUDE_BIN: cfg.runner.claudeBin, CLAUDE_MODEL: cfg.runner.model, CLAUDE_ANSWER_MODEL: cfg.runner.answerModel,
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  runner.on('exit', (code) => {
    runner = null;
    if (!stopping) { log(`러너가 멈췄어요(${code}). 30초 뒤 다시 켜요`); setTimeout(startRunner, 30_000); }
  });
}
startRunner();

function shutdown() {
  stopping = true;
  clearInterval(loop);
  runner?.kill('SIGTERM');
  server.close(() => { rt.db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 5_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

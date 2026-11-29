/**
 * DropMyInfo 노트북 러너 (D-25·28): 소유자 자료의 AI 분류(claude -p, Pro 구독)와 HWP 추출을 맡는다.
 * 환경 변수: DMI_URL, RUNNER_TOKEN, RUNNER_ID(기본 laptop), CLAUDE_BIN(기본 claude), CLAUDE_MODEL(기본 haiku)
 */
import { hostname } from 'node:os';
import { runnerApi } from './api';
import { runClaude } from './claude';
import { tick } from './worker';

const env = process.env;
const url = env.DMI_URL ?? 'http://127.0.0.1:8787';
const token = env.RUNNER_TOKEN ?? '';
const runnerId = env.RUNNER_ID ?? `laptop-${hostname()}`.slice(0, 64);
if (token.length < 32) { console.error('RUNNER_TOKEN(32자 이상)이 필요해요'); process.exit(1); }

const api = runnerApi(url, token, runnerId);
const log = (m: string) => console.log(`[${new Date().toISOString()}] ${m}`);
const deps = {
  api, log,
  answerModel: env.CLAUDE_ANSWER_MODEL ?? 'sonnet',
  claude: (a: { system: string; prompt: string; model?: string }) => runClaude({ bin: env.CLAUDE_BIN ?? 'claude', system: a.system, prompt: a.prompt, model: a.model ?? env.CLAUDE_MODEL ?? 'haiku' }),
};

let stop = false;
process.on('SIGINT', () => { stop = true; });
process.on('SIGTERM', () => { stop = true; });

log(`러너 시작: ${runnerId} → ${url}`);
let idle = 0;
let lastBeat = 0;
while (!stop) {
  try {
    // 일이 없어도 30초마다 하트비트 (서버는 90초 안의 신호로 켜짐을 판단)
    if (Date.now() - lastBeat > 30_000) { await api.heartbeat(); lastBeat = Date.now(); }
    const n = await tick(deps);
    if (n) { lastBeat = Date.now(); idle = 0; } else idle++;
  } catch (e) {
    log(`서버 연결 실패: ${String(e).slice(0, 160)}`);
    idle = Math.min(idle + 3, 12);
  }
  // 일이 없을수록 천천히 (5초 → 최대 30초)
  await new Promise((r) => setTimeout(r, Math.min(5_000 + idle * 2_500, 30_000)));
}
log('러너 종료');

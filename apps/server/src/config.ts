import { randomBytes } from 'node:crypto';

/** 환경 변수 → 설정. .env(docker compose)에서 온다 */
export interface ServerConfig {
  port: number;
  host: string;
  dataDir: string;
  webDir: string;
  migrationsDir: string;
  modelDir: string;
  embedder: 'e5' | 'hash';
  runnerToken: string;
  runner: { enabled: boolean; script: string; claudeBin: string; model: string; answerModel: string };
  owner: { email: string; password: string; name: string; locale: 'ko' | 'en' } | null;
  pbkdf2Iterations: number;
  jobIntervalMs: number;
  videoFetch: boolean;
  githubFetch: boolean;
  /** 공공데이터포털 인증키 (공공기관 실제 공고). 없으면 그 기능만 꺼진다 */
  dataGoKrKey: string;
  https: boolean;
}

export function readConfig(env: NodeJS.ProcessEnv): ServerConfig {
  const email = (env.DMI_OWNER_EMAIL ?? '').trim().toLowerCase();
  const password = env.DMI_OWNER_PASSWORD ?? '';
  return {
    port: Number(env.PORT ?? 8787),
    host: env.HOST ?? '0.0.0.0',
    dataDir: env.DATA_DIR ?? '/data',
    webDir: env.WEB_DIR ?? 'apps/web/dist',
    migrationsDir: env.MIGRATIONS_DIR ?? 'apps/api/migrations',
    modelDir: env.DMI_MODEL_DIR ?? '/opt/models',
    embedder: env.DMI_EMBEDDER === 'e5' ? 'e5' : 'hash',
    // 러너는 같은 컨테이너 안 자식 프로세스: 실행할 때마다 새 비밀을 만들어 넘긴다
    runnerToken: randomBytes(32).toString('hex'),
    runner: {
      enabled: env.DMI_LLM !== 'fake' && Boolean(env.CLAUDE_CODE_OAUTH_TOKEN),
      script: env.RUNNER_SCRIPT ?? 'apps/runner/dist/runner.mjs',
      claudeBin: env.CLAUDE_BIN ?? 'claude',
      model: env.CLAUDE_MODEL ?? 'haiku',
      answerModel: env.CLAUDE_ANSWER_MODEL ?? 'sonnet',
    },
    owner: email && password.length >= 8 ? { email, password, name: env.DMI_OWNER_NAME ?? email.split('@')[0]!, locale: env.DMI_OWNER_LOCALE === 'en' ? 'en' : 'ko' } : null,
    pbkdf2Iterations: Number(env.PBKDF2_ITERATIONS ?? 100_000),
    jobIntervalMs: Number(env.DMI_JOB_INTERVAL_MS ?? 5_000),
    videoFetch: env.VIDEO_FETCH !== 'off',
    githubFetch: env.GITHUB_FETCH !== 'off',
    dataGoKrKey: (env.DATA_GO_KR_KEY ?? '').trim(),
    https: env.DMI_HTTPS === '1',
  };
}

/** 종량제 API 키가 보이면 시작하지 않는다: 구독이 아닌 돈이 새지 않게 (설계서 6장) */
export function guardBilling(env: NodeJS.ProcessEnv): string | null {
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN) return 'ANTHROPIC_API_KEY가 있으면 구독이 아니라 종량제로 과금될 수 있어 시작하지 않아요. .env에서 지우고 CLAUDE_CODE_OAUTH_TOKEN(claude setup-token)만 두세요.';
  return null;
}

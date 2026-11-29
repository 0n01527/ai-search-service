# syntax=docker/dockerfile:1
# DropMyInfo — 나만의 취업 준비 워크스페이스. 내 PC 전용 이미지 1개 (설계서 8장)
# 빌드: docker compose build   (처음 한 번 인터넷 필요: npm 패키지, Claude CLI, 임베딩 모델 약 120MB)

ARG NODE_VERSION=22

# 1) build: 의존성 → 전체 검사(테스트가 실패하면 이미지가 만들어지지 않는다) → 화면·러너·서버 번들
FROM node:${NODE_VERSION}-bookworm AS build
WORKDIR /src
COPY . .
RUN npm ci --no-audit --no-fund
ARG SKIP_CHECK=0
RUN if [ "$SKIP_CHECK" != "1" ]; then npm run check; fi
RUN npm run build:server

# 2) runtime 의존성: 임베딩(transformers.js)과 Claude CLI만. 모델은 여기서 한 번 받아 이미지에 넣는다
FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
ARG TRANSFORMERS_VERSION=3
# onnxruntime-node가 기본으로 CUDA(GPU) 바이너리를 받으려다 404로 실패한다 → CPU판만 쓴다
ENV npm_config_onnxruntime_node_install_cuda=skip
RUN npm init -y >/dev/null \
 && npm install --omit=dev --no-audit --no-fund @huggingface/transformers@${TRANSFORMERS_VERSION}
RUN node --input-type=module -e "import { env, pipeline } from '@huggingface/transformers'; env.cacheDir = '/opt/models'; const p = await pipeline('feature-extraction', 'Xenova/multilingual-e5-small', { dtype: 'q8' }); const o = await p(['query: 테스트'], { pooling: 'mean', normalize: true }); console.log('e5 ok', o.dims);"

# 3) runtime: root가 아닌 node 사용자, 데이터는 /data 볼륨에만
FROM node:${NODE_VERSION}-bookworm-slim
ENV NODE_ENV=production \
    DATA_DIR=/data \
    WEB_DIR=/app/web \
    MIGRATIONS_DIR=/app/migrations \
    RUNNER_SCRIPT=/app/runner.mjs \
    DMI_MODEL_DIR=/opt/models \
    DMI_EMBEDDER=e5 \
    HOME=/tmp \
    PORT=8787 \
    HOST=0.0.0.0
WORKDIR /app
ARG CLAUDE_CODE_VERSION=latest
# Claude CLI: 구독 토큰(CLAUDE_CODE_OAUTH_TOKEN)으로만 쓴다. 버전을 고정하려면 --build-arg CLAUDE_CODE_VERSION=x.y.z
RUN npm install -g --no-audit --no-fund @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} \
 && claude --version \
 && mkdir -p /data && chown node:node /data
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=deps /opt/models /opt/models
COPY --from=build /src/apps/server/dist/server.mjs /app/server.mjs
COPY --from=build /src/apps/runner/dist/runner.mjs /app/runner.mjs
COPY --from=build /src/apps/web/dist /app/web
COPY --from=build /src/apps/api/migrations /app/migrations
USER node
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--no-warnings=ExperimentalWarning", "/app/server.mjs"]

# 노트북 러너 (Day 24). 빌드 전에 `npm run build -w @dmi/runner`로 dist/runner.mjs를 만든다.
FROM node:22-slim
ENV DISABLE_AUTOUPDATER=1 NODE_ENV=production
# Claude Code CLI: Pro 구독 로그인 정보는 호스트의 ~/.claude를 읽기 전용으로 붙여 쓴다 (API 키 없음)
RUN npm install -g @anthropic-ai/claude-code && useradd -m runner
USER runner
WORKDIR /home/runner/app
COPY --chown=runner apps/runner/dist/runner.mjs ./runner.mjs
CMD ["node", "runner.mjs"]

#!/bin/sh
# Day 4 실험: Docker 안 claude -p가 구독 토큰으로 동작하는가 (노트북에서 실행)
# 사용법: docker run --rm -e CLAUDE_CODE_OAUTH_TOKEN node:22-slim sh -c "npm i -g @anthropic-ai/claude-code && sh /dev/stdin" < scripts/experiments/claude-p-check.sh
claude -p '다음 문장을 JSON {"title":""}으로만 요약해: UDP 소켓의 데이터 경계' --output-format json --model haiku --allowedTools "" | head -c 600

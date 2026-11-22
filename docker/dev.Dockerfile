FROM node:22-slim
WORKDIR /app
# wrangler dev(로컬 프로필)로 화면 + API를 한 번에 띄운다
CMD ["sh", "-c", "npm ci && npm run build -w @dmi/web && npm run db:migrate:local -w @dmi/api && npx -w @dmi/api wrangler dev --env local --ip 0.0.0.0 --port 8787"]

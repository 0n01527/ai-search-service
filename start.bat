@echo off
chcp 65001 >nul
rem DropMyInfo 켜기: Docker Desktop이 켜져 있어야 합니다
cd /d "%~dp0"
if not exist .env (copy .env.example .env >nul & echo .env를 만들었어요. 메모장으로 열어 이메일, 비밀번호, Claude 토큰을 채운 뒤 다시 실행하세요. & notepad .env & exit /b 1)
docker compose up -d --build || (echo Docker Desktop이 켜져 있는지 확인하세요 & pause & exit /b 1)
echo 브라우저에서 http://localhost:8787 을 여세요
start "" http://localhost:8787

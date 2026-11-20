@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist .env copy .env.example .env >nul
echo [DropMyInfo] 컨테이너를 빌드하고 실행합니다...
docker compose up -d --build
if errorlevel 1 (
  echo.
  echo 실행에 실패했어요. Docker Desktop이 켜져 있는지 확인하세요.
  pause
  exit /b 1
)
echo.
docker compose ps
echo.
echo 준비되면 브라우저에서 http://localhost:8000/docs 를 여세요.
pause

@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo [DropMyInfo] 컨테이너를 멈춥니다 (데이터는 유지됩니다)...
docker compose down
pause

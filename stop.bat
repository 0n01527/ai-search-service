@echo off
chcp 65001 >nul
rem 잡도리 끄기 (자료는 볼륨에 그대로 남습니다)
cd /d "%~dp0"
docker compose stop

@echo off
chcp 65001 >nul
:: 관리자 권한이 아니면 관리자 권한으로 다시 실행
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
echo [DropMyInfo] Docker에 필요한 WSL을 설치합니다. 몇 분 걸릴 수 있어요...
wsl --install --no-distribution
echo.
echo 설치가 끝났어요. 컴퓨터를 재부팅한 뒤 Docker Desktop을 실행하세요.
pause

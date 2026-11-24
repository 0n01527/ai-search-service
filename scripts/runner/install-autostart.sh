#!/usr/bin/env bash
# 노트북 러너를 로그인할 때 자동으로 켜기 (Docker 없이). macOS는 launchd, Linux는 systemd 사용자 서비스.
# 미리: 저장소 루트에 runner.env (DMI_URL, RUNNER_TOKEN), `claude` 로그인(Pro), Node 22+
# 다시 실행하면 새 설정으로 바꿔 끼운다. 끄는 법은 docs/operations.md 3절.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="$ROOT/runner.env"
[ -f "$ENV_FILE" ] || { echo "runner.env가 없어요: cp runner.env.example runner.env 후 채우세요"; exit 1; }
grep -q '^RUNNER_TOKEN=.\{32,\}' "$ENV_FILE" || { echo "runner.env의 RUNNER_TOKEN(32자 이상)을 채우세요"; exit 1; }
NODE="$(command -v node)"; CLAUDE="$(command -v claude || true)"
[ -n "$CLAUDE" ] || { echo "claude CLI가 PATH에 없어요"; exit 1; }
npm run build -w @dmi/runner --prefix "$ROOT" >/dev/null
LOG_DIR="$HOME/.dropmyinfo"; mkdir -p "$LOG_DIR"
CMD="$NODE --env-file=$ENV_FILE $ROOT/apps/runner/dist/runner.mjs"

case "$(uname -s)" in
  Darwin)
    PLIST="$HOME/Library/LaunchAgents/com.dropmyinfo.runner.plist"
    mkdir -p "$(dirname "$PLIST")"
    cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.dropmyinfo.runner</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>--env-file=$ENV_FILE</string><string>$ROOT/apps/runner/dist/runner.mjs</string></array>
  <key>EnvironmentVariables</key><dict><key>CLAUDE_BIN</key><string>$CLAUDE</string><key>PATH</key><string>$(dirname "$NODE"):$(dirname "$CLAUDE"):/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$LOG_DIR/runner.log</string>
  <key>StandardErrorPath</key><string>$LOG_DIR/runner.log</string>
</dict></plist>
PL
    launchctl unload "$PLIST" 2>/dev/null || true
    launchctl load "$PLIST"
    echo "macOS launchd에 등록했어요: $PLIST (로그 $LOG_DIR/runner.log)";;
  Linux)
    UNIT="$HOME/.config/systemd/user/dropmyinfo-runner.service"
    mkdir -p "$(dirname "$UNIT")"
    cat > "$UNIT" <<UN
[Unit]
Description=DropMyInfo 노트북 러너
After=network-online.target

[Service]
ExecStart=$CMD
Environment=CLAUDE_BIN=$CLAUDE
Environment=PATH=$(dirname "$NODE"):$(dirname "$CLAUDE"):/usr/bin:/bin
Restart=always
RestartSec=30
StandardOutput=append:$LOG_DIR/runner.log
StandardError=append:$LOG_DIR/runner.log

[Install]
WantedBy=default.target
UN
    systemctl --user daemon-reload
    systemctl --user enable --now dropmyinfo-runner
    echo "systemd 사용자 서비스로 등록했어요: $UNIT (로그 $LOG_DIR/runner.log)";;
  *) echo "Windows는 scripts/runner/install-autostart.ps1을 쓰세요"; exit 1;;
esac

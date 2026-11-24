# 노트북 러너를 Windows 로그인 때 자동으로 켜기 (Docker 없이). 관리자 권한 필요 없음.
# 미리: 저장소 루트에 runner.env (DMI_URL, RUNNER_TOKEN), `claude` 로그인(Pro), Node 22+
# 끄기: schtasks /Delete /TN "DropMyInfo runner" /F
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path "$PSScriptRoot\..\..").Path
$EnvFile = Join-Path $Root 'runner.env'
if (-not (Test-Path $EnvFile)) { throw "runner.env가 없어요: copy runner.env.example runner.env 후 채우세요" }
if (-not (Select-String -Path $EnvFile -Pattern '^RUNNER_TOKEN=.{32,}' -Quiet)) { throw "runner.env의 RUNNER_TOKEN(32자 이상)을 채우세요" }
$Node = (Get-Command node).Source
$Claude = (Get-Command claude).Source
Push-Location $Root; npm run build -w '@dmi/runner' | Out-Null; Pop-Location
$LogDir = Join-Path $HOME '.dropmyinfo'; New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$Log = Join-Path $LogDir 'runner.log'
# 창 없이 돌리고, 끝나면 30초 뒤 다시 (작업 스케줄러의 다시 시작 설정)
$Cmd = "/c set CLAUDE_BIN=$Claude && `"$Node`" --env-file=`"$EnvFile`" `"$Root\apps\runner\dist\runner.mjs`" >> `"$Log`" 2>&1"
$Action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument $Cmd -WorkingDirectory $Root
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -Hidden
Register-ScheduledTask -TaskName 'DropMyInfo runner' -Action $Action -Trigger $Trigger -Settings $Settings -Force | Out-Null
Start-ScheduledTask -TaskName 'DropMyInfo runner'
Write-Host "작업 스케줄러에 등록했어요 (로그 $Log). 끄기: schtasks /Delete /TN `"DropMyInfo runner`" /F"

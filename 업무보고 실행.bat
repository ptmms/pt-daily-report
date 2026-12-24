@echo off
chcp 65001 >nul
title PT Daily Report - close this window to stop
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"
set WRANGLER_SEND_METRICS=false
set CI=1
start "" /min powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 90;$i++){try{$r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:5173/api/health;if($r.StatusCode -eq 200){Start-Process http://127.0.0.1:5173/;break}}catch{};Start-Sleep 1}"
node scripts\dev.mjs
pause
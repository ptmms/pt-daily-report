@echo off
chcp 65001 >nul
title PT Daily Report - close this window to stop
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"
set WRANGLER_SEND_METRICS=false
set CI=1
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
rem Install once, and again when package-lock.json has changed since the last install.
fc /b package-lock.json node_modules\.installed-lock >nul 2>nul
if errorlevel 1 (
  echo Preparing the program. This takes a few minutes the first time...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    if not exist node_modules\wrangler\bin\wrangler.js (
      echo Install failed. Check the internet connection and run this file again.
      pause
      exit /b 1
    )
    echo Could not update. Starting with the version already installed...
  ) else (
    copy /y package-lock.json node_modules\.installed-lock >nul
  )
)
start "" /min powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 90;$i++){try{$r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:5173/api/health;if($r.StatusCode -eq 200){Start-Process http://127.0.0.1:5173/;break}}catch{};Start-Sleep 1}"
node scripts\dev.mjs
pause

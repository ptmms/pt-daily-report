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
node scripts\start.mjs %*
if "%~1"=="--auto" if not errorlevel 1 exit /b 0
pause

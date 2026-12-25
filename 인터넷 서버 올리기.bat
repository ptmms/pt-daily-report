@echo off
chcp 65001 >nul
title PT Daily Report - Cloudflare
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"
set WRANGLER_SEND_METRICS=false
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
node scripts\online.mjs
pause

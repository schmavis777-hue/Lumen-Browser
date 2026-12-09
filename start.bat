@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Lumen Browser
where node >nul 2>nul || (echo Node.js fehlt: https://nodejs.org & pause & exit /b 1)
node --use-system-ca -e "" >nul 2>nul && set "NODE_OPTIONS=--use-system-ca %NODE_OPTIONS%"
set "NODE_USE_SYSTEM_CA=1"
if not exist node_modules (
  echo Erster Start: Abhaengigkeiten werden installiert ...
  call npm install --no-fund || (pause & exit /b 1)
)
call npm start

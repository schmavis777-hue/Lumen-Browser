@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title Lumen Browser - Build

echo.
echo   ==========================================
echo      LUMEN BROWSER  -  Desktop-App bauen
echo   ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [FEHLER] Node.js wurde nicht gefunden.
  echo          Bitte Node.js LTS installieren: https://nodejs.org
  echo.
  pause
  exit /b 1
)
for /f "delims=" %%v in ('node -v') do echo   Node.js %%v gefunden
echo.

rem Zertifikate aus dem Windows-Speicher verwenden. Noetig in Netzwerken/mit Virenscannern,
rem die verschluesselte Verbindungen pruefen ("self-signed certificate in certificate chain").
node --use-system-ca -e "" >nul 2>nul
if not errorlevel 1 (
  set "NODE_OPTIONS=--use-system-ca %NODE_OPTIONS%"
  set "NODE_USE_SYSTEM_CA=1"
  echo   Windows-Zertifikatsspeicher wird verwendet.
  echo.
)

rem Reste eines abgebrochenen Electron-Downloads entfernen
if exist "node_modules\electron" if not exist "node_modules\electron\dist\electron.exe" (
  echo   Unvollstaendige Electron-Installation gefunden, wird neu geladen ...
  rmdir /s /q "node_modules\electron" 2>nul
)

echo [1/4] Abhaengigkeiten installieren (npm install) ...
call npm install --no-fund
if errorlevel 1 goto :installfail

echo.
echo [2/4] Sicherheitsluecken beheben (npm audit fix --force) ...
copy /y package.json package.json.bak >nul
if exist package-lock.json copy /y package-lock.json package-lock.json.bak >nul
call npm audit fix --force --no-fund
rem npm audit meldet einen Fehlercode, wenn Restwarnungen bleiben - das ist kein Abbruchgrund.

echo.
echo [3/4] Windows-App bauen (Installer + portable EXE) ...
call npm run dist
if errorlevel 1 (
  echo.
  echo [HINWEIS] Der Build nach "audit fix --force" ist fehlgeschlagen.
  echo           --force kann Pakete auf inkompatible Versionen heben.
  echo           Stelle die vorherigen Versionen wieder her und baue erneut ...
  copy /y package.json.bak package.json >nul
  if exist package-lock.json.bak copy /y package-lock.json.bak package-lock.json >nul
  call npm install --no-fund
  if errorlevel 1 goto :installfail
echo.
echo [FEHLER] npm install ist fehlgeschlagen.
echo.
echo   Steht oben "self-signed certificate" oder "certificate":
echo     Dein Netzwerk oder Virenscanner prueft verschluesselte Verbindungen.
echo     - Node.js auf die neueste LTS-Version aktualisieren: https://nodejs.org
echo     - Arbeits- oder Schulnetz? In einem anderen Netz versuchen, z. B. Handy-Hotspot,
echo       oder die IT nach dem Firmen-Zertifikat fragen.
echo.
echo   Steht oben "EPERM":
echo     Eine Datei ist gesperrt. Explorer-Fenster im Projektordner und Editoren schliessen,
echo     den Ordner "node_modules" loeschen und build.bat erneut starten.
echo.
pause
exit /b 1

:fail
  call npm run dist
  if errorlevel 1 goto :fail
)

del /q package.json.bak 2>nul
del /q package-lock.json.bak 2>nul

echo.
echo [4/4] Fertig!
echo.
echo   Ergebnis im Ordner "dist":
echo     - LumenBrowser-Setup-*.exe     (Installer)
echo     - LumenBrowser-Portable-*.exe  (ohne Installation)
echo.
if exist "dist" start "" "%~dp0dist"
pause
exit /b 0

:fail
echo.
echo [FEHLER] Der Build ist fehlgeschlagen. Details stehen oben.
echo          Tipp: Ordner "node_modules" loeschen und build.bat erneut starten.
echo.
pause
exit /b 1

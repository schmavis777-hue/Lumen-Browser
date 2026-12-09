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

rem Reste eines abgebrochenen Electron-Downloads entfernen
if exist "node_modules\electron" if not exist "node_modules\electron\dist\electron.exe" if not exist "node_modules\electron\install.js" rmdir /s /q "node_modules\electron" 2>nul

rem ===============================================================
echo [1/4] Abhaengigkeiten installieren (npm install) ...
call npm install --no-fund
if errorlevel 1 goto :installfail

rem ===============================================================
echo.
echo [2/4] Sicherheitsluecken beheben (npm audit fix --force) ...
copy /y package.json package.json.bak >nul
if exist package-lock.json copy /y package-lock.json package-lock.json.bak >nul
call npm audit fix --force --no-fund
rem npm audit meldet einen Fehlercode, wenn Restwarnungen bleiben - das ist kein Abbruchgrund.

rem ===============================================================
echo.
echo [3/4] Windows-Signierwerkzeug vorbereiten ...
call :wincodesign

rem ===============================================================
echo.
echo [4/4] Windows-App bauen (Installer + portable EXE) ...
set "CSC_IDENTITY_AUTO_DISCOVERY=false"
call :dist
if not errorlevel 1 goto :fertig

echo.
echo [HINWEIS] Der Build nach "audit fix --force" ist fehlgeschlagen.
echo           --force kann Pakete auf inkompatible Versionen heben.
echo           Die vorherigen Versionen werden wiederhergestellt und es wird erneut gebaut ...
echo.
copy /y package.json.bak package.json >nul
if exist package-lock.json.bak copy /y package-lock.json.bak package-lock.json >nul
call npm install --no-fund
if errorlevel 1 goto :installfail
call :wincodesign
call :dist
if errorlevel 1 goto :fail

:fertig
del /q package.json.bak 2>nul
del /q package-lock.json.bak 2>nul
echo.
echo   Fertig!
echo.
echo   Ergebnis im Ordner "dist":
echo     - LumenBrowser-Setup-*.exe     (Installer)
echo     - LumenBrowser-Portable-*.exe  (ohne Installation)
echo.
if exist "dist" start "" "%~dp0dist"
pause
exit /b 0


rem ===============================================================
rem  App bauen. Klappt es nicht, noch einmal ohne Bearbeiten der EXE
rem  (dann braucht electron-builder das Signierwerkzeug gar nicht).
rem ===============================================================
:dist
call npm run dist
if not errorlevel 1 exit /b 0
echo.
echo   Zweiter Versuch ohne EXE-Bearbeitung ...
call npx --no-install electron-builder --win -c.win.signAndEditExecutable=false
exit /b %errorlevel%


rem ===============================================================
rem  winCodeSign selbst entpacken, ohne die Mac-Dateien.
rem  Behebt "Cannot create symbolic link : Dem Client fehlt ein
rem  erforderliches Recht" - Windows erlaubt Verknuepfungen nur mit
rem  Admin-Rechten oder Entwicklermodus, fuer Windows-Apps werden die
rem  Mac-Dateien aber gar nicht gebraucht.
rem ===============================================================
:wincodesign
set "WCS=%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0"
if exist "%WCS%\rcedit*.exe" (
  echo         Signierwerkzeug ist bereit.
  exit /b 0
)
set "SEVENZIP=node_modules\7zip-bin\win\x64\7za.exe"
if not exist "%SEVENZIP%" (
  echo         7-Zip aus node_modules fehlt - electron-builder laedt das Werkzeug selbst.
  exit /b 0
)
set "WCS7Z=%TEMP%\winCodeSign-2.6.0.7z"
if exist "%WCS7Z%" del /q "%WCS7Z%"
echo         Lade winCodeSign-2.6.0 ...
curl.exe -L --fail --silent --show-error -o "%WCS7Z%" "https://github.com/electron-userland/electron-builder-binaries/releases/download/winCodeSign-2.6.0/winCodeSign-2.6.0.7z" 2>nul
if not exist "%WCS7Z%" powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/electron-userland/electron-builder-binaries/releases/download/winCodeSign-2.6.0/winCodeSign-2.6.0.7z' -OutFile $env:WCS7Z"
if not exist "%WCS7Z%" (
  echo         Download fehlgeschlagen - electron-builder versucht es selbst.
  exit /b 0
)
if not exist "%WCS%" mkdir "%WCS%"
"%SEVENZIP%" x -y -bd "%WCS7Z%" "-o%WCS%" -xr!darwin >nul 2>nul
del /q "%WCS7Z%" 2>nul
if exist "%WCS%\rcedit*.exe" (
  echo         Signierwerkzeug ist bereit.
) else (
  echo         Entpacken fehlgeschlagen - electron-builder versucht es selbst.
  rmdir /s /q "%WCS%" 2>nul
)
exit /b 0


rem ===============================================================
:installfail
echo.
echo [FEHLER] npm install ist fehlgeschlagen. Details stehen oben.
echo.
echo   Steht oben "EPERM": Eine Datei ist gesperrt. Explorer-Fenster im
echo   Projektordner und Editoren schliessen, den Ordner "node_modules"
echo   loeschen und build.bat erneut starten.
echo.
pause
exit /b 1

:fail
echo.
echo [FEHLER] Der Build ist fehlgeschlagen. Details stehen oben.
echo          Tipp: Ordner "node_modules" loeschen und build.bat erneut starten.
echo.
pause
exit /b 1

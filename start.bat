@echo off
rem IOS Sandbox - lokalni spusteni. Pouziti: start.bat [port] [nobrowser]
setlocal
cd /d "%~dp0"

set "PORT=%~1"
if "%PORT%"=="" set "PORT=5173"
set "URL=http://localhost:%PORT%"

set "SERVER="
where php >nul 2>nul && set "SERVER=php"
if not defined SERVER where node >nul 2>nul && set "SERVER=node"
if not defined SERVER (
  echo Nenalezeno PHP ani Node.js. Nainstaluj jedno z nich a pridej ho do PATH.
  pause
  exit /b 1
)

netstat -ano | findstr /r /c:":%PORT% .*LISTENING" >nul
if not errorlevel 1 (
  echo Port %PORT% uz nekdo pouziva, mozna aplikace uz bezi na %URL%
  echo Jiny port zadas takto: start.bat 8080
  pause
  exit /b 1
)

echo IOS Sandbox bezi na %URL%  ^(server: %SERVER%^)
echo Ukonceni: Ctrl+C nebo zavrenim tohoto okna.

rem Prohlizec se otevre az po chvili, aby server stihl nastartovat.
if /i not "%~2"=="nobrowser" start "" /b cmd /c "ping -n 2 127.0.0.1 >nul & start %URL%"

if "%SERVER%"=="php" (
  php -S localhost:%PORT% -t .
) else (
  node server.js
)
if errorlevel 1 pause

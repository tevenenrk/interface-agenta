@echo off
rem Ustawia zmienna NODE: systemowy Node.js 18+ albo przenosny w folderze runtime\
set "NODE="
set "VB_ROOT=%~dp0.."
if exist "%VB_ROOT%\runtime\node.exe" (
  set "NODE=%VB_ROOT%\runtime\node.exe"
  exit /b 0
)
where node >nul 2>nul
if errorlevel 1 goto :download
node -e "process.exit(+process.versions.node.split('.')[0]>=18?0:1)" >nul 2>nul
if errorlevel 1 goto :download
for /f "delims=" %%i in ('where node') do (
  set "NODE=%%i"
  goto :found
)
:found
exit /b 0
:download
echo Nie znaleziono Node.js 18+ - pobieram przenosna wersje do folderu runtime, ok. 30 MB...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0get-node.ps1" -Dest "%VB_ROOT%\runtime"
if errorlevel 1 exit /b 1
if not exist "%VB_ROOT%\runtime\node.exe" exit /b 1
set "NODE=%VB_ROOT%\runtime\node.exe"
exit /b 0

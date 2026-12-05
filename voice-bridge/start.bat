@echo off
chcp 65001 >nul
title Voice Bridge - Claude Code x Gemini
cd /d "%~dp0"
call "%~dp0scripts\find-node.bat"
if errorlevel 1 goto :fail
"%NODE%" "%~dp0server.js" --open
echo.
echo Serwer zatrzymany.
pause
exit /b 0
:fail
echo.
echo Nie udalo sie przygotowac Node.js. Zainstaluj go recznie: https://nodejs.org  - wersja LTS
pause
exit /b 1

@echo off
chcp 65001 >nul
cd /d "%~dp0"
call "%~dp0scripts\find-node.bat"
if errorlevel 1 goto :fail
"%NODE%" "%~dp0install-hook.js" --uninstall
pause
exit /b 0
:fail
pause
exit /b 1

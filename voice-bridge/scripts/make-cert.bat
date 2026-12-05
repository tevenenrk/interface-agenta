@echo off
chcp 65001 >nul
cd /d "%~dp0.."
if not exist config.json (
  call "%~dp0find-node.bat"
  "%NODE%" -e "require('./lib/config').load()"
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0make-cert.ps1"
pause

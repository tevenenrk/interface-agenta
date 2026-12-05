@echo off
chcp 65001 >nul
title Voice Bridge - Meta Quest
cd /d "%~dp0"
call "%~dp0scripts\find-node.bat"
if errorlevel 1 goto :fail
echo.
echo Przy pierwszym uruchomieniu Windows zapyta o zapore sieciowa:
echo zaznacz siec PRYWATNA i kliknij "Zezwol na dostep".
echo Jesli Quest nie moze sie polaczyc, uruchom scripts\open-firewall.bat
echo.
"%NODE%" "%~dp0server.js" --open --quest
echo.
echo Serwer zatrzymany.
pause
exit /b 0
:fail
echo.
echo Nie udalo sie przygotowac Node.js. Zainstaluj go recznie: https://nodejs.org  - wersja LTS
pause
exit /b 1

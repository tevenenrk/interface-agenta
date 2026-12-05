@echo off
rem Otwiera port 8766 (Voice Bridge dla Meta Quest) w zaporze Windows - tylko dla sieci lokalnej.
net session >nul 2>&1
if errorlevel 1 (
  echo Potrzebne uprawnienia administratora - zaraz pojawi sie pytanie UAC...
  powershell -NoProfile -Command "Start-Process -FilePath \"%~f0\" -Verb RunAs"
  exit /b
)
netsh advfirewall firewall delete rule name="Voice Bridge (Quest)" >nul 2>&1
netsh advfirewall firewall add rule name="Voice Bridge (Quest)" dir=in action=allow protocol=TCP localport=8766 remoteip=localsubnet profile=any
if errorlevel 1 (
  echo Nie udalo sie dodac reguly.
) else (
  echo Gotowe: port 8766 otwarty dla urzadzen w sieci lokalnej.
)
echo.
echo Jesli Quest nadal nie laczy sie: Panel sterowania - Zapora Windows Defender -
echo Zezwalaj aplikacji... - sprawdz, czy "Node.js JavaScript Runtime" nie jest zablokowany.
pause

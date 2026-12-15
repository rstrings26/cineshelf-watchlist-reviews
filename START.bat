@echo off
rem Double-click to start the database and the website.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\start-app.ps1"
echo.
echo You can close this window. Use STOP.bat to shut everything down.
pause

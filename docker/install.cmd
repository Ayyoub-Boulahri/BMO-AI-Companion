@echo off
rem Double-click this to install BMO on Windows (runs install.ps1).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
pause

@echo off
rem Safety board auto backup - uninstall
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0safety-backup.ps1" -Uninstall
echo.
pause

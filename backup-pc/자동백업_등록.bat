@echo off
rem Safety board auto backup - install
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0safety-backup.ps1" -Install
echo.
pause

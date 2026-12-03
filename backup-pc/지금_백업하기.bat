@echo off
rem Safety board backup - run once now
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%APPDATA%\SafetyBoardBackup\safety-backup.ps1" -Run
if errorlevel 1 (echo. & echo FAILED - see backup log in the shared folder) else (echo. & echo OK - backup saved to the shared folder)
echo.
pause

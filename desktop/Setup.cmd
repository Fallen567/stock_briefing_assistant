@echo off
setlocal
cd /d "%~dp0"
python -m venv .venv
if errorlevel 1 goto failed
".venv\Scripts\python.exe" -m pip install -r backend\requirements.txt
if errorlevel 1 goto failed
echo Setup complete. Open PSX Briefing.exe.
pause
exit /b 0
:failed
echo Setup failed. Check Python 3.11 or later and internet access.
pause
exit /b 1

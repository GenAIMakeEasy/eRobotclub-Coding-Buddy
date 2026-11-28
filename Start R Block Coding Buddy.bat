@echo off
rem Windows: double-click to start R Block Coding Buddy. The real work is in start.py.
cd /d "%~dp0"

where py >nul 2>nul
if %errorlevel%==0 goto use_py
where python >nul 2>nul
if %errorlevel%==0 goto use_python
echo Python 3.10 or newer is needed: https://www.python.org/downloads/
pause
exit /b 1

:use_py
py -3 start.py %*
goto finished

:use_python
python start.py %*

:finished
if errorlevel 1 pause

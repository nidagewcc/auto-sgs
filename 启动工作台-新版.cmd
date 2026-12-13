@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto node_missing

if exist "workbench-next\dist-offline\index.html" goto launch

echo First launch: building the new workbench...
pushd "workbench-next"
if not exist "node_modules" call npm install
if errorlevel 1 goto build_fail
call npm run build:offline
if errorlevel 1 goto build_fail
popd

:launch
start "AutoSGS Workbench Control" /min cmd /k node tools\workbench-control.js --open --open-next
exit /b 0

:build_fail
popd
echo.
echo Workbench build failed. Send a screenshot of this window to Claude.
pause
exit /b 1

:node_missing
echo Node.js was not found in PATH. Please install Node.js 22 or newer.
pause
exit /b 1

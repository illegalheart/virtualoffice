@echo off
setlocal
cd /d "%~dp0server"
if exist "..\workers\build.py" (
  node build.cjs || goto fail
)
if not exist "..\workers\dist\office.mjs" goto fail
if not exist "node_modules\ws\package.json" (
  call npm ci --omit=dev --ignore-scripts --no-fund || goto fail
)
node server.cjs
if errorlevel 1 goto fail
exit /b 0
:fail
echo Cannot start VirtualOffice. See README.md.
pause
exit /b 1

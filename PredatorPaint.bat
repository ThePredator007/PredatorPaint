@echo off
set ELECTRON_RUN_AS_NODE=
cd /d "%~dp0"
if not exist "dist\index.html" (
  call npm run build
)
start "" "%~dp0node_modules\electron\dist\electron.exe" .

@echo off
setlocal
cd /d "%~dp0"
set "PREVIEW_PORT=5173"
if exist ".env" for /f "usebackq tokens=1,* delims==" %%A in (".env") do if "%%A"=="VITE_PORT" set "PREVIEW_PORT=%%B"
start "Colbert Holiday Preview Server" cmd.exe /k npm run dev
timeout /t 5 /nobreak >nul
start "" "http://127.0.0.1:%PREVIEW_PORT%/"

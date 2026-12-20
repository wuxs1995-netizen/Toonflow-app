@echo off
setlocal
set "PATH=%USERPROFILE%\.bun\bin;%PATH%"
chcp 65001 >nul
pushd "%~dp0"
if errorlevel 1 (
  echo Failed to enter project directory.
  pause
  exit /b 1
)
rem Bun workspace links require NTFS. Keep the exFAT checkout as the source.
set "runtime=%LOCALAPPDATA%\ToonflowDev\H-work-Toonflow-app"
if not defined TOONFLOW_DATA_DIR set "TOONFLOW_DATA_DIR=%CD%\data"
echo Updating local runtime...
robocopy "%CD%" "%runtime%" /E /XJ /R:1 /W:1 /NFL /NDL /NJH /NJS /NP /XD node_modules .git "%CD%\data" "%CD%\build"
if errorlevel 8 goto failed
if exist "build\" if not exist "%runtime%\build\" (
  mklink /J "%runtime%\build" "%CD%\build" || goto failed
)
cd /d "%runtime%" || goto failed
bun install --frozen-lockfile || goto failed
if /i "%~1"=="--check" (
  bun run dev:web --version || goto failed
) else (
  bun run --no-orphans --parallel dev:server dev:web || goto failed
)
popd
exit /b 0

:failed
popd
if /i not "%~1"=="--check" pause
exit /b 1



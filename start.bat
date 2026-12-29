@echo off
setlocal
set "bunPath=%USERPROFILE%\.bun\bin\bun.exe"
if not exist "%bunPath%" set "bunPath=%LOCALAPPDATA%\local.toonflow.desktop\stable\app\bin\bun.exe"
for %%I in ("%bunPath%") do set "PATH=%%~dpI;%PATH%"
chcp 65001 >nul
where bun >nul 2>&1
if errorlevel 1 (
  echo Bun is required but was not found.
  echo Install it with: powershell -c "irm bun.sh/install.ps1 ^| iex"
  echo Then run start.bat again.
  pause
  exit /b 1
)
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
  rem Bun 1.5 --parallel/--sequential swallows Ctrl+C on Windows; manage both children directly and clean process trees on exit.
  bun -e "const kids = ['apps/server', 'apps/web'].map(cwd => Bun.spawn(['bun', 'run', 'dev'], { cwd, stdin: 'ignore', stdout: 'inherit', stderr: 'inherit' })); let stopping = false; const killAll = () => { for (const p of kids) if (p.exitCode === null) Bun.spawnSync(['taskkill', '/PID', String(p.pid), '/T', '/F'], { stdout: 'ignore', stderr: 'ignore' }); }; const stop = async (code, graceful) => { if (stopping) return; stopping = true; if (graceful) await Promise.race([Promise.all(kids.map(p => p.exited)), Bun.sleep(1500)]); killAll(); process.exit(code); }; const onSignal = () => { if (stopping) { killAll(); process.exit(0); } void stop(0, true); }; process.on('SIGINT', onSignal); process.on('SIGTERM', onSignal); const first = await Promise.race(kids.map(p => p.exited)); await Bun.sleep(50); await stop(first || 1, false);" || goto failed
)
popd
exit /b 0

:failed
popd
if /i not "%~1"=="--check" pause
exit /b 1



@echo off
rem Updates PokeRogue Grafted and rebuilds the desktop app. Close the game before running it.
cd /d "%~dp0"

rem pnpm links the packages by absolute path, so they break when this folder is moved
if exist node_modules if not exist "node_modules\vite\bin\vite.js" (
  echo Removing the broken packages...
  rmdir /s /q node_modules
)

echo Getting the latest version...
git pull --ff-only || goto failed
git submodule update --init --recursive --force --depth 1 || goto failed

echo Installing the packages...
call pnpm install --frozen-lockfile || goto failed

node desktop\build.mjs || goto failed

echo.
pause
exit /b 0

:failed
echo.
echo The update did not finish. See the message above.
pause
exit /b 1

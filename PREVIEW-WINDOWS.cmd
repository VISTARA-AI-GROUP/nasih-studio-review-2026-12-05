@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22 and npm 10 before running this preview.
  pause
  exit /b 1
)
node -e "if(process.versions.node.split('.')[0]!=='22'){console.error('This release is verified on Node.js 22. Please use Node.js 22.12 or newer in the 22.x series.');process.exit(1)}"
if errorlevel 1 (
  pause
  exit /b 1
)
if not exist "node_modules" (
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
if not exist "dist\index.html" (
  call npm run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
set NODE_ENV=production
set PORT=3000
echo Open http://localhost:3000 after the server starts. Keep this window open.
call npm start
pause

@echo off
cd /d "%~dp0"
set "NODE=node"
node -v >nul 2>&1 || set NODE="%ProgramFiles%\nodejs\node.exe"
%NODE% -v >nul 2>&1 && goto start
echo Node.js not found. Installing ...
winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
set NODE="%ProgramFiles%\nodejs\node.exe"
%NODE% -v >nul 2>&1 && goto start
echo Please install Node.js from https://nodejs.org and run this again.
pause
exit /b 1
:start
%NODE% server.js
pause

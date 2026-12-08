@echo off
set "PATH=C:\Program Files\nodejs;%PATH%"
echo ========================================================
echo       AutoQA Enterprise Platform Quick-Start
echo ========================================================
echo.
echo 1. Stopping any stale background Node processes...
taskkill /F /IM node.exe >nul 2>&1

echo 2. Launching AutoQA Backend Server (Port 5000)...
start "AutoQA Backend Server" cmd /k "set PATH=C:\Program Files\nodejs;%%PATH%% && npm run server"

echo Waiting 3 seconds for backend initialization...
timeout /t 3 /nobreak >nul

echo 3. Launching AutoQA Frontend Client (Port 3000)...
start "AutoQA Frontend Client" cmd /k "set PATH=C:\Program Files\nodejs;%%PATH%% && npm run client"

echo.
echo ========================================================
echo   AutoQA is running!
echo   Backend:  http://localhost:5000
echo   Frontend: http://localhost:3000
echo ========================================================
echo Opening browser...
timeout /t 2 /nobreak >nul
start http://localhost:3000

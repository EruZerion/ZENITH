@echo off
setlocal
chcp 65001 >nul
title ZENITH - Launcher

:menu
cls
cd /d "%~dp0"
echo =====================================================
echo    ZENITH - LAUNCHER
echo =====================================================
echo    1. Discord bot   (Python / discord.py)
echo    2. WhatsApp bot  (Node.js / Baileys)
echo    0. Keluar
echo =====================================================
echo.
set "PILIH="
set /p "PILIH=Pilih [1/2/0]: "
if "%PILIH%"=="1" goto discord
if "%PILIH%"=="2" goto whatsapp
if "%PILIH%"=="0" exit /b 0
goto menu

REM =====================================================
REM  1. DISCORD BOT (Python)
REM =====================================================
:discord
pushd "%~dp0discord-bot" 2>nul
if errorlevel 1 (
    echo [X] Folder discord-bot tidak ditemukan.
    popd 2>nul
    pause
    goto menu
)

set "PY=python"
where python >nul 2>nul
if errorlevel 1 set "PY=py"

%PY% --version >nul 2>nul
if errorlevel 1 (
    echo [X] Python tidak ditemukan di PATH.
    echo     Install Python 3.11+ dari https://python.org
    popd
    pause
    goto menu
)

if not exist ".env" (
    echo [!] .env belum ada.
    echo     Jalankan: copy .env.example .env  lalu isi DISCORD_TOKEN.
    popd
    pause
    goto menu
)

%PY% -c "import discord" >nul 2>nul
if errorlevel 1 (
    echo [i] Dependency belum terpasang - menjalankan pip install -r requirements.txt ...
    %PY% -m pip install -r requirements.txt
)

echo.
echo [i] Menjalankan Discord bot... (Ctrl+C untuk berhenti)
echo.
%PY% main.py
popd
echo.
echo Discord bot berhenti.
pause
goto menu

REM =====================================================
REM  2. WHATSAPP BOT (Node.js)
REM =====================================================
:whatsapp
pushd "%~dp0whatsapp-bot" 2>nul
if errorlevel 1 (
    echo [X] Folder whatsapp-bot tidak ditemukan.
    popd 2>nul
    pause
    goto menu
)

where node >nul 2>nul
if errorlevel 1 (
    echo [X] Node.js tidak ditemukan di PATH.
    echo     Install Node.js 18+ dari https://nodejs.org
    popd
    pause
    goto menu
)

if not exist "node_modules" (
    echo [i] node_modules belum ada - menjalankan npm install ...
    call npm install
)

if not exist ".env" (
    echo [!] .env belum ada.
    echo     Jalankan: copy .env.example .env  lalu isi OWNER_NUMBER dan lainnya.
    popd
    pause
    goto menu
)

echo.
echo [i] Menjalankan WhatsApp bot... (scan QR saat pertama kali)
echo.
call npm start
popd
echo.
echo WhatsApp bot berhenti.
pause
goto menu

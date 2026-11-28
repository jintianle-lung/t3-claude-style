@echo off
chcp 65001 >nul
setlocal
set "ELECTRON_RUN_AS_NODE="
cd /d "%~dp0"
echo [*] 启动 T3 Code (Beta) 并挂载 AGY Claude Style ...
node inject.js --launch --relaunch
if errorlevel 1 (
  echo [!] 启动失败，请检查 T3 Code 是否已安装。
  pause
  exit /b 1
)
wscript.exe "%~dp0watch-hidden.vbs"
echo [✓] 已启动 T3 Code (Beta) 并开启后台自动美化守护！
timeout /t 2 >nul

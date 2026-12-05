@echo off
chcp 65001 >nul
setlocal
set "ELECTRON_RUN_AS_NODE="
cd /d "%~dp0"
echo [*] 启动 T3 Code (Beta) 并挂载 T3 Claude Style ...
node bin\cli.js launch --detach
if errorlevel 1 (
  echo [!] 启动或注入失败，可运行 node bin\cli.js doctor 排查。
  pause
  exit /b 1
)
echo [✓] 已启动 T3 Code (Beta) 并开启后台自动美化守护！
timeout /t 2 >nul 2>&1
exit /b 0

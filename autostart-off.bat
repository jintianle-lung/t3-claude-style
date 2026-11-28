@echo off
chcp 65001 >nul
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\T3 Claude Style Watcher.lnk"
if exist "%LNK%" del /f /q "%LNK%"
echo [✓] 已关闭开机自启守护
pause

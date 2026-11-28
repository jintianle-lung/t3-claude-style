@echo off
chcp 65001 >nul
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "LNK=%STARTUP%\T3 Claude Style Watcher.lnk"
powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%LNK%'); $s.TargetPath = 'wscript.exe'; $s.Arguments = '\"%~dp0watch-hidden.vbs\"'; $s.WorkingDirectory = '%~dp0'; $s.Save()"
echo [✓] 已开启开机自启守护：%LNK%
pause

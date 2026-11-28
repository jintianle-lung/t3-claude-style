# T3 Claude Style — Windows PowerShell One-Line Installer
# Usage: irm https://raw.githubusercontent.com/jintianle-lung/t3-claude-style/main/scripts/install.ps1 | iex
$ErrorActionPreference = 'Stop'

$RepoUrl = 'https://github.com/jintianle-lung/t3-claude-style'
$ZipUrl  = "$RepoUrl/archive/refs/heads/main.zip"
$InstallDir = Join-Path $env:USERPROFILE '.t3-claude-style'

Write-Host "`n✦ 正在安装 T3 Claude Style..." -ForegroundColor Cyan

# Check Node.js >= 18
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Error "未检测到 Node.js，请先安装 Node.js >= 18 (https://nodejs.org/)。"
  exit 1
}
$nodeMajor = [int]((node -v).TrimStart('v').Split('.')[0])
if ($nodeMajor -lt 18) {
  Write-Error "当前 Node.js 版本为 $(node -v)，需要 Node.js >= 18。"
  exit 1
}

$tmpZip = Join-Path $env:TEMP "t3-claude-style-$(Get-Random).zip"
$tmpDir = Join-Path $env:TEMP "t3-claude-style-extract-$(Get-Random)"

try {
  Write-Host "[1/3] 下载最新版本 ($ZipUrl)..."
  Invoke-WebRequest -Uri $ZipUrl -OutFile $tmpZip -UseBasicParsing
  Expand-Archive -Path $tmpZip -DestinationPath $tmpDir -Force
  $extracted = Get-ChildItem -Path $tmpDir -Directory | Select-Object -First 1
  if (-not $extracted) { throw "压缩包解压失败" }

  # Preserve existing user config.json if upgrading
  $savedConfig = $null
  $existingCfg = Join-Path $InstallDir 'config.json'
  if (Test-Path $existingCfg) {
    $savedConfig = Get-Content -Path $existingCfg -Raw -Encoding UTF8
  }

  Write-Host "[2/3] 写入目录 $InstallDir ..."
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  Copy-Item -Path (Join-Path $extracted.FullName '*') -Destination $InstallDir -Recurse -Force

  if ($null -ne $savedConfig) {
    Set-Content -Path $existingCfg -Value $savedConfig -Encoding UTF8
  } elseif (-not (Test-Path $existingCfg)) {
    Copy-Item (Join-Path $InstallDir 'config.example.json') $existingCfg -Force
  }

  Write-Host "[3/3] 启动 T3 Claude Style 守护并注入..."
  Start-Process -FilePath "wscript.exe" -ArgumentList "`"$(Join-Path $InstallDir 'watch-hidden.vbs')`"" -WorkingDirectory $InstallDir
  & node (Join-Path $InstallDir 'bin\cli.js') status

  Write-Host "`n[✓] 安装完成！目录：$InstallDir" -ForegroundColor Green
  Write-Host "    • 首次带调试端口启动 T3 Code：双击 launch.bat 或运行 node `"$InstallDir\bin\cli.js`" launch"
  Write-Host "    • 开启开机自启：双击 autostart-on.bat 或运行 node `"$InstallDir\bin\cli.js`" autostart on"
  Write-Host "    • 无痕还原原生：双击 remove.bat 或运行 node `"$InstallDir\bin\cli.js`" remove`n"
} finally {
  Remove-Item -Path $tmpZip -Force -ErrorAction SilentlyContinue
  Remove-Item -Path $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
}

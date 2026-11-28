#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PKG = require(path.join(ROOT, 'package.json'));
const cdp = require(path.join(ROOT, 'cdp.js'));

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

function ensureConfigFile() {
  const cfgPath = path.join(ROOT, 'config.json');
  const examplePath = path.join(ROOT, 'config.example.json');
  if (!fs.existsSync(cfgPath) && fs.existsSync(examplePath)) {
    try {
      fs.copyFileSync(examplePath, cfgPath);
    } catch {}
  }
}

function runNodeScript(scriptName, extraArgs = []) {
  ensureConfigFile();
  const child = spawn(process.execPath, [path.join(ROOT, scriptName), ...extraArgs], {
    stdio: 'inherit',
    cwd: ROOT,
  });
  child.on('exit', (code, signal) => {
    if (signal) process.exit(1);
    process.exit(code ?? 0);
  });
}

function printHelp() {
  console.log(`
T3 Claude Style v${PKG.version} — T3 Code 零侵入实时视觉美化插件
Zero-mod Claude Warm-Linen UI + Arc 3D Icons + 32x7 Studio Heatmap + Starry Effort Slider

用法 / Usage:
  t3-claude-style <command> [options]

命令 / Commands:
  launch              带 CDP 启动/重启 T3 Code 并开启后台热更新守护（默认推荐）
  watch               仅开启后台热更新守护（每 2 秒自动注入新窗口）
  inject              单次注入当前已打开的 T3 Code 窗口
  remove              一键无痕卸载并还原 T3 Code 原生界面
  status              查看当前 CDP 调试端口、守护进程与配置文件状态
  autostart on|off    开启或关闭开机自启（支持 Windows 启动项 / macOS LaunchAgent）
  -v, --version       显示版本号
  -h, --help          显示帮助信息

示例 / Examples:
  npx github:jintianle-lung/t3-claude-style launch
  t3-claude-style status
  t3-claude-style autostart on
  t3-claude-style remove
`.trim());
}

async function printStatus() {
  const port = cdp.readPort();
  const cfg = cdp.readConfig();
  const pidFile = path.join(ROOT, '.watch.pid');
  let watchPid = null;
  let watchAlive = false;
  if (fs.existsSync(pidFile)) {
    const raw = parseInt(fs.readFileSync(pidFile, 'utf8').trim(), 10);
    if (Number.isInteger(raw) && raw > 0) {
      watchPid = raw;
      try {
        process.kill(raw, 0);
        watchAlive = true;
      } catch {}
    }
  }
  let pageCount = 0;
  if (port) {
    try {
      const pages = await cdp.listPages(port);
      pageCount = pages.length;
    } catch {}
  }
  console.log(`T3 Claude Style v${PKG.version}`);
  console.log(`  安装目录 : ${ROOT}`);
  console.log(`  Node 版本: ${process.version}`);
  console.log(`  CDP 端口 : ${port ? `${port} (${pageCount} 个活跃窗口)` : '未检测到（请用 t3-claude-style launch 启动 T3 Code）'}`);
  console.log(`  守护进程 : ${watchAlive ? `运行中 (PID ${watchPid})` : '未运行'}`);
  console.log(`  当前配色 : ${cfg.palette} | 首页仪表盘: ${cfg.homeLayout} | 滑块风格: ${cfg.effortSliderStyle} | 桌宠: ${cfg.mascot}`);
}

function handleAutostart(mode) {
  if (mode !== 'on' && mode !== 'off') {
    console.error('用法: t3-claude-style autostart on | off');
    process.exit(1);
  }
  if (IS_WIN) {
    const startupDir = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
    const lnkPath = path.join(startupDir, 'T3 Claude Style Watcher.lnk');
    if (mode === 'on') {
      const vbsPath = path.join(ROOT, 'watch-hidden.vbs');
      const psCmd = `$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('${lnkPath.replace(/'/g, "''")}'); $s.TargetPath = 'wscript.exe'; $s.Arguments = '"${vbsPath.replace(/'/g, "''")}"'; $s.WorkingDirectory = '${ROOT.replace(/'/g, "''")}'; $s.Save()`;
      execFileSync('powershell', ['-NoProfile', '-Command', psCmd], { stdio: 'inherit' });
      console.log(`[✓] 已开启 Windows 开机自启：${lnkPath}`);
    } else {
      if (fs.existsSync(lnkPath)) fs.unlinkSync(lnkPath);
      console.log('[✓] 已关闭 Windows 开机自启');
    }
    return;
  }
  if (IS_MAC) {
    const agentsDir = path.join(os.homedir(), 'Library', 'LaunchAgents');
    const plistPath = path.join(agentsDir, 'com.t3claudestyle.watcher.plist');
    if (mode === 'on') {
      fs.mkdirSync(agentsDir, { recursive: true });
      const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.t3claudestyle.watcher</string>
  <key>ProgramArguments</key>
  <array>
    <string>${process.execPath}</string>
    <string>${path.join(ROOT, 'inject.js')}</string>
    <string>--watch</string>
    <string>--replace</string>
  </array>
  <key>WorkingDirectory</key><string>${ROOT}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>
`;
      fs.writeFileSync(plistPath, plist, 'utf8');
      try { execFileSync('launchctl', ['unload', plistPath], { stdio: 'ignore' }); } catch {}
      execFileSync('launchctl', ['load', plistPath], { stdio: 'inherit' });
      console.log(`[✓] 已开启 macOS LaunchAgent 开机自启：${plistPath}`);
    } else {
      try { execFileSync('launchctl', ['unload', plistPath], { stdio: 'ignore' }); } catch {}
      if (fs.existsSync(plistPath)) fs.unlinkSync(plistPath);
      console.log('[✓] 已关闭 macOS 开机自启');
    }
    return;
  }
  console.log('Linux 环境下可将以下命令加入桌面自启或 systemd user service:');
  console.log(`  "${process.execPath}" "${path.join(ROOT, 'inject.js')}" --watch --replace`);
}

const args = process.argv.slice(2);
const cmd = (args[0] || 'launch').toLowerCase();
const rest = args.slice(1);

if (cmd === '-h' || cmd === '--help' || cmd === 'help') {
  printHelp();
} else if (cmd === '-v' || cmd === '--version' || cmd === 'version') {
  console.log(`t3-claude-style v${PKG.version}`);
} else if (cmd === 'launch' || cmd === 'start') {
  runNodeScript('inject.js', ['--launch', '--relaunch', '--watch', '--replace', ...rest]);
} else if (cmd === 'watch') {
  runNodeScript('inject.js', ['--watch', '--replace', ...rest]);
} else if (cmd === 'inject') {
  runNodeScript('inject.js', rest);
} else if (cmd === 'remove' || cmd === 'uninstall' || cmd === 'restore') {
  runNodeScript('remove.js', rest);
} else if (cmd === 'status') {
  printStatus().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
} else if (cmd === 'autostart') {
  handleAutostart((rest[0] || '').toLowerCase());
} else {
  console.error(`未知命令: ${cmd}`);
  printHelp();
  process.exit(1);
}

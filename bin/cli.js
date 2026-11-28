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
const MAC_AGENT_LABEL = 'com.t3claudestyle.watcher';

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildMacPathEnv(nodeExecPath, currentPath = '') {
  const parts = [
    path.dirname(nodeExecPath || process.execPath),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
    ...String(currentPath || '').split(':'),
  ].filter(Boolean);
  return Array.from(new Set(parts)).join(':');
}

function buildMacLaunchAgentPlist({ nodePath, rootDir, logPath, pathEnv }) {
  const injectPath = path.join(rootDir, 'inject.js');
  const resolvedLog = logPath || path.join(rootDir, 'launchd.log');
  const resolvedPathEnv = pathEnv || buildMacPathEnv(nodePath, process.env.PATH);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${escapeXml(MAC_AGENT_LABEL)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${escapeXml(nodePath)}</string>
    <string>${escapeXml(injectPath)}</string>
    <string>--watch</string>
    <string>--replace</string>
    <string>--daemon</string>
  </array>
  <key>WorkingDirectory</key><string>${escapeXml(rootDir)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${escapeXml(resolvedPathEnv)}</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${escapeXml(resolvedLog)}</string>
  <key>StandardErrorPath</key><string>${escapeXml(resolvedLog)}</string>
</dict>
</plist>
`;
}

function getAutostartPaths(platform = process.platform, env = process.env, homedir = os.homedir()) {
  if (platform === 'win32') {
    const startupDir = path.join(
      env.APPDATA || path.join(homedir, 'AppData', 'Roaming'),
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs',
      'Startup'
    );
    return {
      dir: startupDir,
      file: path.join(startupDir, 'T3 Claude Style Watcher.lnk'),
    };
  }
  if (platform === 'darwin') {
    const agentsDir = path.join(homedir, 'Library', 'LaunchAgents');
    return {
      dir: agentsDir,
      file: path.join(agentsDir, `${MAC_AGENT_LABEL}.plist`),
    };
  }
  return { dir: null, file: null };
}

function ensureConfigFile() {
  const cfgPath = path.join(ROOT, 'config.json');
  const examplePath = path.join(ROOT, 'config.example.json');
  if (!fs.existsSync(cfgPath) && fs.existsSync(examplePath)) {
    try {
      fs.copyFileSync(examplePath, cfgPath);
    } catch {}
  }
}

function cleanEnv() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

function runNodeScript(scriptName, extraArgs = []) {
  ensureConfigFile();
  const child = spawn(process.execPath, [path.join(ROOT, scriptName), ...extraArgs], {
    stdio: 'inherit',
    cwd: ROOT,
    env: cleanEnv(),
  });
  child.on('exit', (code, signal) => {
    if (signal) process.exit(1);
    process.exit(code ?? 0);
  });
}

function spawnDetachedWatcher(extraArgs = []) {
  const passthrough = extraArgs.filter((a) => a !== '--detach' && a !== '--bg');
  const watcher = spawn(
    process.execPath,
    [path.join(ROOT, 'inject.js'), '--watch', '--replace', '--daemon', ...passthrough],
    {
      detached: true,
      stdio: 'ignore',
      cwd: ROOT,
      windowsHide: true,
      env: cleanEnv(),
    }
  );
  watcher.unref();
  return watcher;
}

function runLaunchDetached(extraArgs = []) {
  ensureConfigFile();
  const passthrough = extraArgs.filter((a) => a !== '--detach' && a !== '--bg');
  execFileSync(
    process.execPath,
    [path.join(ROOT, 'inject.js'), '--launch', '--relaunch', '--verify', ...passthrough],
    {
      stdio: 'inherit',
      cwd: ROOT,
      env: cleanEnv(),
    }
  );
  const watcher = spawnDetachedWatcher(passthrough);
  console.log(`[✓] 已在后台启动 T3 Claude Style 守护进程 (PID ${watcher.pid})`);
}

function printHelp() {
  console.log(`
T3 Claude Style v${PKG.version} — T3 Code 零侵入实时视觉美化插件（Windows / macOS / Linux）
Zero-mod Claude Warm-Linen UI + Arc 3D Icons + 32x7 Studio Heatmap + Starry Effort Slider

用法 / Usage:
  t3-claude-style <command> [options]

命令 / Commands:
  launch [--detach]   带 CDP 启动/重启 T3 Code 并开启热更新守护（--detach 后台守护）
  watch [--detach]    仅开启热更新守护（每 2 秒自动注入新窗口）
  inject              单次注入当前已打开的 T3 Code 窗口
  remove              一键无痕卸载并还原 T3 Code 原生界面
  status              查看当前系统、T3 应用路径、CDP 端口与守护进程状态
  doctor              输出完整排错诊断报告（含进程、端口文件与最近日志）
  autostart on|off    开启或关闭开机自启（Windows 启动项 / macOS LaunchAgent）
  -v, --version       显示版本号
  -h, --help          显示帮助信息

环境变量 / Environment Overrides:
  T3_APP_PATH         自定义 T3 Code 路径（如 "/Applications/T3 Code (Beta).app"）
  T3_USER_DATA_DIR    自定义 T3 Code 数据目录（包含 DevToolsActivePort）
  T3_CDP_PORT         手动指定远程调试端口号

示例 / Examples:
  npx github:jintianle-lung/t3-claude-style launch
  t3-claude-style launch --detach
  t3-claude-style status
  t3-claude-style doctor
  t3-claude-style autostart on
  t3-claude-style remove
`.trim());
}

function tailLogLines(filePath, maxLines = 12) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).filter(Boolean);
    return lines.slice(-maxLines);
  } catch {
    return [];
  }
}

async function printStatus(verbose = false) {
  const portFile = cdp.resolvePortFile();
  const portFileExists = fs.existsSync(portFile);
  const portCandidates = cdp.readPortCandidates();
  const activeCdp = await cdp.resolveActiveCdp();
  const proc = cdp.detectT3Process();
  const hasCdpFlag = proc.running ? cdp.hasRemoteDebuggingFlag() : false;
  const cfg = cdp.readConfig();
  const install = cdp.findT3Install();
  const autoInfo = getAutostartPaths();
  const autostartEnabled = Boolean(autoInfo.file && fs.existsSync(autoInfo.file));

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
      } catch (err) {
        if (err && err.code === 'EPERM') watchAlive = true;
      }
    }
  }

  console.log(`T3 Claude Style v${PKG.version}`);
  console.log(`  系统平台 : ${process.platform} (${process.arch}) · ${os.release()}`);
  console.log(`  安装目录 : ${ROOT}`);
  console.log(`  Node 版本: ${process.version} (${process.execPath}) · WebSocket=${typeof globalThis.WebSocket === 'function' ? 'native' : 'built-in-rfc6455'}`);
  console.log(`  T3 应用  : ${install ? (install.bundlePath || install.executablePath) : '未自动检测到（可设置环境变量 T3_APP_PATH）'}`);
  if (install && install.bundlePath) {
    console.log(`  T3 可执行: ${install.executablePath}`);
  }
  console.log(`  T3 进程  : ${proc.running ? `运行中 (PID ${proc.pids.join(', ')} · CDP参数=${hasCdpFlag ? '已开启' : '未开启'})` : '未运行'}`);
  console.log(`  端口文件 : ${portFile} ${portFileExists ? '(存在)' : '(未生成)'}`);
  if (activeCdp) {
    console.log(`  CDP 端口 : ${activeCdp.port} (${activeCdp.pages.length} 个活跃窗口 · 来源: ${activeCdp.source})`);
  } else {
    const fallbackPort = portCandidates.length > 0 ? portCandidates[0].port : null;
    console.log(
      `  CDP 端口 : ${fallbackPort ? `${fallbackPort} (端口无响应/已过期)` : '未检测到（请用 launch 启动 T3 Code）'}`
    );
  }
  console.log(`  守护进程 : ${watchAlive ? `运行中 (PID ${watchPid})` : '未运行'}`);
  console.log(`  开机自启 : ${autoInfo.file ? (autostartEnabled ? `已开启 (${autoInfo.file})` : '未开启') : 'Linux 请使用 systemd user service'}`);
  console.log(`  当前配色 : ${cfg.palette} | 首页仪表盘: ${cfg.homeLayout} | 滑块风格: ${cfg.effortSliderStyle} | 桌宠: ${cfg.mascot}`);

  if (verbose) {
    console.log('\n--- 详细诊断 / Diagnostics ---');
    console.log('  候选端口文件:');
    for (const p of cdp.getPortFileCandidates()) {
      const exists = fs.existsSync(p);
      let summary = '不存在';
      if (exists) {
        try {
          const st = fs.statSync(p);
          const firstLine = fs.readFileSync(p, 'utf8').split(/\r?\n/)[0].trim();
          summary = `port=${firstLine} mtime=${new Date(st.mtimeMs).toISOString()}`;
        } catch (e) {
          summary = `读取失败: ${e.message}`;
        }
      }
      console.log(`    - ${p} [${summary}]`);
    }
    if (proc.entries && proc.entries.length > 0) {
      console.log('  检测到的主进程:');
      for (const e of proc.entries) {
        console.log(`    - PID ${e.pid}: ${e.args}`);
      }
    }
    const watchLog = tailLogLines(path.join(ROOT, 'watch.log'), 12);
    if (watchLog.length > 0) {
      console.log('  最近 watch.log:');
      for (const l of watchLog) console.log(`    ${l}`);
    } else {
      console.log('  最近 watch.log: (空或尚未生成)');
    }
    if (IS_MAC) {
      const launchdLog = tailLogLines(path.join(ROOT, 'launchd.log'), 8);
      if (launchdLog.length > 0) {
        console.log('  最近 launchd.log:');
        for (const l of launchdLog) console.log(`    ${l}`);
      }
    }
  }
}

function handleAutostart(mode) {
  if (mode !== 'on' && mode !== 'off') {
    console.error('用法: t3-claude-style autostart on | off');
    process.exit(1);
  }
  if (IS_WIN) {
    const { file: lnkPath } = getAutostartPaths('win32');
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
    const { dir: agentsDir, file: plistPath } = getAutostartPaths('darwin');
    const uid = typeof process.getuid === 'function' ? process.getuid() : 501;
    const domain = `gui/${uid}`;
    const serviceTarget = `${domain}/${MAC_AGENT_LABEL}`;

    if (mode === 'on') {
      fs.mkdirSync(agentsDir, { recursive: true });
      const plist = buildMacLaunchAgentPlist({
        nodePath: process.execPath,
        rootDir: ROOT,
      });
      fs.writeFileSync(plistPath, plist, 'utf8');
      try {
        execFileSync('launchctl', ['bootout', serviceTarget], { stdio: 'ignore' });
      } catch {
        try {
          execFileSync('launchctl', ['unload', plistPath], { stdio: 'ignore' });
        } catch {}
      }
      try {
        execFileSync('launchctl', ['bootstrap', domain, plistPath], { stdio: 'inherit' });
      } catch {
        execFileSync('launchctl', ['load', '-w', plistPath], { stdio: 'inherit' });
      }
      console.log(`[✓] 已开启 macOS LaunchAgent 开机自启：${plistPath}`);
    } else {
      try {
        execFileSync('launchctl', ['bootout', serviceTarget], { stdio: 'ignore' });
      } catch {}
      try {
        execFileSync('launchctl', ['unload', plistPath], { stdio: 'ignore' });
      } catch {}
      if (fs.existsSync(plistPath)) fs.unlinkSync(plistPath);
      console.log('[✓] 已关闭 macOS 开机自启');
    }
    return;
  }
  console.log('Linux 环境下可将以下命令加入桌面自启或 systemd user service:');
  console.log(`  "${process.execPath}" "${path.join(ROOT, 'inject.js')}" --watch --replace --daemon`);
}

function main() {
  const args = process.argv.slice(2);
  const cmd = (args[0] || 'launch').toLowerCase();
  const rest = args.slice(1);
  const detach = rest.includes('--detach') || rest.includes('--bg');

  if (cmd === '-h' || cmd === '--help' || cmd === 'help') {
    printHelp();
  } else if (cmd === '-v' || cmd === '--version' || cmd === 'version') {
    console.log(`t3-claude-style v${PKG.version}`);
  } else if (cmd === 'launch' || cmd === 'start') {
    if (detach) {
      runLaunchDetached(rest);
    } else {
      runNodeScript('inject.js', ['--launch', '--relaunch', '--watch', '--replace', ...rest]);
    }
  } else if (cmd === 'watch') {
    if (detach) {
      ensureConfigFile();
      const watcher = spawnDetachedWatcher(rest);
      console.log(`[✓] 已在后台启动 T3 Claude Style 守护进程 (PID ${watcher.pid})`);
    } else {
      runNodeScript('inject.js', ['--watch', '--replace', ...rest]);
    }
  } else if (cmd === 'inject') {
    runNodeScript('inject.js', rest);
  } else if (cmd === 'remove' || cmd === 'uninstall' || cmd === 'restore') {
    runNodeScript('remove.js', rest);
  } else if (cmd === 'status' || cmd === 'doctor') {
    const verbose = cmd === 'doctor' || rest.includes('--verbose') || rest.includes('-v');
    printStatus(verbose).catch((e) => {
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
}

if (require.main === module) {
  main();
}

module.exports = {
  MAC_AGENT_LABEL,
  escapeXml,
  buildMacPathEnv,
  buildMacLaunchAgentPlist,
  getAutostartPaths,
};

// Inject T3 Claude Style (t3-claude-style) into every open T3 Code window over CDP.
//
//   node inject.js                  one-shot: inject now and exit
//   node inject.js --watch          daemon mode: auto-inject into new/reloaded windows
//                                   and hot-reload style.css / *.js / config.json
//   node inject.js --launch         launch T3 Code with --remote-debugging-port=0
//                                   (add --relaunch to restart a running instance without CDP;
//                                    add --verify to wait for CDP & confirm live injection;
//                                    combine with --watch to launch and stay watching)
const fs = require('fs');
const path = require('path');
const {
  IS_WIN,
  IS_MAC,
  PID_FILE,
  CONFIG_FILE,
  SETTING_BINDING,
  readConfig,
  readPort,
  resolveActiveCdp,
  detectT3Process,
  findT3Install,
  hasRemoteDebuggingFlag,
  launchT3WithCdp,
  activateMacApp,
  relaunchT3WithCdp,
  formatCdpUnavailableMessage,
  CdpSession,
  buildInjectExpression,
} = require('./cdp');

const WATCH = process.argv.includes('--watch');
const LAUNCH = process.argv.includes('--launch');
const RELAUNCH = process.argv.includes('--relaunch');
const VERIFY = process.argv.includes('--verify');
const DAEMON = process.argv.includes('--daemon');
const REPLACE_EXISTING = process.argv.includes('--replace');
const EXIT_ON_HOST_CLOSE_FLAG = process.argv.includes('--exit-on-host-close');
const LOG_FILE = path.join(__dirname, 'watch.log');

function log(...args) {
  const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  try {
    console.log(line);
  } catch {}
  if (WATCH) {
    try {
      const stat = fs.existsSync(LOG_FILE) ? fs.statSync(LOG_FILE) : null;
      if (stat && stat.size > 1024 * 1024) fs.writeFileSync(LOG_FILE, '');
      fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${line}\n`);
    } catch {}
  }
}

function shortTitle(page) {
  const t = page.title || page.url;
  return t.length > 60 ? t.slice(0, 57) + '...' : t;
}

function updateConfigSetting(key, value) {
  const validators = {
    language: (v) => v === 'zh-CN' || v === 'zh-TW' || v === 'en' || v === 'ja',
    palette: (v) => v === 'claude' || v === 'obsidian' || v === 'host',
    homeLayout: (v) => v === 'studio' || v === 'off',
    homeRipple: (v) => typeof v === 'boolean',
    composerRestyle: (v) => typeof v === 'boolean',
    mascot: (v) => v === 'crab' || v === 'off',
    effortSliderStyle: (v) =>
      v === 'chatgpt' || v === 'galaxy' || v === 'comet' || v === 'claude' || v === 'native',
    effortAccent: (v) => typeof v === 'boolean',
    smoothCaret: (v) => typeof v === 'boolean',
    sidebarRestyle: (v) => typeof v === 'boolean',
    autoRelaunchWithCdp: (v) => typeof v === 'boolean',
    exitOnHostClose: (v) => typeof v === 'boolean',
  };
  if (!Object.prototype.hasOwnProperty.call(validators, key) || !validators[key](value)) return false;
  const next = { ...readConfig(), [key]: value };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2) + '\n');
  return true;
}

async function waitForActiveCdp(timeoutMs = 12000, requirePages = true) {
  const deadline = Date.now() + timeoutMs;
  let lastFound = null;
  while (Date.now() < deadline) {
    const active = await resolveActiveCdp();
    if (active) {
      lastFound = active;
      if (!requirePages || active.pages.length > 0) return active;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return lastFound;
}

async function evaluateInjection(session, expression) {
  const result = await session.evaluate(expression);
  if (result?.status !== 'ok' || !result.state) {
    throw new Error(`主题初始化未完成 (${result?.status || '无状态'})`);
  }
  return result;
}

async function injectOnce(preResolvedActive = null) {
  const active = preResolvedActive || (await resolveActiveCdp());
  if (!active) {
    const proc = detectT3Process();
    const port = readPort();
    throw new Error(formatCdpUnavailableMessage({ running: proc.running, port }));
  }
  if (active.pages.length === 0) {
    throw new Error(`T3 Code 调试端口 ${active.port} 未发现可注入窗口（若在 macOS 上关闭了窗口，请先点开 T3 Code 主窗口）`);
  }
  const expr = buildInjectExpression();
  log(`[+] T3 Code 调试端口 ${active.port}（来源: ${active.source}），发现 ${active.pages.length} 个窗口`);
  for (const page of active.pages) {
    const session = await CdpSession.connect(page.webSocketDebuggerUrl);
    try {
      const res = await evaluateInjection(session, expr);
      log(`[✓] ${shortTitle(page)} (t3-claude-style ${res.version} · 状态: ${res.status})`);
    } finally {
      session.close();
    }
  }
}

async function launchWithCdp() {
  const install = findT3Install();
  const existing = await resolveActiveCdp();
  if (existing && existing.pages.length > 0) {
    log(`[✓] T3 Code 已在调试端口 ${existing.port} 运行 (${existing.pages.length} 个窗口)`);
    if (VERIFY) await injectOnce(existing);
    return;
  }

  // On macOS, T3 Code stays alive in the Dock with 0 windows after Cmd+W.
  // If CDP is already active, simply activate the app to reopen a window instead of killing it.
  if (IS_MAC && existing && existing.pages.length === 0 && install) {
    log(`[*] T3 Code 已在调试端口 ${existing.port} 后台驻留，正在唤起主窗口...`);
    activateMacApp(install);
    const activeAfterWake = await waitForActiveCdp(6000, true);
    if (activeAfterWake && activeAfterWake.pages.length > 0) {
      log(`[✓] 已唤起 T3 Code 主窗口 (${activeAfterWake.pages.length} 个窗口)`);
      if (VERIFY) await injectOnce(activeAfterWake);
      return;
    }
  }

  const proc = detectT3Process();
  if (proc.running) {
    if (!RELAUNCH) {
      throw new Error(
        `T3 Code 正在运行但未开启 CDP 端口（PID: ${proc.pids.join(', ')}）。请运行 node inject.js --launch --relaunch 自动重启。`
      );
    }
    log('[*] 正在温和关闭当前 T3 Code 并以 --remote-debugging-port=0 重新启动...');
    const res = await relaunchT3WithCdp({ port: 0, install });
    if (!res.relaunched) {
      throw new Error(`自动重启失败 (${res.reason})，请手动完全退出 T3 Code（macOS 按 Cmd+Q）后重试`);
    }
    log('[✓] 已重新启动 T3 Code（正在等待 CDP 调试端口就绪...）');
  } else {
    const ok = launchT3WithCdp({ port: 0, install });
    if (!ok) {
      const hint = IS_MAC
        ? '未找到 T3 Code.app（/Applications 或 ~/Applications）。可设置环境变量 T3_APP_PATH="/Applications/T3 Code (Beta).app" 后重试。'
        : IS_WIN
        ? '未找到 T3 Code (Beta).exe，请检查安装目录或设置环境变量 T3_APP_PATH 后重试。'
        : '未找到 T3 Code 可执行文件，请设置环境变量 T3_APP_PATH 或手动以 --remote-debugging-port=0 启动。';
      throw new Error(hint);
    }
    log('[✓] 已以 --remote-debugging-port=0 启动 T3 Code（正在等待窗口与调试端口就绪...）');
  }

  // Wait for CDP to come up; on macOS, if `open -na` didn't forward --remote-debugging-port,
  // automatically fall back to direct binary execution so the flag is guaranteed to reach argv.
  if (VERIFY || !WATCH) {
    let active = await waitForActiveCdp(IS_MAC ? 8000 : 12000, true);
    if (IS_MAC && (!active || active.pages.length === 0) && install) {
      const afterProc = detectT3Process();
      const hasFlag = hasRemoteDebuggingFlag();
      if (!hasFlag || !active) {
        log('[↻] macOS open -na 未检测到活跃 CDP 端口，正在切换直连二进制模式重启...');
        if (afterProc.running) {
          await relaunchT3WithCdp({ port: 0, install, directBinary: true });
        } else {
          launchT3WithCdp({ port: 0, install, directBinary: true });
        }
        active = await waitForActiveCdp(10000, true);
      }
    }
    if (!active || active.pages.length === 0) {
      const afterProc = detectT3Process();
      const manualCmd =
        IS_MAC && install
          ? `"${install.executablePath}" --remote-debugging-port=9222`
          : 'node bin/cli.js doctor';
      throw new Error(
        `T3 Code 启动后 10 秒内未检测到活跃 CDP 端口` +
          `${afterProc.running ? `（进程已运行 PID: ${afterProc.pids.join(', ')}，hasCdpFlag=${hasRemoteDebuggingFlag()}）` : '（未检测到 T3 Code 主进程）'}。` +
          `可先完全退出 T3 Code 后在终端执行诊断：node bin/cli.js doctor，或尝试手动启动：${manualCmd}`
      );
    }
    if (VERIFY) {
      await injectOnce(active);
    }
  }
}

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

function releasePidFile() {
  try {
    if (fs.readFileSync(PID_FILE, 'utf8').trim() === String(process.pid)) {
      fs.unlinkSync(PID_FILE);
    }
  } catch {}
}

function acquireLock() {
  try {
    const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8'), 10);
    if (pid && pid !== process.pid && isAlive(pid)) {
      if (REPLACE_EXISTING) {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {}
        const deadline = Date.now() + 2000;
        while (Date.now() < deadline && isAlive(pid)) {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
        if (isAlive(pid)) {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {}
        }
      } else {
        const stopHint = IS_WIN ? 'remove.bat' : IS_MAC ? 'macos/remove.command 或 t3-claude-style remove' : 't3-claude-style remove';
        console.error(`[!] 守护进程已在运行 (PID ${pid})。如需重启请先运行 ${stopHint} 或附加 --replace`);
        process.exit(1);
      }
    }
  } catch {}
  fs.writeFileSync(PID_FILE, String(process.pid));
  process.on('exit', releasePidFile);
}

function getWatchExitSignals(opts = {}) {
  const isWin = opts.isWin !== undefined ? opts.isWin : IS_WIN;
  const isDaemon = opts.isDaemon !== undefined ? opts.isDaemon : DAEMON || !process.stdout.isTTY;
  if (isWin) return ['SIGINT', 'SIGTERM', 'SIGBREAK'];
  // Detached/background daemons must NOT exit on SIGHUP when Terminal.app closes!
  return isDaemon ? ['SIGINT', 'SIGTERM'] : ['SIGINT', 'SIGTERM', 'SIGHUP'];
}

async function watch() {
  acquireLock();
  try {
    fs.writeFileSync(LOG_FILE, '');
  } catch {}
  const isDaemonMode = DAEMON || !process.stdout.isTTY;
  log(`[*] T3 Claude Style 守护模式启动 (PID ${process.pid} · ${process.platform}${isDaemonMode ? ' · daemon' : ''})，每 2 秒检查一次窗口`);

  const attached = new Map();
  let currentConfig = readConfig();
  let expr = buildInjectExpression(currentConfig);
  let shuttingDown = false;
  let tickTimer = null;
  let reloadTimer = null;
  let watcher = null;

  function closeAllSessions() {
    for (const [k, entry] of attached.entries()) {
      if (entry && entry.session) {
        try {
          entry.session.onClose = null;
          entry.session.close();
        } catch {}
      }
      attached.delete(k);
    }
  }

  function shutdown(code = 0, reason = '') {
    if (shuttingDown) return;
    shuttingDown = true;
    if (reason) log(`[*] 守护进程退出: ${reason}`);
    if (tickTimer) clearTimeout(tickTimer);
    if (reloadTimer) clearTimeout(reloadTimer);
    if (watcher) {
      try {
        watcher.close();
      } catch {}
    }
    closeAllSessions();
    releasePidFile();
    process.exit(code);
  }

  const exitSignals = getWatchExitSignals({ isWin: IS_WIN, isDaemon: isDaemonMode });
  for (const sig of exitSignals) {
    process.on(sig, () => shutdown(0, `收到信号 ${sig}`));
  }
  if (!IS_WIN && isDaemonMode) {
    process.on('SIGHUP', () => {});
  }

  async function apply(entry) {
    if (entry.scriptId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId })
        .catch(() => {});
      entry.scriptId = null;
    }
    const res = await entry.session
      .send('Page.addScriptToEvaluateOnNewDocument', { source: expr })
      .catch(() => ({ identifier: null }));
    entry.scriptId = res && res.identifier ? res.identifier : null;
    return evaluateInjection(entry.session, expr);
  }

  async function attach(page) {
    attached.set(page.id, null);
    try {
      const session = await CdpSession.connect(page.webSocketDebuggerUrl);
      const entry = { session, scriptId: null };
      attached.set(page.id, entry);
      session.onClose = () => {
        attached.delete(page.id);
        log(`[-] 窗口已关闭: ${shortTitle(page)}`);
      };
      await session.send('Page.enable').catch(() => {});
      session.on('Runtime.bindingCalled', ({ name, payload }) => {
        if (name !== SETTING_BINDING) return;
        try {
          const { key, value } = JSON.parse(payload);
          if (updateConfigSetting(key, value)) {
            currentConfig = readConfig();
            expr = buildInjectExpression(currentConfig);
            log(`[⚙] 设置已保存: ${key} = ${JSON.stringify(value)}`);
          }
        } catch {}
      });
      await session.send('Runtime.enable');
      await session.send('Runtime.addBinding', { name: SETTING_BINDING }).catch(() => {});
      const res = await apply(entry);
      hadAttachedWindow = true;
      log(`[✓] 已注入 t3-claude-style: ${shortTitle(page)} (${res.status})`);
    } catch (err) {
      const entry = attached.get(page.id);
      if (entry) {
        if (entry.scriptId) {
          await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }).catch(() => {});
        }
        entry.session.close();
      }
      attached.delete(page.id);
      log(`[!] 注入失败，稍后重试: ${shortTitle(page)} — ${err.message}`);
    }
  }

  let busy = false;
  let lastPort = null;
  let hadAttachedWindow = false;
  let consecutivePortFailures = 0;
  let noCdpRunningTicks = 0;
  let warnedNoCdpSig = '';
  let relaunchedPidSig = '';
  let lastRelaunchAt = 0;

  async function tick() {
    if (busy || shuttingDown) return;
    busy = true;
    let nextDelayMs = 2000;
    try {
      const active = await resolveActiveCdp();
      const port = active ? active.port : null;
      const pages = active ? active.pages : null;

      if (port && pages !== null) {
        consecutivePortFailures = 0;
        noCdpRunningTicks = 0;
        warnedNoCdpSig = '';
        if (port !== lastPort) {
          closeAllSessions();
          log(`[+] 连接到 T3 Code 调试端口 ${port}（来源: ${active.source}）`);
          lastPort = port;
        }
        await Promise.all(pages.filter((p) => !attached.has(p.id)).map((p) => attach(p)));
      } else {
        consecutivePortFailures++;
        if (consecutivePortFailures >= 3 && lastPort !== null) {
          closeAllSessions();
          lastPort = null;
        }
        const proc = detectT3Process();
        const shouldExit = EXIT_ON_HOST_CLOSE_FLAG || currentConfig.exitOnHostClose === true;
        if (shouldExit && hadAttachedWindow && attached.size === 0 && consecutivePortFailures >= 3 && !proc.running) {
          shutdown(0, 'T3 Code 已关闭');
          return;
        }
        if (proc.running) {
          noCdpRunningTicks++;
          const pidSig = proc.pids.slice().sort((a, b) => a - b).join(',');
          if (noCdpRunningTicks >= 3) {
            if (!hasRemoteDebuggingFlag()) {
              if (warnedNoCdpSig !== pidSig) {
                warnedNoCdpSig = pidSig;
                log(`[!] ${formatCdpUnavailableMessage({ running: true, port: readPort() })}`);
              }
              if (currentConfig.autoRelaunchWithCdp && relaunchedPidSig !== pidSig && Date.now() - lastRelaunchAt >= 60000) {
                relaunchedPidSig = pidSig;
                lastRelaunchAt = Date.now();
                log('[↻] 正在温和重启 T3 Code 并开启 CDP...');
                const res = await relaunchT3WithCdp({ port: 0 });
                log(res.relaunched ? '[✓] 已重启 T3 Code，等待就绪...' : `[!] 重启未完成: ${res.reason}`);
              }
            }
          }
        } else if (consecutivePortFailures >= 3) {
          nextDelayMs = 4000;
        }
      }
    } finally {
      busy = false;
      if (!shuttingDown) tickTimer = setTimeout(tick, nextDelayMs);
    }
  }

  try {
    watcher = fs.watch(__dirname, (_, filename) => {
      if (!filename || !/\.(css|js|json)$/i.test(filename) || filename.startsWith('.')) return;
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(async () => {
        try {
          delete require.cache[require.resolve('./cdp')];
          delete require.cache[require.resolve('./t3-usage-loader')];
          const freshCdp = require('./cdp');
          currentConfig = freshCdp.readConfig();
          expr = freshCdp.buildInjectExpression(currentConfig);
        } catch (err) {
          log(`[!] 读取文件失败: ${err.message}`);
          return;
        }
        let n = 0;
        for (const entry of attached.values()) {
          if (!entry) continue;
          try {
            await apply(entry);
            n++;
          } catch (err) {
            log(`[!] 热更新失败: ${err.message}`);
          }
        }
        log(`[↻] ${filename} 已变更，已热更新 ${n} 个窗口`);
      }, 180);
    });
  } catch (err) {
    log(`[!] 文件热监听不可用，已降级为仅定时注入: ${err.message}`);
  }

  process.on('uncaughtException', (err) => log(`[!] 未捕获异常: ${err?.stack || err}`));
  process.on('unhandledRejection', (err) => log(`[!] 未处理 Promise 拒绝: ${err?.stack || err}`));

  await tick();
}

function resolveRunPlan(argv = process.argv) {
  const launch = argv.includes('--launch');
  const watchMode = argv.includes('--watch');
  if (launch && watchMode) return ['launch', 'watch'];
  if (launch) return ['launch'];
  if (watchMode) return ['watch'];
  return ['inject'];
}

async function runMain() {
  const plan = resolveRunPlan(process.argv);
  for (const step of plan) {
    if (step === 'launch') await launchWithCdp();
    else if (step === 'watch') await watch();
    else await injectOnce();
  }
}

if (require.main === module) {
  runMain().catch((err) => {
    console.error(`[✗] ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  evaluateInjection,
  resolveRunPlan,
  getWatchExitSignals,
  updateConfigSetting,
};

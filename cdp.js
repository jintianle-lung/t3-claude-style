// Chrome DevTools Protocol (CDP) helpers for T3 Claude Style (t3-claude-style).
// Zero-mod live injector for T3 Code (Beta) — Node >= 22 (zero external dependencies).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { loadT3UsageRecords } = require('./t3-usage-loader');

const STYLE_ID = 't3-claude-style-css';
const PLUGIN_VERSION = '1.0.0';
const SETTING_BINDING = '__t3ClaudeStyleSetting';
const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';

const APP_DATA = IS_MAC
  ? path.join(os.homedir(), 'Library', 'Application Support')
  : IS_WIN
  ? process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  : process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');

const PORT_FILE = path.join(APP_DATA, 't3code-v2', 'DevToolsActivePort');
const PID_FILE = path.join(__dirname, '.watch.pid');
const CONFIG_FILE = path.join(__dirname, 'config.json');

const DEFAULT_CONFIG = {
  language: 'zh-CN',
  palette: 'claude',
  homeLayout: 'studio',
  homeRipple: true,
  composerRestyle: true,
  mascot: 'crab',
  effortSliderStyle: 'chatgpt',
  effortAccent: true,
  smoothCaret: true,
  sidebarRestyle: true,
  autoRelaunchWithCdp: true,
  exitOnHostClose: false,
  pollIntervalMs: 2000,
};

function readConfig() {
  try {
    return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function readPort() {
  if (process.env.T3_CDP_PORT) return parseInt(process.env.T3_CDP_PORT, 10);
  try {
    const text = fs.readFileSync(PORT_FILE, 'utf8');
    const port = parseInt(text.split(/\r?\n/)[0].trim(), 10);
    return Number.isInteger(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}

async function listPages(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(2000),
  });
  const targets = await res.json();
  return targets.filter(
    (t) =>
      t.type === 'page' &&
      t.webSocketDebuggerUrl &&
      t.url &&
      !t.url.startsWith('devtools://') &&
      !t.url.startsWith('data:')
  );
}

class CdpSession {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
    this.onClose = null;
    this.listeners = new Map();
    ws.addEventListener('message', (evt) => {
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }
      if (msg.method) {
        for (const cb of this.listeners.get(msg.method) || []) cb(msg.params);
        return;
      }
      const p = msg.id && this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    });
    const handleClosed = () => {
      if (this.closed) return;
      this.closed = true;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('CDP connection closed'));
      }
      this.pending.clear();
      if (this.onClose) this.onClose();
    };
    ws.addEventListener('close', handleClosed);
    ws.addEventListener('error', handleClosed);
  }

  static connect(wsUrl, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('CDP connect timeout'));
      }, timeoutMs);
      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve(new CdpSession(ws));
        },
        { once: true }
      );
      ws.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error('CDP connect failed'));
        },
        { once: true }
      );
    });
  }

  send(method, params = {}, timeoutMs = 8000) {
    if (this.closed) return Promise.reject(new Error('CDP connection closed'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timeout`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, callback) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(callback);
  }

  async evaluate(expression, awaitPromise = false) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result ? res.result.value : undefined;
  }

  close() {
    if (!this.closed) this.ws.close();
  }
}

function readCss() {
  return fs.readFileSync(path.join(__dirname, 'style.css'), 'utf8');
}

const RUNTIME_PARTS = ['usage-core.js', 'ripple-core.js', 'mascot-core.js', 'crab-assets.js', 'effort-core.js', 'ui-runtime.js'];

function readRuntimeBundle() {
  return RUNTIME_PARTS.map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
}

function computeHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function buildInjectExpression(customConfig) {
  const config = customConfig || readConfig();
  const css = readCss();
  const bundle = readRuntimeBundle();
  const usageRecords = loadT3UsageRecords();
  const codeHash = computeHash(bundle);
  const payload = {
    ...config,
    binding: SETTING_BINDING,
    codeHash,
    usageRecords,
  };
  return `(() => {
    const css = ${JSON.stringify(css)};
    const applyStyle = () => {
      const targetParent = document.head || document.documentElement;
      if (!targetParent) return;
      let style = document.getElementById(${JSON.stringify(STYLE_ID)});
      if (!style) {
        style = document.createElement('style');
        style.id = ${JSON.stringify(STYLE_ID)};
      }
      if (style.textContent !== css) style.textContent = css;
      if (style.parentNode !== targetParent || targetParent.lastElementChild !== style) {
        targetParent.appendChild(style);
      }
    };

    let status = 'ok';
    let mounted = false;
    const mount = () => {
      if (mounted || !document.documentElement) return;
      mounted = true;
      try {
        if (document.head) applyStyle();
        else document.addEventListener('DOMContentLoaded', applyStyle, { once: true });
        ${bundle}
        if (typeof globalThis.__t3CsUiMain === 'function') {
          globalThis.__t3CsUiMain(${JSON.stringify(payload)});
        }
      } catch (e) {
        status = 'error: ' + (e && e.message ? e.message : String(e));
        if (typeof console !== 'undefined' && console.error) {
          console.error('[t3-claude-style] init error:', e);
        }
      }
    };

    if (document.documentElement) {
      mount();
    } else {
      status = 'deferred';
      const onReady = () => {
        if (document.documentElement) {
          document.removeEventListener('readystatechange', onReady);
          document.removeEventListener('DOMContentLoaded', onReady);
          mount();
        }
      };
      document.addEventListener('readystatechange', onReady);
      document.addEventListener('DOMContentLoaded', onReady);
    }
    const st = window.__t3ClaudeStyle && window.__t3ClaudeStyle.getState ? window.__t3ClaudeStyle.getState() : null;
    return {
      version: ${JSON.stringify(PLUGIN_VERSION)},
      status,
      state: st,
    };
  })()`;
}

const REMOVE_EXPRESSION = `(() => {
  try {
    if (window.__t3ClaudeStyle && typeof window.__t3ClaudeStyle.destroy === 'function') {
      window.__t3ClaudeStyle.destroy();
    }
  } catch (e) {}
  delete window.__t3ClaudeStyle;
  delete globalThis.__t3CsUiMain;
  delete globalThis.__agCsCrabAssets;
  delete globalThis.__agCsMascotCore;
  delete globalThis.__agCsRippleCore;
  delete globalThis.__agCsUsageCore;
  delete globalThis.__agCsEffortCore;
  const root = document.documentElement;
  if (root) {
    [
      'data-t3-cs-style',
      'data-t3-cs-palette',
      'data-t3-cs-home',
      'data-t3-cs-composer',
      'data-t3-cs-sidebar',
      'data-t3-cs-effort-accent',
      'data-t3-cs-effort-style',
      'data-t3-cs-lang',
      'data-t3-cs-canvas-cramped',
    ].forEach((a) => root.removeAttribute(a));
  }
  const nodes = document.querySelectorAll(
    'style#${STYLE_ID}, .t3-cs-home-panel-seat, .t3-cs-ripple-host, .t3-cs-ripple-canvas, .t3-cs-crab, .t3-cs-effort-inline, .t3-cs-effort-popover, .t3-cs-smooth-caret, #t3-cs-settings-sec'
  );
  nodes.forEach((n) => n.remove());
  document.querySelectorAll('[data-t3-cs-effort-wrapped]').forEach((el) => el.removeAttribute('data-t3-cs-effort-wrapped'));
  document.querySelectorAll('[data-t3-cs-crab-anchor]').forEach((el) => el.removeAttribute('data-t3-cs-crab-anchor'));
  document.querySelectorAll('[data-t3-cs-caret-host]').forEach((el) => el.removeAttribute('data-t3-cs-caret-host'));
  document.querySelectorAll('[data-t3-cs-smooth-caret]').forEach((el) => el.removeAttribute('data-t3-cs-smooth-caret'));
  document.querySelectorAll('[data-t3-cs-effort]').forEach((el) => el.removeAttribute('data-t3-cs-effort'));
  return { removed: nodes.length };
})()`;

function cleanChildEnv() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

function detectT3Process() {
  try {
    if (IS_WIN) {
      const out = execFileSync(
        'tasklist',
        ['/FI', 'IMAGENAME eq T3 Code (Beta).exe', '/FO', 'CSV', '/NH'],
        {
          encoding: 'utf8',
          timeout: 3000,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'ignore'],
        }
      );
      const pids = [];
      for (const rawLine of out.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('"')) continue;
        const cols = line.split('","').map((c) => c.replace(/^"|"$/g, ''));
        if (cols.length >= 2 && cols[0].toLowerCase() === 't3 code (beta).exe') {
          const pid = parseInt(cols[1], 10);
          if (Number.isInteger(pid) && pid > 0) pids.push(pid);
        }
      }
      return { running: pids.length > 0, pids };
    }
    return { running: false, pids: [] };
  } catch {
    return { running: false, pids: [] };
  }
}

function findT3Executable() {
  if (IS_WIN) {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const candidates = [
      path.join(localAppData, 'Programs', 't3code', 'T3 Code (Beta).exe'),
      path.join(localAppData, 'Programs', 'T3 Code', 'T3 Code.exe'),
      path.join(progFiles, 'T3 Code', 'T3 Code (Beta).exe'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return null;
  }
  return null;
}

function hasRemoteDebuggingFlag() {
  try {
    if (!IS_WIN) return false;
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "Get-CimInstance Win32_Process -Filter \"Name='T3 Code (Beta).exe'\" | Select-Object -ExpandProperty CommandLine",
      ],
      {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    );
    return /--remote-debugging-port(?:=|\s|$)/i.test(out);
  } catch {
    return false;
  }
}

function removeStalePortFile() {
  try {
    if (fs.existsSync(PORT_FILE)) fs.unlinkSync(PORT_FILE);
  } catch {}
}

function launchT3WithCdp(opts = {}) {
  const cdpPort = Number.isInteger(opts.port) && opts.port >= 0 ? opts.port : 0;
  const flag = `--remote-debugging-port=${cdpPort}`;
  const exePath = opts.appPath || findT3Executable();
  if (!exePath) return false;
  const child = spawn(exePath, [flag], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    env: cleanChildEnv(),
  });
  child.unref();
  return true;
}

async function relaunchT3WithCdp(opts = {}) {
  const waitMs = Number.isInteger(opts.waitMs) && opts.waitMs > 0 ? opts.waitMs : 8000;
  const exePath = opts.appPath || findT3Executable();
  if (!exePath || !fs.existsSync(exePath)) {
    return { relaunched: false, reason: 'executable-not-found' };
  }
  try {
    if (IS_WIN) {
      execFileSync('taskkill', ['/IM', 'T3 Code (Beta).exe'], {
        timeout: 4000,
        windowsHide: true,
        stdio: 'ignore',
      });
    }
  } catch {}

  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    if (!detectT3Process().running) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  if (detectT3Process().running) {
    return { relaunched: false, reason: 'still-running' };
  }
  removeStalePortFile();
  await new Promise((r) => setTimeout(r, 350));
  const launched = launchT3WithCdp({ ...opts, appPath: exePath });
  return { relaunched: launched, reason: launched ? 'ok' : 'launch-failed' };
}

function formatCdpUnavailableMessage({ running, port }) {
  const launchHint = '双击 launch.bat / 桌面快捷方式“T3 Code (AGY Style)”启动';
  if (running) {
    return `检测到 T3 Code 正在运行，但未开启远程调试端口${port ? `（端口 ${port} 无响应）` : ''}。请退出后${launchHint}。`;
  }
  return `未检测到运行中的 T3 Code 调试端口 (${PORT_FILE})。请${launchHint}。`;
}

module.exports = {
  STYLE_ID,
  PLUGIN_VERSION,
  SETTING_BINDING,
  RUNTIME_PARTS,
  PORT_FILE,
  PID_FILE,
  CONFIG_FILE,
  DEFAULT_CONFIG,
  readConfig,
  readPort,
  listPages,
  detectT3Process,
  findT3Executable,
  hasRemoteDebuggingFlag,
  removeStalePortFile,
  launchT3WithCdp,
  relaunchT3WithCdp,
  formatCdpUnavailableMessage,
  CdpSession,
  readCss,
  readRuntimeBundle,
  buildInjectExpression,
  REMOVE_EXPRESSION,
};

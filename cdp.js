// Chrome DevTools Protocol (CDP) helpers for T3 Claude Style (t3-claude-style).
// Zero-mod live injector for T3 Code (Beta) — Node >= 18 (zero external dependencies).
// Cross-platform support: Windows, macOS (Apple Silicon & Intel), Linux.
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { loadT3UsageRecords } = require('./t3-usage-loader');

const STYLE_ID = 't3-claude-style-css';
const PLUGIN_VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version;
const SETTING_BINDING = '__t3ClaudeStyleSetting';
const MAC_BUNDLE_ID = 'com.t3tools.t3code';
const MAC_BUNDLE_IDS = ['com.t3tools.t3code', 'com.t3tools.t3code.dev'];
const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const IS_LINUX = process.platform === 'linux';

const USER_DATA_DIR_NAMES = [
  't3code-v2',
  'T3 Code (Beta)',
  'T3 Code (Alpha)',
  'T3 Code (Nightly)',
  'T3 Code',
  't3code',
  't3code-dev',
  'T3 Code (Dev)',
];

// Minimal zero-dependency RFC 6455 loopback WebSocket client for Node 18/20
// where globalThis.WebSocket is not yet enabled by default.
class LoopbackWebSocket {
  constructor(wsUrl) {
    this.url = wsUrl;
    this.readyState = 0; // CONNECTING
    this.socket = null;
    this._listeners = new Map();
    this._rxBuf = Buffer.alloc(0);
    this._fragOpcode = 0;
    this._fragChunks = [];
    this._closedEmitted = false;
    this._connect();
  }

  addEventListener(type, fn, opts) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push({ fn, once: Boolean(opts && opts.once) });
  }

  _emit(type, evt) {
    const list = this._listeners.get(type);
    if (!list || list.length === 0) return;
    const copy = list.slice();
    this._listeners.set(
      type,
      list.filter((item) => !item.once)
    );
    for (const item of copy) {
      try {
        item.fn(evt);
      } catch {}
    }
  }

  _emitCloseOnce() {
    if (this._closedEmitted) return;
    this._closedEmitted = true;
    this.readyState = 3; // CLOSED
    this._emit('close', {});
  }

  _connect() {
    let parsed;
    try {
      parsed = new URL(this.url);
    } catch (err) {
      queueMicrotask(() => {
        this._emit('error', { error: err });
        this._emitCloseOnce();
      });
      return;
    }

    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      hostname: parsed.hostname,
      port: Number(parsed.port) || 80,
      path: `${parsed.pathname || '/'}${parsed.search || ''}`,
      method: 'GET',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': key,
        'Sec-WebSocket-Version': '13',
      },
    });

    req.on('upgrade', (res, socket, head) => {
      if (this.readyState === 3) {
        socket.destroy();
        return;
      }
      this.socket = socket;
      this.readyState = 1; // OPEN
      socket.setNoDelay(true);
      socket.on('data', (chunk) => this._onData(chunk));
      socket.on('error', (err) => {
        this._emit('error', { error: err });
        this._emitCloseOnce();
      });
      socket.on('close', () => this._emitCloseOnce());
      socket.on('end', () => this._emitCloseOnce());
      this._emit('open', {});
      if (head && head.length > 0) this._onData(head);
    });

    req.on('response', (res) => {
      res.resume();
      this._emit('error', { error: new Error(`WebSocket upgrade rejected (${res.statusCode})`) });
      this._emitCloseOnce();
    });

    req.on('error', (err) => {
      this._emit('error', { error: err });
      this._emitCloseOnce();
    });

    req.end();
  }

  _writeFrame(opcode, payloadBuf) {
    if (!this.socket || this.readyState !== 1) return;
    const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(String(payloadBuf), 'utf8');
    const len = payload.length;
    let headerLen = 2;
    if (len >= 126 && len <= 65535) headerLen = 4;
    else if (len > 65535) headerLen = 10;

    const frame = Buffer.allocUnsafe(headerLen + 4 + len);
    frame[0] = 0x80 | (opcode & 0x0f);
    if (len < 126) {
      frame[1] = 0x80 | len;
    } else if (len <= 65535) {
      frame[1] = 0x80 | 126;
      frame.writeUInt16BE(len, 2);
    } else {
      frame[1] = 0x80 | 127;
      frame.writeBigUInt64BE(BigInt(len), 2);
    }
    const mask = crypto.randomBytes(4);
    mask.copy(frame, headerLen);
    const dataOffset = headerLen + 4;
    for (let i = 0; i < len; i++) {
      frame[dataOffset + i] = payload[i] ^ mask[i & 3];
    }
    try {
      this.socket.write(frame);
    } catch {}
  }

  send(data) {
    this._writeFrame(0x1, Buffer.from(String(data), 'utf8'));
  }

  close() {
    if (this.readyState === 3) return;
    if (this.socket && this.readyState === 1) {
      try {
        this._writeFrame(0x8, Buffer.alloc(0));
      } catch {}
      try {
        this.socket.end();
      } catch {}
    }
    this._emitCloseOnce();
  }

  _onData(chunk) {
    this._rxBuf = this._rxBuf.length === 0 ? chunk : Buffer.concat([this._rxBuf, chunk]);
    while (this._rxBuf.length >= 2) {
      const b0 = this._rxBuf[0];
      const b1 = this._rxBuf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this._rxBuf.length < 4) return;
        payloadLen = this._rxBuf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this._rxBuf.length < 10) return;
        payloadLen = Number(this._rxBuf.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this._rxBuf.length < offset + maskLen + payloadLen) return;

      let payload = this._rxBuf.subarray(offset + maskLen, offset + maskLen + payloadLen);
      if (masked) {
        const mask = this._rxBuf.subarray(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) unmasked[i] = payload[i] ^ mask[i & 3];
        payload = unmasked;
      } else {
        payload = Buffer.from(payload);
      }
      this._rxBuf = this._rxBuf.subarray(offset + maskLen + payloadLen);

      if (opcode === 0x8) {
        this.close();
        return;
      }
      if (opcode === 0x9) {
        this._writeFrame(0xa, payload);
        continue;
      }
      if (opcode === 0xa) continue;

      if (opcode !== 0x0) {
        if (fin) {
          if (opcode === 0x1) this._emit('message', { data: payload.toString('utf8') });
        } else {
          this._fragOpcode = opcode;
          this._fragChunks = [payload];
        }
      } else if (this._fragOpcode) {
        this._fragChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(this._fragChunks);
          const op = this._fragOpcode;
          this._fragOpcode = 0;
          this._fragChunks = [];
          if (op === 0x1) this._emit('message', { data: full.toString('utf8') });
        }
      }
    }
  }
}

function createWebSocket(wsUrl) {
  if (typeof globalThis.WebSocket === 'function') {
    return new globalThis.WebSocket(wsUrl);
  }
  return new LoopbackWebSocket(wsUrl);
}

function getAppDataDir(platform = process.platform, env = process.env, homedir = os.homedir()) {
  if (platform === 'darwin') {
    return path.join(homedir, 'Library', 'Application Support');
  }
  if (platform === 'win32') {
    return env.APPDATA || path.join(homedir, 'AppData', 'Roaming');
  }
  return env.XDG_CONFIG_HOME || path.join(homedir, '.config');
}

function getPortFileCandidates(opts = {}) {
  const platform = opts.platform || process.platform;
  const env = opts.env || process.env;
  const homedir = opts.homedir || os.homedir();
  const appData = getAppDataDir(platform, env, homedir);
  const candidates = [];
  if (env.T3_USER_DATA_DIR) {
    candidates.push(path.join(env.T3_USER_DATA_DIR, 'DevToolsActivePort'));
  }
  for (const dirName of USER_DATA_DIR_NAMES) {
    const p = path.join(appData, dirName, 'DevToolsActivePort');
    if (!candidates.includes(p)) candidates.push(p);
  }
  return candidates;
}

function resolvePortFile(opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  const candidates = getPortFileCandidates(opts);
  let bestPath = null;
  let bestMtime = -1;
  for (const filePath of candidates) {
    try {
      const stat = fsImpl.statSync(filePath);
      if (stat && stat.isFile() && stat.mtimeMs > bestMtime) {
        bestMtime = stat.mtimeMs;
        bestPath = filePath;
      }
    } catch {}
  }
  return bestPath || candidates[0];
}

const APP_DATA = getAppDataDir();
const PORT_FILE = resolvePortFile();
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

function readPortCandidates(opts = {}) {
  const env = opts.env || process.env;
  const fsImpl = opts.fsImpl || fs;
  const results = [];
  const seenPorts = new Set();

  if (env.T3_CDP_PORT) {
    const parsed = parseInt(env.T3_CDP_PORT, 10);
    if (Number.isInteger(parsed) && parsed > 0) {
      results.push({ port: parsed, source: 'env:T3_CDP_PORT', filePath: null, mtimeMs: Date.now() });
      seenPorts.add(parsed);
    }
  }

  const candidates = getPortFileCandidates(opts);
  const existing = [];
  for (const filePath of candidates) {
    try {
      const stat = fsImpl.statSync(filePath);
      if (stat && stat.isFile()) {
        existing.push({ filePath, mtimeMs: stat.mtimeMs || 0 });
      }
    } catch {}
  }
  existing.sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const item of existing) {
    try {
      const text = fsImpl.readFileSync(item.filePath, 'utf8');
      const port = parseInt(text.split(/\r?\n/)[0].trim(), 10);
      if (Number.isInteger(port) && port > 0 && !seenPorts.has(port)) {
        seenPorts.add(port);
        results.push({ port, source: item.filePath, filePath: item.filePath, mtimeMs: item.mtimeMs });
      }
    } catch {}
  }
  return results;
}

function readPort(opts = {}) {
  const list = readPortCandidates(opts);
  return list.length > 0 ? list[0].port : null;
}

function httpGetJson(urlStr, timeoutMs = 2000) {
  if (typeof globalThis.fetch === 'function') {
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
    return fetch(urlStr, signal ? { signal } : undefined).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
  }
  return new Promise((resolve, reject) => {
    const req = http.get(urlStr, { timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error('HTTP timeout'));
    });
    req.on('error', reject);
  });
}

async function listPages(port, timeoutMs = 2000) {
  const targets = await httpGetJson(`http://127.0.0.1:${port}/json/list`, timeoutMs);
  if (!Array.isArray(targets)) return [];
  return targets.filter(
    (t) =>
      t.type === 'page' &&
      t.webSocketDebuggerUrl &&
      t.url &&
      !t.url.startsWith('devtools://') &&
      !t.url.startsWith('data:')
  );
}

function parseLsofListeningPorts(output) {
  const ports = new Set();
  for (const rawLine of String(output || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !/LISTEN/i.test(line)) continue;
    // Matches 127.0.0.1:50099 (LISTEN), [::1]:50099 (LISTEN), localhost:9222 (LISTEN), *:9222 (LISTEN)
    const m = line.match(/(?:127\.0\.0\.1|\[::1\]|localhost|\*):(\d+)\s+\(LISTEN\)/i);
    if (m) {
      const port = parseInt(m[1], 10);
      if (Number.isInteger(port) && port > 0 && port <= 65535) ports.add(port);
    }
  }
  return Array.from(ports);
}

function queryUnixListeningPorts(pids) {
  if (!Array.isArray(pids) || pids.length === 0) return [];
  try {
    const out = execFileSync(
      'lsof',
      ['-nP', '-iTCP', '-sTCP:LISTEN', '-a', '-p', pids.join(',')],
      {
        encoding: 'utf8',
        timeout: 2500,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    );
    return parseLsofListeningPorts(out);
  } catch {
    return [];
  }
}

async function probeCdpPort(port, timeoutMs = 1200) {
  try {
    const pages = await listPages(port, timeoutMs);
    return { ok: true, port, pages };
  } catch {
    return { ok: false, port, pages: [] };
  }
}

async function resolveActiveCdp(opts = {}) {
  // 1. Check env override + all existing DevToolsActivePort files (newest first)
  const candidates = readPortCandidates(opts);
  const tried = new Set();

  for (const item of candidates) {
    tried.add(item.port);
    const probe = await probeCdpPort(item.port, 1600);
    if (probe.ok) {
      return { port: item.port, pages: probe.pages, source: item.source };
    }
  }

  // 2. macOS / Linux fallback: check explicit --remote-debugging-port=NNNN in ps args
  //    or listening loopback TCP sockets owned by the T3 Code main PID via lsof.
  if ((IS_MAC || IS_LINUX) && !opts.skipProcessProbe) {
    try {
      const entries = parsePsOutput(queryUnixPs(), process.platform);
      for (const entry of entries) {
        if (entry.cdpPort && !tried.has(entry.cdpPort)) {
          tried.add(entry.cdpPort);
          const probe = await probeCdpPort(entry.cdpPort, 1200);
          if (probe.ok) {
            return { port: entry.cdpPort, pages: probe.pages, source: `ps:pid:${entry.pid}` };
          }
        }
      }
      const mainPids = entries.map((e) => e.pid);
      if (mainPids.length > 0) {
        const ports = queryUnixListeningPorts(mainPids);
        for (const port of ports) {
          if (tried.has(port)) continue;
          tried.add(port);
          // Verify it is actually a Chromium/Electron CDP endpoint before accepting
          try {
            const ver = await httpGetJson(`http://127.0.0.1:${port}/json/version`, 900);
            if (ver && (ver.webSocketDebuggerUrl || ver.Browser)) {
              const probe = await probeCdpPort(port, 1200);
              if (probe.ok) {
                return { port, pages: probe.pages, source: `lsof:pid:${mainPids.join(',')}` };
              }
            }
          } catch {}
        }
      }
    } catch {}
  }

  return null;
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
      const ws = createWebSocket(wsUrl);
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
      'data-t3-cs-effort-stealth',
      'data-t3-cs-lang',
      'data-t3-cs-os',
      'data-t3-cs-canvas-cramped',
      'data-t3-cs-home-density',
    ].forEach((a) => root.removeAttribute(a));
  }
  const nodes = document.querySelectorAll(
    'style#${STYLE_ID}, .t3-cs-home-panel-seat, .t3-cs-ripple-host, .t3-cs-ripple-canvas, .t3-cs-crab, .t3-cs-effort-inline, .t3-cs-effort-floating, .t3-cs-effort-popover, .t3-cs-smooth-caret, .t3-cs-arc-svg, .t3-cs-arc-bubble, .t3-cs-arc-inline-host, #t3-cs-settings-sec'
  );
  document.querySelectorAll('[data-t3-cs-draft-branch-in-composer]').forEach((node) => {
    node.removeAttribute('data-t3-cs-draft-branch-in-composer');
  });
  nodes.forEach((n) => n.remove());
  [
    'data-t3-cs-effort-wrapped',
    'data-t3-cs-crab-anchor',
    'data-t3-cs-caret-host',
    'data-t3-cs-smooth-caret',
    'data-t3-cs-effort',
    'data-t3-cs-split',
    'data-t3-cs-effort-zone',
    'data-t3-cs-model-zone',
    'data-t3-cs-home-stage',
    'data-t3-cs-stealth-popup',
    'data-t3-cs-arc-host',
    'data-t3-cs-arc-sig',
    'data-t3-cs-arc-hidden',
    'data-t3-cs-arc-btn',
    'data-t3-cs-arc-foot-btn',
  ].forEach((attr) => {
    document.querySelectorAll('[' + attr + ']').forEach((el) => el.removeAttribute(attr));
  });
  return { removed: nodes.length };
})()`;

function cleanChildEnv() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

const WIN_EXE_NAMES = new Set(['t3 code (beta).exe', 't3 code.exe', 't3 code (alpha).exe', 't3 code (nightly).exe', 't3code.exe']);

function parseTasklistCsv(output) {
  const pids = [];
  for (const rawLine of String(output || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.startsWith('"')) continue;
    const cols = line.split('","').map((c) => c.replace(/^"|"$/g, ''));
    if (cols.length >= 2 && WIN_EXE_NAMES.has(cols[0].toLowerCase())) {
      const pid = parseInt(cols[1], 10);
      if (Number.isInteger(pid) && pid > 0) pids.push(pid);
    }
  }
  return pids;
}

// Excludes Chromium helpers AND T3 Code's ELECTRON_RUN_AS_NODE backend/worker subprocesses
// which share the main .app binary path (server/dist/bin.mjs, acp-mcp-bridge, recovery/snapshot workers).
const UNIX_HELPER_RE = /(?:Helper(?:\s*\([^)]*\))?\.app|\s--type=(?:renderer|gpu-process|utility|zygote|crashpad-handler|broker)|chrome_crashpad_handler|crashpad|ShipIt|Squirrel|--require\b[^\n]*compileCache|apps\/server\/dist\/|server\.asar|acp-mcp-bridge|--bootstrap-fd\b|DesktopBackendRecoveryWorker|GlobalShiftShortcutWorker|SnapShotAccessibilityWorker|RegionSnapShotWorker|t3-resource-monitor)/i;
const UNIX_SELF_RE = /(?:t3-claude-style|inject\.js|remove\.js|bin\/cli\.js|\bnode\b[^\n]*t3-claude-style)/i;
const MAC_T3_MAIN_RE = /(?:T3\s*Code[^/\n]*\.app\/Contents\/MacOS\/|\/t3code(?:\s|$))/i;
const LINUX_T3_MAIN_RE = /(?:\/t3code(?:\s|$)|\/t3-code(?:\s|$)|T3\s*Code(?:\s*\([^)]*\))?\.AppImage)/i;

function parsePsOutput(output, platform = process.platform) {
  const entries = [];
  const mainRe = platform === 'darwin' ? MAC_T3_MAIN_RE : LINUX_T3_MAIN_RE;
  for (const rawLine of String(output || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^(\d+)\s+(.+)$/);
    if (!m) continue;
    const pid = parseInt(m[1], 10);
    const args = m[2].trim();
    if (!Number.isInteger(pid) || pid <= 0) continue;
    if (UNIX_SELF_RE.test(args)) continue;
    if (!mainRe.test(args)) continue;
    if (UNIX_HELPER_RE.test(args)) continue;
    const portMatch = args.match(/--remote-debugging-port(?:=|\s+)(\d+)/i);
    const parsedPort = portMatch ? parseInt(portMatch[1], 10) : null;
    entries.push({
      pid,
      args,
      hasCdpFlag: /--remote-debugging-port(?:=|\s|$)/i.test(args),
      cdpPort: Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : null,
    });
  }
  return entries;
}

function queryUnixPs() {
  return execFileSync('ps', ['-axo', 'pid=,args='], {
    encoding: 'utf8',
    timeout: 3000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function detectT3Process() {
  try {
    if (IS_WIN) {
      const out = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const pids = parseTasklistCsv(out);
      return { running: pids.length > 0, pids };
    }
    if (IS_MAC || IS_LINUX) {
      const entries = parsePsOutput(queryUnixPs(), process.platform);
      const pids = entries.map((e) => e.pid);
      return { running: pids.length > 0, pids, entries };
    }
    return { running: false, pids: [] };
  } catch {
    return { running: false, pids: [] };
  }
}

function parsePlistExecutableName(plistText) {
  const m = String(plistText || '').match(
    /<key>\s*CFBundleExecutable\s*<\/key>\s*<string>\s*([^<]+?)\s*<\/string>/i
  );
  return m ? m[1].trim() : null;
}

function resolveMacAppBundle(bundlePath, fsImpl = fs) {
  if (!bundlePath) return null;
  try {
    if (!fsImpl.existsSync(bundlePath)) return null;
    const stat = fsImpl.statSync(bundlePath);
    if (!stat.isDirectory()) {
      return {
        executablePath: bundlePath,
        bundlePath: null,
        appName: path.basename(bundlePath),
      };
    }
    const appName = path.basename(bundlePath, '.app');
    const macOsDir = path.join(bundlePath, 'Contents', 'MacOS');
    const plistPath = path.join(bundlePath, 'Contents', 'Info.plist');
    if (fsImpl.existsSync(plistPath)) {
      const execName = parsePlistExecutableName(fsImpl.readFileSync(plistPath, 'utf8'));
      if (execName) {
        const candidate = path.join(macOsDir, execName);
        if (fsImpl.existsSync(candidate)) {
          return { executablePath: candidate, bundlePath, appName };
        }
      }
    }
    if (fsImpl.existsSync(macOsDir)) {
      const files = fsImpl.readdirSync(macOsDir).filter((f) => !f.startsWith('.'));
      if (files.length > 0) {
        return { executablePath: path.join(macOsDir, files[0]), bundlePath, appName };
      }
    }
    return { executablePath: bundlePath, bundlePath, appName };
  } catch {
    return null;
  }
}

function scanMacApplicationsDirs(homedir, fsImpl = fs) {
  const roots = ['/Applications', path.join(homedir, 'Applications')];
  const matches = [];
  for (const dir of roots) {
    try {
      if (!fsImpl.existsSync(dir)) continue;
      for (const entry of fsImpl.readdirSync(dir)) {
        if (/^t3\s*code.*\.app$/i.test(entry)) {
          matches.push(path.join(dir, entry));
        }
      }
    } catch {}
  }
  return matches;
}

function findT3Install(opts = {}) {
  const platform = opts.platform || process.platform;
  const env = opts.env || process.env;
  const homedir = opts.homedir || os.homedir();
  const fsImpl = opts.fsImpl || fs;

  const customPath = opts.appPath || env.T3_APP_PATH;
  if (customPath) {
    if (platform === 'darwin' && customPath.endsWith('.app')) {
      const resolved = resolveMacAppBundle(customPath, fsImpl);
      if (resolved) return resolved;
    } else if (fsImpl.existsSync(customPath)) {
      return {
        executablePath: customPath,
        bundlePath: null,
        appName: path.basename(customPath, path.extname(customPath)),
      };
    }
  }

  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(homedir, 'AppData', 'Local');
    const progFiles = env.ProgramFiles || 'C:\\Program Files';
    const candidates = [
      path.join(localAppData, 'Programs', 't3code', 'T3 Code (Beta).exe'),
      path.join(localAppData, 'Programs', 't3code', 'T3 Code.exe'),
      path.join(localAppData, 'Programs', 't3code', 'T3 Code (Nightly).exe'),
      path.join(localAppData, 'Programs', 't3code', 'T3 Code (Alpha).exe'),
      path.join(localAppData, 'Programs', 'T3 Code', 'T3 Code (Beta).exe'),
      path.join(localAppData, 'Programs', 'T3 Code', 'T3 Code.exe'),
      path.join(progFiles, 'T3 Code', 'T3 Code (Beta).exe'),
      path.join(progFiles, 'T3 Code', 'T3 Code.exe'),
    ];
    for (const c of candidates) {
      if (fsImpl.existsSync(c)) {
        return { executablePath: c, bundlePath: null, appName: path.basename(c, '.exe') };
      }
    }
    return null;
  }

  if (platform === 'darwin') {
    const appCandidates = [
      '/Applications/T3 Code (Beta).app',
      '/Applications/T3 Code.app',
      '/Applications/T3 Code (Nightly).app',
      '/Applications/T3 Code (Alpha).app',
      '/Applications/T3Code.app',
      path.join(homedir, 'Applications', 'T3 Code (Beta).app'),
      path.join(homedir, 'Applications', 'T3 Code.app'),
      path.join(homedir, 'Applications', 'T3 Code (Nightly).app'),
      path.join(homedir, 'Applications', 'T3 Code (Alpha).app'),
      path.join(homedir, 'Applications', 'T3Code.app'),
      ...scanMacApplicationsDirs(homedir, fsImpl),
    ];
    const seen = new Set();
    for (const bundle of appCandidates) {
      if (seen.has(bundle)) continue;
      seen.add(bundle);
      const resolved = resolveMacAppBundle(bundle, fsImpl);
      if (resolved) return resolved;
    }
    if (!opts.skipSpotlight) {
      try {
        const query = `${MAC_BUNDLE_IDS.map((id) => `kMDItemCFBundleIdentifier == '${id}'`).join(' || ')} || kMDItemFSName == '*T3 Code*.app'c`;
        const out = execFileSync('mdfind', [query], {
          encoding: 'utf8',
          timeout: 2500,
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        const found = out
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter((b) => b.endsWith('.app') && !b.includes('/.Trash/'));
        // Prefer /Applications and ~/Applications over mounted DMG volumes (/Volumes/)
        found.sort((a, b) => {
          const score = (p) => (p.startsWith('/Applications/') ? 0 : p.startsWith(path.join(homedir, 'Applications')) ? 1 : p.startsWith('/Volumes/') ? 3 : 2);
          return score(a) - score(b);
        });
        for (const bundle of found) {
          const resolved = resolveMacAppBundle(bundle, fsImpl);
          if (resolved) return resolved;
        }
      } catch {}
    }
    return null;
  }

  // Linux
  const linuxCandidates = [
    '/usr/bin/t3code',
    '/usr/local/bin/t3code',
    '/opt/T3 Code/t3code',
    '/opt/t3code/t3code',
    path.join(homedir, '.local', 'bin', 't3code'),
    path.join(homedir, 'Applications', 't3code.AppImage'),
  ];
  for (const c of linuxCandidates) {
    if (fsImpl.existsSync(c)) {
      return { executablePath: c, bundlePath: null, appName: path.basename(c) };
    }
  }
  if (!opts.skipWhich) {
    for (const binName of ['t3code', 't3-code']) {
      try {
        const found = execFileSync('which', [binName], {
          encoding: 'utf8',
          timeout: 1500,
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        if (found && fsImpl.existsSync(found)) {
          return { executablePath: found, bundlePath: null, appName: binName };
        }
      } catch {}
    }
  }
  return null;
}

function findT3Executable(opts = {}) {
  const install = findT3Install(opts);
  return install ? install.executablePath : null;
}

function hasRemoteDebuggingFlag() {
  try {
    if (IS_WIN) {
      const out = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "Get-CimInstance Win32_Process -Filter \"Name='T3 Code (Beta).exe' OR Name='T3 Code.exe' OR Name='T3 Code (Nightly).exe'\" | Select-Object -ExpandProperty CommandLine",
        ],
        {
          encoding: 'utf8',
          timeout: 3000,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'ignore'],
        }
      );
      return /--remote-debugging-port(?:=|\s|$)/i.test(out);
    }
    if (IS_MAC || IS_LINUX) {
      const entries = parsePsOutput(queryUnixPs(), process.platform);
      return entries.some((e) => e.hasCdpFlag);
    }
    return false;
  } catch {
    return false;
  }
}

function removeStalePortFile(opts = {}) {
  const fsImpl = opts.fsImpl || fs;
  for (const filePath of getPortFileCandidates(opts)) {
    try {
      if (fsImpl.existsSync(filePath)) fsImpl.unlinkSync(filePath);
    } catch {}
  }
}

function buildLaunchSpec(opts = {}) {
  const platform = opts.platform || process.platform;
  const cdpPort = Number.isInteger(opts.port) && opts.port >= 0 ? opts.port : 0;
  const flag = `--remote-debugging-port=${cdpPort}`;
  const install = opts.install || findT3Install({ ...opts, platform });
  if (!install) return null;
  if (platform === 'darwin' && install.bundlePath && !opts.directBinary) {
    return {
      command: 'open',
      args: ['-na', install.bundlePath, '--args', flag],
      install,
      mode: 'open',
    };
  }
  return {
    command: install.executablePath,
    args: [flag],
    install,
    mode: 'direct',
  };
}

function launchT3WithCdp(opts = {}) {
  const spec = buildLaunchSpec(opts);
  if (!spec) return false;
  const child = spawn(spec.command, spec.args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    env: cleanChildEnv(),
  });
  child.unref();
  return true;
}

function activateMacApp(install) {
  if (!IS_MAC || !install) return false;
  try {
    const target = install.bundlePath || install.appName;
    if (!target) return false;
    execFileSync('open', ['-a', target], { timeout: 3000, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function quitT3Gracefully(install, opts = {}) {
  if (IS_WIN) {
    for (const exe of ['T3 Code (Beta).exe', 'T3 Code.exe', 'T3 Code (Nightly).exe', 'T3 Code (Alpha).exe']) {
      try {
        execFileSync('taskkill', ['/IM', exe], {
          timeout: 4000,
          windowsHide: true,
          stdio: 'ignore',
        });
      } catch {}
    }
    return;
  }
  if (IS_MAC) {
    // Prefer direct SIGTERM on the filtered main GUI PID(s): Electron handles SIGTERM
    // gracefully via before-quit WITHOUT triggering macOS Automation TCC permission popups.
    const proc = detectT3Process();
    let signaled = false;
    for (const pid of proc.pids) {
      try {
        process.kill(pid, 'SIGTERM');
        signaled = true;
      } catch {}
    }
    if (opts.useOsascript || !signaled) {
      try {
        execFileSync('osascript', ['-e', `tell application id "${MAC_BUNDLE_ID}" to quit`], {
          timeout: 2500,
          stdio: 'ignore',
        });
      } catch {}
      if (install && install.appName) {
        const safeName = install.appName.replace(/["\\]/g, '');
        try {
          execFileSync('osascript', ['-e', `tell application "${safeName}" to quit`], {
            timeout: 2000,
            stdio: 'ignore',
          });
        } catch {}
      }
    }
    return;
  }
  if (IS_LINUX) {
    const proc = detectT3Process();
    for (const pid of proc.pids) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {}
    }
  }
}

async function relaunchT3WithCdp(opts = {}) {
  const waitMs = Number.isInteger(opts.waitMs) && opts.waitMs > 0 ? opts.waitMs : 10000;
  const install = opts.install || findT3Install(opts);
  if (!install) {
    return { relaunched: false, reason: 'executable-not-found' };
  }

  quitT3Gracefully(install);

  const softDeadline = Date.now() + Math.min(waitMs, 4500);
  while (Date.now() < softDeadline) {
    if (!detectT3Process().running) break;
    await new Promise((r) => setTimeout(r, 200));
  }

  if (IS_MAC && detectT3Process().running) {
    // Retry SIGTERM + optional osascript fallback if before-quit shutdown is still wrapping up
    quitT3Gracefully(install, { useOsascript: true });
    const hardDeadline = Date.now() + Math.max(2500, waitMs - 4500);
    while (Date.now() < hardDeadline) {
      if (!detectT3Process().running) break;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  if (detectT3Process().running) {
    return { relaunched: false, reason: 'still-running' };
  }
  removeStalePortFile();
  await new Promise((r) => setTimeout(r, 350));
  const launched = launchT3WithCdp({ ...opts, install });
  return { relaunched: launched, reason: launched ? 'ok' : 'launch-failed', install };
}

function formatCdpUnavailableMessage({ running, port }, platform = process.platform) {
  const portFile = resolvePortFile({ platform });
  let launchHint;
  if (platform === 'win32') {
    launchHint = '双击 launch.bat 或运行 t3-claude-style launch 启动';
  } else if (platform === 'darwin') {
    launchHint = '双击 macos/launch.command 或在终端运行 node ~/.t3-claude-style/bin/cli.js launch --detach 启动';
  } else {
    launchHint = '在终端运行 t3-claude-style launch 或以 --remote-debugging-port=0 启动 T3 Code';
  }
  if (running) {
    return `检测到 T3 Code 正在运行，但未开启远程调试端口${port ? `（端口 ${port} 无响应）` : ''}。请退出后${launchHint}。`;
  }
  return `未检测到运行中的 T3 Code 调试端口 (${portFile})。请${launchHint}。`;
}

module.exports = {
  STYLE_ID,
  PLUGIN_VERSION,
  SETTING_BINDING,
  MAC_BUNDLE_ID,
  MAC_BUNDLE_IDS,
  IS_MAC,
  IS_WIN,
  IS_LINUX,
  RUNTIME_PARTS,
  USER_DATA_DIR_NAMES,
  APP_DATA,
  PORT_FILE,
  PID_FILE,
  CONFIG_FILE,
  DEFAULT_CONFIG,
  LoopbackWebSocket,
  createWebSocket,
  getAppDataDir,
  getPortFileCandidates,
  resolvePortFile,
  readConfig,
  readPortCandidates,
  readPort,
  listPages,
  parseLsofListeningPorts,
  queryUnixListeningPorts,
  probeCdpPort,
  resolveActiveCdp,
  parseTasklistCsv,
  parsePsOutput,
  queryUnixPs,
  parsePlistExecutableName,
  resolveMacAppBundle,
  scanMacApplicationsDirs,
  detectT3Process,
  findT3Install,
  findT3Executable,
  hasRemoteDebuggingFlag,
  removeStalePortFile,
  buildLaunchSpec,
  launchT3WithCdp,
  activateMacApp,
  quitT3Gracefully,
  relaunchT3WithCdp,
  formatCdpUnavailableMessage,
  CdpSession,
  buildInjectExpression,
  REMOVE_EXPRESSION,
};

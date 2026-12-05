'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const cdp = require('../cdp');
const inject = require('../inject');
const cli = require('../bin/cli');
const usageLoader = require('../t3-usage-loader');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('getAppDataDir resolves platform-specific application support directories', () => {
  assert.equal(
    cdp.getAppDataDir('darwin', {}, '/Users/alice'),
    path.join('/Users/alice', 'Library', 'Application Support')
  );
  assert.equal(
    cdp.getAppDataDir('win32', { APPDATA: 'C:\\Users\\alice\\AppData\\Roaming' }, 'C:\\Users\\alice'),
    'C:\\Users\\alice\\AppData\\Roaming'
  );
  assert.equal(
    cdp.getAppDataDir('linux', { XDG_CONFIG_HOME: '/home/alice/.xdg' }, '/home/alice'),
    '/home/alice/.xdg'
  );
  assert.equal(
    cdp.getAppDataDir('linux', {}, '/home/alice'),
    path.join('/home/alice', '.config')
  );
});

test('getPortFileCandidates & resolvePortFile pick newest DevToolsActivePort across macOS candidates', () => {
  const tmpHome = makeTempDir('t3cs-mac-port-');
  try {
    const appSupport = path.join(tmpHome, 'Library', 'Application Support');
    const dirOld = path.join(appSupport, 't3code-v2');
    const dirNew = path.join(appSupport, 'T3 Code (Alpha)');
    fs.mkdirSync(dirOld, { recursive: true });
    fs.mkdirSync(dirNew, { recursive: true });

    const oldPortFile = path.join(dirOld, 'DevToolsActivePort');
    const newPortFile = path.join(dirNew, 'DevToolsActivePort');
    fs.writeFileSync(oldPortFile, '9221\n/devtools/browser/old\n', 'utf8');
    fs.writeFileSync(newPortFile, '9333\n/devtools/browser/new\n', 'utf8');

    const olderTime = new Date(Date.now() - 60000);
    const newerTime = new Date(Date.now());
    fs.utimesSync(oldPortFile, olderTime, olderTime);
    fs.utimesSync(newPortFile, newerTime, newerTime);

    const resolved = cdp.resolvePortFile({ platform: 'darwin', env: {}, homedir: tmpHome });
    assert.equal(resolved, newPortFile);
    assert.equal(cdp.readPort({ platform: 'darwin', env: {}, homedir: tmpHome }), 9333);

    const allCandidates = cdp.readPortCandidates({ platform: 'darwin', env: {}, homedir: tmpHome });
    assert.deepEqual(allCandidates.map((c) => c.port), [9333, 9221]);

    // Env override takes precedence
    assert.equal(
      cdp.readPort({ platform: 'darwin', env: { T3_CDP_PORT: '9444' }, homedir: tmpHome }),
      9444
    );

    const customDir = path.join(tmpHome, 'custom-t3');
    fs.mkdirSync(customDir, { recursive: true });
    const customPortFile = path.join(customDir, 'DevToolsActivePort');
    fs.writeFileSync(customPortFile, '9555\n', 'utf8');
    const newestTime = new Date(Date.now() + 5000);
    fs.utimesSync(customPortFile, newestTime, newestTime);
    assert.equal(
      cdp.readPort({ platform: 'darwin', env: { T3_USER_DATA_DIR: customDir }, homedir: tmpHome }),
      9555
    );
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('parsePsOutput detects macOS/Linux main processes and excludes Chromium helpers & T3 ELECTRON_RUN_AS_NODE workers', () => {
  const macPs = [
    '  101 /Applications/T3 Code (Beta).app/Contents/MacOS/T3 Code (Beta) --remote-debugging-port=0',
    '  102 /Applications/T3 Code (Beta).app/Contents/Frameworks/T3 Code (Beta) Helper (Renderer).app/Contents/MacOS/T3 Code (Beta) Helper (Renderer) --type=renderer',
    '  103 /Applications/T3 Code (Beta).app/Contents/Frameworks/T3 Code (Beta) Helper (GPU).app/Contents/MacOS/T3 Code (Beta) Helper (GPU) --type=gpu-process',
    '  104 /Applications/T3 Code (Beta).app/Contents/Frameworks/Electron Framework.framework/Helpers/chrome_crashpad_handler',
    '  105 /opt/homebrew/bin/node /Users/alice/.t3-claude-style/inject.js --watch',
    '  106 /Applications/T3 Code.app/Contents/MacOS/T3 Code',
    '  107 /Applications/T3 Code (Beta).app/Contents/MacOS/T3 Code (Beta) --require /Applications/T3 Code (Beta).app/Contents/Resources/app.asar/apps/desktop/dist-electron/compileCache.cjs /Applications/T3 Code (Beta).app/Contents/Resources/app.asar/apps/server/dist/bin.mjs --bootstrap-fd 3',
    '  108 /Applications/T3 Code (Beta).app/Contents/MacOS/T3 Code (Beta) /Applications/T3 Code (Beta).app/Contents/Resources/app.asar/apps/server/dist/bin.mjs acp-mcp-bridge',
    '  109 /Applications/T3 Code (Beta).app/Contents/MacOS/T3 Code (Beta) /Applications/T3 Code (Beta).app/Contents/Resources/app.asar/apps/desktop/dist-electron/backend/DesktopBackendRecoveryWorker.cjs 101 107',
    '  110 /Applications/T3 Code (Nightly).app/Contents/MacOS/T3 Code (Nightly) --remote-debugging-port=9222',
    '  111 /Applications/T3Code.app/Contents/MacOS/T3Code',
  ].join('\n');

  const macEntries = cdp.parsePsOutput(macPs, 'darwin');
  assert.deepEqual(macEntries.map((e) => e.pid), [101, 106, 110, 111]);
  assert.equal(macEntries[0].hasCdpFlag, true);
  assert.equal(macEntries[0].cdpPort, null);
  assert.equal(macEntries[1].hasCdpFlag, false);
  assert.equal(macEntries[2].hasCdpFlag, true);
  assert.equal(macEntries[2].cdpPort, 9222);

  const linuxPs = [
    '  201 /opt/t3code/t3code --remote-debugging-port=9222',
    '  202 /opt/t3code/t3code --type=renderer --field-trial-handle=1',
    '  203 /usr/bin/node /home/alice/.t3-claude-style/bin/cli.js watch',
    '  204 /opt/t3code/t3code /opt/t3code/resources/app.asar/apps/server/dist/bin.mjs --bootstrap-fd 3',
  ].join('\n');
  const linuxEntries = cdp.parsePsOutput(linuxPs, 'linux');
  assert.equal(linuxEntries.length, 1);
  assert.equal(linuxEntries[0].pid, 201);
  assert.equal(linuxEntries[0].hasCdpFlag, true);
  assert.equal(linuxEntries[0].cdpPort, 9222);
});

test('parseLsofListeningPorts parses macOS lsof TCP LISTEN loopback ports', () => {
  const sample = [
    'COMMAND   PID  USER   FD   TYPE             DEVICE SIZE/OFF NODE NAME',
    'T3\\x20Co 101 alice   42u  IPv4 0x1234567890abcdef      0t0  TCP 127.0.0.1:50099 (LISTEN)',
    'T3\\x20Co 101 alice   43u  IPv6 0x1234567890abcde0      0t0  TCP [::1]:9222 (LISTEN)',
    'T3\\x20Co 101 alice   44u  IPv4 0x1234567890abcde1      0t0  TCP 127.0.0.1:50099->127.0.0.1:54321 (ESTABLISHED)',
    'T3\\x20Co 101 alice   45u  IPv4 0x1234567890abcde2      0t0  TCP localhost:9333 (LISTEN)',
  ].join('\n');
  assert.deepEqual(cdp.parseLsofListeningPorts(sample), [50099, 9222, 9333]);
});

test('parseTasklistCsv detects Beta, Release, Alpha, and Nightly Windows T3 Code executables', () => {
  const csv = [
    '"T3 Code (Beta).exe","4120","Console","1","120,000 K"',
    '"T3 Code.exe","5192","Console","1","110,000 K"',
    '"T3 Code (Nightly).exe","6123","Console","1","110,000 K"',
    '"node.exe","9001","Console","1","30,000 K"',
  ].join('\r\n');
  assert.deepEqual(cdp.parseTasklistCsv(csv), [4120, 5192, 6123]);
});

test('resolveMacAppBundle & buildLaunchSpec support open -na and directBinary fallback on macOS', () => {
  const tmpDir = makeTempDir('t3cs-mac-app-');
  try {
    const bundle = path.join(tmpDir, 'T3 Code (Beta).app');
    const macOsDir = path.join(bundle, 'Contents', 'MacOS');
    fs.mkdirSync(macOsDir, { recursive: true });
    const binPath = path.join(macOsDir, 'T3 Code (Beta)');
    fs.writeFileSync(binPath, '#!/bin/sh\n', 'utf8');
    fs.writeFileSync(
      path.join(bundle, 'Contents', 'Info.plist'),
      '<?xml version="1.0"?><plist><dict><key>CFBundleExecutable</key><string>T3 Code (Beta)</string></dict></plist>',
      'utf8'
    );

    const install = cdp.findT3Install({
      platform: 'darwin',
      env: { T3_APP_PATH: bundle },
      skipSpotlight: true,
    });
    assert.ok(install);
    assert.equal(install.bundlePath, bundle);
    assert.equal(install.executablePath, binPath);
    assert.equal(install.appName, 'T3 Code (Beta)');

    const openSpec = cdp.buildLaunchSpec({ platform: 'darwin', install, port: 0 });
    assert.equal(openSpec.command, 'open');
    assert.deepEqual(openSpec.args, ['-na', bundle, '--args', '--remote-debugging-port=0']);
    assert.equal(openSpec.mode, 'open');

    const directSpec = cdp.buildLaunchSpec({ platform: 'darwin', install, port: 0, directBinary: true });
    assert.equal(directSpec.command, binPath);
    assert.deepEqual(directSpec.args, ['--remote-debugging-port=0']);
    assert.equal(directSpec.mode, 'direct');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('LoopbackWebSocket handles RFC 6455 handshake, small/medium/140KB frames, and fragmented replies', async () => {
  function encodeServerFrame(opcode, payload, fin = true) {
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
    const len = buf.length;
    let hdr;
    if (len < 126) {
      hdr = Buffer.from([(fin ? 0x80 : 0) | opcode, len]);
    } else if (len <= 65535) {
      hdr = Buffer.alloc(4);
      hdr[0] = (fin ? 0x80 : 0) | opcode;
      hdr[1] = 126;
      hdr.writeUInt16BE(len, 2);
    } else {
      hdr = Buffer.alloc(10);
      hdr[0] = (fin ? 0x80 : 0) | opcode;
      hdr[1] = 127;
      hdr.writeBigUInt64BE(BigInt(len), 2);
    }
    return Buffer.concat([hdr, buf]);
  }

  const server = http.createServer();
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const accept = crypto
      .createHash('sha1')
      .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    let rx = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      rx = Buffer.concat([rx, chunk]);
      while (rx.length >= 6) {
        const opcode = rx[0] & 0x0f;
        let len = rx[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (rx.length < 8) return;
          len = rx.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (rx.length < 14) return;
          len = Number(rx.readBigUInt64BE(2));
          off = 10;
        }
        if (rx.length < off + 4 + len) return;
        const mask = rx.subarray(off, off + 4);
        const raw = rx.subarray(off + 4, off + 4 + len);
        const out = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) out[i] = raw[i] ^ mask[i & 3];
        rx = rx.subarray(off + 4 + len);
        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode === 0x1) {
          // Reply with a ping + fragmented echo so both ping/pong and fragmentation are exercised
          socket.write(encodeServerFrame(0x9, 'hi'));
          const mid = Math.floor(out.length / 2);
          socket.write(encodeServerFrame(0x1, out.subarray(0, mid), false));
          socket.write(encodeServerFrame(0x0, out.subarray(mid), true));
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const ws = new cdp.LoopbackWebSocket(`ws://127.0.0.1:${port}/devtools/page/test`);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });

    const payloads = ['hello', 'x'.repeat(2048), 'L'.repeat(140000)];
    for (const p of payloads) {
      const reply = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 3000);
        ws.addEventListener(
          'message',
          (evt) => {
            clearTimeout(timer);
            resolve(evt.data);
          },
          { once: true }
        );
        ws.send(p);
      });
      assert.equal(reply.length, p.length);
      assert.equal(reply, p);
    }
    ws.close();
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('formatCdpUnavailableMessage outputs platform-appropriate launch instructions', () => {
  const macMsg = cdp.formatCdpUnavailableMessage({ running: true, port: null }, 'darwin');
  assert.match(macMsg, /macos\/launch\.command/);
  assert.doesNotMatch(macMsg, /launch\.bat/);

  const winMsg = cdp.formatCdpUnavailableMessage({ running: false, port: null }, 'win32');
  assert.match(winMsg, /launch\.bat/);

  const linuxMsg = cdp.formatCdpUnavailableMessage({ running: false, port: null }, 'linux');
  assert.match(linuxMsg, /t3-claude-style launch/);
});

test('inject.resolveRunPlan and getWatchExitSignals protect detached macOS daemons from SIGHUP', () => {
  assert.deepEqual(inject.resolveRunPlan(['node', 'inject.js', '--launch', '--relaunch', '--watch']), ['launch', 'watch']);
  assert.deepEqual(inject.resolveRunPlan(['node', 'inject.js', '--launch']), ['launch']);
  assert.deepEqual(inject.resolveRunPlan(['node', 'inject.js', '--watch']), ['watch']);
  assert.deepEqual(inject.resolveRunPlan(['node', 'inject.js']), ['inject']);

  const daemonSigs = inject.getWatchExitSignals({ isWin: false, isDaemon: true });
  assert.deepEqual(daemonSigs, ['SIGINT', 'SIGTERM']);
  assert.equal(daemonSigs.includes('SIGHUP'), false);

  const fgSigs = inject.getWatchExitSignals({ isWin: false, isDaemon: false });
  assert.deepEqual(fgSigs, ['SIGINT', 'SIGTERM', 'SIGHUP']);
});

test('CLI builds valid escaped macOS LaunchAgent plist with --daemon, PATH, ThrottleInterval, and logs', () => {
  const plist = cli.buildMacLaunchAgentPlist({
    nodePath: '/opt/homebrew/bin/node',
    rootDir: '/Users/a&b/.t3-claude-style',
    logPath: '/Users/a&b/.t3-claude-style/launchd.log',
  });
  assert.match(plist, /<string>com\.t3claudestyle\.watcher<\/string>/);
  assert.match(plist, /<string>--daemon<\/string>/);
  assert.match(plist, /\/Users\/a&amp;b\/\.t3-claude-style/);
  assert.match(plist, /<key>ThrottleInterval<\/key><integer>10<\/integer>/);
  assert.match(plist, /<key>StandardOutPath<\/key>/);
  assert.match(plist, /\/opt\/homebrew\/bin/);
});

test('t3-usage-loader honors T3CODE_HOME and macOS fallback paths', () => {
  const dirs = usageLoader.getT3UsageDirs({ T3CODE_HOME: '/custom/t3' }, '/Users/alice', 'darwin');
  assert.equal(dirs[0], path.join('/custom/t3', 'userdata'));
  assert.equal(dirs[1], path.join('/Users/alice', '.t3', 'userdata'));
  assert.equal(dirs[2], path.join('/Users/alice', 'Library', 'Application Support', 't3code-v2'));
});

test('injection verification rejects failed or incomplete initialization', async () => {
  const sessionWith = (result) => ({ evaluate: async () => result });
  const ready = { status: 'ok', state: { hasHomePanel: false } };
  assert.equal(await inject.evaluateInjection(sessionWith(ready), ''), ready);
  await assert.rejects(
    inject.evaluateInjection(sessionWith({ status: 'error: forced style failure', state: null }), ''),
    /forced style failure/
  );
  await assert.rejects(inject.evaluateInjection(sessionWith({ status: 'deferred', state: null }), ''), /deferred/);
  await assert.rejects(inject.evaluateInjection(sessionWith({ status: 'ok', state: null }), ''), /未完成/);
});

test('REMOVE_EXPRESSION cleans up data-t3-cs-os along with all injected attributes', () => {
  assert.match(cdp.REMOVE_EXPRESSION, /'data-t3-cs-os'/);
  assert.match(cdp.REMOVE_EXPRESSION, /'data-t3-cs-style'/);
  assert.match(cdp.REMOVE_EXPRESSION, /'data-t3-cs-effort-stealth'/);
  assert.match(cdp.REMOVE_EXPRESSION, /'data-t3-cs-split'/);
  assert.match(cdp.REMOVE_EXPRESSION, /'data-t3-cs-arc-btn'/);
  assert.match(cdp.REMOVE_EXPRESSION, /removeAttribute\('data-t3-cs-draft-branch-in-composer'\)/);
});

test('ui-runtime handles multiple model pickers (center + right side-chat panel)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'ui-runtime.js'), 'utf8');
  assert.match(src, /querySelectorAll\('\[data-chat-provider-model-picker="true"\]'\)/);
  assert.match(src, /targetAnchor\.closest\('\[data-slot="composer-host"\]'\)/);
});

test('ui-runtime & style.css support macOS detection and responsive zoom/resolution density', () => {
  const runtime = fs.readFileSync(path.join(__dirname, '..', 'ui-runtime.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
  assert.match(runtime, /electron-macos/);
  assert.match(runtime, /data-t3-cs-home-density/);
  assert.match(runtime, /dppx/);
  assert.match(css, /(?:align-items|justify-content):\s*safe center/);
  assert.match(css, /:not\(\[data-workspace-area="details"\]\)/);
  assert.match(css, /data-t3-cs-home-density="compact"/);
  assert.match(css, /data-t3-cs-home-density="slim"/);
  assert.match(css, /@container\s+t3-cs-home-card/);
});

test('sidebar top buttons use semantic matching + kind-verified SVG and right-panel tabbar preserves native right inset', () => {
  const runtime = fs.readFileSync(path.join(__dirname, '..', 'ui-runtime.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');

  // Guard against search-clear button hijacking topBtns[0]/topBtns[1]
  assert.equal(/topBtns\[0\]|topBtns\[1\]/.test(runtime), false, 'Must not index topBtns[0]/[1]');
  assert.match(runtime, /function mountArcButtonSvg/);
  assert.match(runtime, /data-t3-cs-arc-kind/);
  assert.match(runtime, /!searchBox \|\| !searchBox\.contains\(b\)/);

  // Guard against right-panel tabbar overlapping fixed top-right workspace/window controls
  const tabbarBlock = css.match(/\[data-right-panel-tabbar="true"\]\s*\{[^}]*\}/);
  assert.ok(tabbarBlock, 'Expected [data-right-panel-tabbar="true"] block in style.css');
  assert.equal(/padding-right\s*:/.test(tabbarBlock[0]), false, 'Must NOT override native right-panel tabbar padding-right');
  const panelBlock = css.match(/\[data-workspace-area="panel"\]\[data-preview-panel-mode="inline"\]\s*\{[^}]*\}/);
  assert.ok(panelBlock, 'Expected inline panel block in style.css');
  assert.match(panelBlock[0], /margin:\s*0\s*!important/);
});

test('macOS .command scripts and install.sh use LF endings, BSD-safe sort (no sort -V), and Node >= 18', () => {
  const root = path.resolve(__dirname, '..');
  const unixScripts = [
    path.join(root, 'bin', 'cli.js'),
    path.join(root, 'scripts', 'install.sh'),
    path.join(root, 'macos', 'launch.command'),
    path.join(root, 'macos', 'watch.command'),
    path.join(root, 'macos', 'remove.command'),
    path.join(root, 'macos', 'autostart-on.command'),
    path.join(root, 'macos', 'autostart-off.command'),
    path.join(root, 'macos', 'diagnose.command'),
  ];
  for (const scriptPath of unixScripts) {
    const raw = fs.readFileSync(scriptPath, 'utf8');
    const rel = path.relative(root, scriptPath);
    assert.equal(raw.includes('\r\n'), false, `Expected LF-only in ${rel}`);
    assert.ok(raw.startsWith('#!/usr/bin/env '), `Expected env shebang in ${rel}`);
    assert.equal(/sort\s+-V/.test(raw), false, `BSD macOS sort does not support -V in ${rel}`);
  }
  const installSh = fs.readFileSync(path.join(root, 'scripts', 'install.sh'), 'utf8');
  assert.match(installSh, /xattr -dr com\.apple\.quarantine/);
  assert.match(installSh, /-lt 18/);
});

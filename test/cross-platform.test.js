'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const cdp = require('../cdp');
const inject = require('../inject');
const cli = require('../bin/cli');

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
    const dirNew = path.join(appSupport, 'T3 Code (Beta)');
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

test('parsePsOutput accurately detects macOS & Linux main T3 Code processes while ignoring helpers and self', () => {
  const macPs = [
    '  101 /Applications/T3 Code (Beta).app/Contents/MacOS/T3 Code (Beta) --remote-debugging-port=0',
    '  102 /Applications/T3 Code (Beta).app/Contents/Frameworks/T3 Code (Beta) Helper (Renderer).app/Contents/MacOS/T3 Code (Beta) Helper (Renderer) --type=renderer',
    '  103 /Applications/T3 Code (Beta).app/Contents/Frameworks/T3 Code (Beta) Helper (GPU).app/Contents/MacOS/T3 Code (Beta) Helper (GPU) --type=gpu-process',
    '  104 /Applications/T3 Code (Beta).app/Contents/Frameworks/Electron Framework.framework/Helpers/chrome_crashpad_handler',
    '  105 /opt/homebrew/bin/node /Users/alice/.t3-claude-style/inject.js --watch',
    '  106 /Applications/T3 Code.app/Contents/MacOS/T3 Code',
  ].join('\n');

  const macEntries = cdp.parsePsOutput(macPs, 'darwin');
  assert.equal(macEntries.length, 2);
  assert.deepEqual(macEntries.map((e) => e.pid), [101, 106]);
  assert.equal(macEntries[0].hasCdpFlag, true);
  assert.equal(macEntries[1].hasCdpFlag, false);

  const linuxPs = [
    '  201 /opt/t3code/t3code --remote-debugging-port=9222',
    '  202 /opt/t3code/t3code --type=renderer --field-trial-handle=1',
    '  203 /usr/bin/node /home/alice/.t3-claude-style/bin/cli.js watch',
  ].join('\n');
  const linuxEntries = cdp.parsePsOutput(linuxPs, 'linux');
  assert.equal(linuxEntries.length, 1);
  assert.equal(linuxEntries[0].pid, 201);
  assert.equal(linuxEntries[0].hasCdpFlag, true);
});

test('parseTasklistCsv detects both Beta and Release Windows T3 Code executables', () => {
  const csv = [
    '"T3 Code (Beta).exe","4120","Console","1","120,000 K"',
    '"T3 Code.exe","5192","Console","1","110,000 K"',
    '"node.exe","9001","Console","1","30,000 K"',
  ].join('\r\n');
  assert.deepEqual(cdp.parseTasklistCsv(csv), [4120, 5192]);
});

test('resolveMacAppBundle & buildLaunchSpec resolve .app Info.plist executable and open -na args', () => {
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

    const spec = cdp.buildLaunchSpec({ platform: 'darwin', install, port: 0 });
    assert.equal(spec.command, 'open');
    assert.deepEqual(spec.args, ['-na', bundle, '--args', '--remote-debugging-port=0']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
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

test('inject.resolveRunPlan executes both launch and watch when both flags are supplied', () => {
  assert.deepEqual(inject.resolveRunPlan(['node', 'inject.js', '--launch', '--relaunch', '--watch']), ['launch', 'watch']);
  assert.deepEqual(inject.resolveRunPlan(['node', 'inject.js', '--launch']), ['launch']);
  assert.deepEqual(inject.resolveRunPlan(['node', 'inject.js', '--watch']), ['watch']);
  assert.deepEqual(inject.resolveRunPlan(['node', 'inject.js']), ['inject']);
});

test('CLI builds valid escaped macOS LaunchAgent plist with PATH, ThrottleInterval, and logs', () => {
  const plist = cli.buildMacLaunchAgentPlist({
    nodePath: '/opt/homebrew/bin/node',
    rootDir: '/Users/a&b/.t3-claude-style',
    logPath: '/Users/a&b/.t3-claude-style/launchd.log',
  });
  assert.match(plist, /<string>com\.t3claudestyle\.watcher<\/string>/);
  assert.match(plist, /\/Users\/a&amp;b\/\.t3-claude-style/);
  assert.match(plist, /<key>ThrottleInterval<\/key><integer>10<\/integer>/);
  assert.match(plist, /<key>StandardOutPath<\/key>/);
  assert.match(plist, /\/opt\/homebrew\/bin/);
});

test('REMOVE_EXPRESSION cleans up data-t3-cs-os along with all injected attributes', () => {
  assert.match(cdp.REMOVE_EXPRESSION, /'data-t3-cs-os'/);
  assert.match(cdp.REMOVE_EXPRESSION, /'data-t3-cs-style'/);
  assert.match(cdp.REMOVE_EXPRESSION, /'data-t3-cs-effort-stealth'/);
  assert.match(cdp.REMOVE_EXPRESSION, /'data-t3-cs-split'/);
  assert.match(cdp.REMOVE_EXPRESSION, /'data-t3-cs-arc-btn'/);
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

test('macOS .command scripts and install.sh use LF line endings and bash shebang', () => {
  const root = path.resolve(__dirname, '..');
  const unixScripts = [
    path.join(root, 'bin', 'cli.js'),
    path.join(root, 'scripts', 'install.sh'),
    path.join(root, 'macos', 'launch.command'),
    path.join(root, 'macos', 'watch.command'),
    path.join(root, 'macos', 'remove.command'),
    path.join(root, 'macos', 'autostart-on.command'),
    path.join(root, 'macos', 'autostart-off.command'),
  ];
  for (const scriptPath of unixScripts) {
    const raw = fs.readFileSync(scriptPath, 'utf8');
    assert.equal(raw.includes('\r\n'), false, `Expected LF-only in ${path.relative(root, scriptPath)}`);
    assert.ok(raw.startsWith('#!/usr/bin/env '), `Expected env shebang in ${path.relative(root, scriptPath)}`);
  }
});

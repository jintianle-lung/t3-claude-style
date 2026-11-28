// Stop the background watcher (if running) and cleanly remove T3 Claude Style from all T3 Code windows.
const fs = require('fs');
const { PID_FILE, readPort, listPages, CdpSession, REMOVE_EXPRESSION } = require('./cdp');

function stopWatcher() {
  let pid;
  try {
    pid = parseInt(fs.readFileSync(PID_FILE, 'utf8'), 10);
  } catch {
    return false;
  }
  if (!pid) return false;
  try {
    process.kill(pid);
    console.log(`[✓] 已停止 t3-claude-style 后台守护进程 (PID ${pid})`);
  } catch (err) {
    if (err.code !== 'ESRCH') throw err;
  }
  try {
    fs.unlinkSync(PID_FILE);
  } catch {}
  return true;
}

(async () => {
  const stopped = stopWatcher();
  const port = readPort();
  if (!port) {
    if (!stopped) console.log('[*] 未发现运行中的 t3-claude-style 守护进程或调试端口');
    return;
  }
  try {
    const pages = await listPages(port);
    for (const page of pages) {
      try {
        const session = await CdpSession.connect(page.webSocketDebuggerUrl);
        try {
          const res = await session.evaluate(REMOVE_EXPRESSION);
          console.log(`[✓] 已移除 t3-claude-style: ${page.title || page.url} (清理节点: ${res.removed})`);
        } finally {
          session.close();
        }
      } catch (err) {
        console.warn(`[!] 清理失败: ${page.title || page.url} — ${err.message}`);
      }
    }
  } catch {}
})();

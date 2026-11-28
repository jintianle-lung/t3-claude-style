// Reads T3 Code's real local usage scan cache (~/.t3/userdata/usage-scan-cache-v17.json)
// and converts it into the exact rollup records expected by usage-core.js's aggregateUsageRollup.
const fs = require('fs');
const os = require('os');
const path = require('path');

function getT3UsageDirs(env = process.env, homedir = os.homedir(), platform = process.platform) {
  const dirs = [];
  const customHome = env.T3CODE_HOME && String(env.T3CODE_HOME).trim();
  if (customHome) {
    dirs.push(path.join(customHome, 'userdata'));
  }
  dirs.push(path.join(homedir, '.t3', 'userdata'));
  if (platform === 'darwin') {
    dirs.push(path.join(homedir, 'Library', 'Application Support', 't3code-v2'));
  }
  return Array.from(new Set(dirs));
}

let cachedMtimeMs = -1;
let cachedFilePath = '';
let cachedRecords = [];

function pad2(v) {
  return v < 10 ? '0' + v : String(v);
}

function dayKeyFromMs(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function prettyModelId(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'Unknown';
  // Preserve human-friendly concise display while keeping distinct models separate
  if (/^gpt-/i.test(s)) return s.replace(/^gpt-/i, 'GPT-');
  if (/^claude-/i.test(s)) {
    return s
      .replace(/^claude-/i, 'Claude ')
      .replace(/-(\d{8})$/, '')
      .replace(/-/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  if (/^gemini-/i.test(s)) {
    return s
      .replace(/^gemini-/i, 'Gemini ')
      .replace(/-/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  if (/^grok-/i.test(s)) {
    return s
      .replace(/^grok-/i, 'Grok ')
      .replace(/-/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return s;
}

function findLatestUsageCacheFile(opts = {}) {
  const dirs = getT3UsageDirs(opts.env || process.env, opts.homedir || os.homedir(), opts.platform || process.platform);
  for (const dir of dirs) {
    try {
      if (!fs.existsSync(dir)) continue;
      const files = fs
        .readdirSync(dir)
        .filter((f) => /^usage-scan-cache-v\d+\.json$/i.test(f));
      if (files.length === 0) continue;
      files.sort((a, b) => {
        const va = parseInt((a.match(/v(\d+)/i) || [])[1] || '0', 10);
        const vb = parseInt((b.match(/v(\d+)/i) || [])[1] || '0', 10);
        return vb - va;
      });
      return path.join(dir, files[0]);
    } catch {}
  }
  return null;
}

function loadT3UsageRecords() {
  const filePath = findLatestUsageCacheFile();
  if (!filePath) return [];
  try {
    const stat = fs.statSync(filePath);
    if (filePath === cachedFilePath && stat.mtimeMs === cachedMtimeMs) {
      return cachedRecords;
    }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const modelsArr = Array.isArray(raw?.models) ? raw.models : [];
    const sessionsArr = Array.isArray(raw?.sessions) ? raw.sessions : [];
    const filesMap = raw?.files && typeof raw.files === 'object' ? raw.files : {};

    // Group into per-session rollup records matching usage-core.js schema:
    // { cascadeId, subagent: false, calls, days: { [YYYY-MM-DD]: { calls, input, output, cacheRead, cacheWrite, total, hours[24], models } } }
    const bySession = new Map();
    const seenDedupe = new Set();

    for (const fileEntry of Object.values(filesMap)) {
      const records = Array.isArray(fileEntry?.r) ? fileEntry.r : Array.isArray(fileEntry?.records) ? fileEntry.records : [];
      for (let i = 0; i < records.length; i++) {
        const tuple = records[i];
        if (!Array.isArray(tuple) || tuple.length < 7) continue;
        const tsMs = Number(tuple[0] || 0);
        if (!Number.isFinite(tsMs) || tsMs <= 0) continue;

        const dedupeKey = tuple[8];
        if (typeof dedupeKey === 'string' && dedupeKey) {
          if (seenDedupe.has(dedupeKey)) continue;
          seenDedupe.add(dedupeKey);
        }

        const modelIdx = Number(tuple[1]);
        const sessionIdx = Number(tuple[2]);
        const uncachedIn = Math.max(0, Number(tuple[3] || 0));
        const cachedIn = Math.max(0, Number(tuple[4] || 0));
        const cacheWrite = Math.max(0, Number(tuple[5] || 0));
        const output = Math.max(0, Number(tuple[6] || 0));
        const reasoning = Math.max(0, Number(tuple[7] || 0));
        const total = uncachedIn + cachedIn + cacheWrite + output + reasoning;
        if (total <= 0) continue;

        const modelId = prettyModelId(modelsArr[modelIdx] || 'Unknown');
        const sessionId = String(sessionsArr[sessionIdx] || `session-${sessionIdx}`);

        let rec = bySession.get(sessionId);
        if (!rec) {
          rec = {
            cascadeId: sessionId,
            subagent: false,
            calls: 0,
            days: {},
          };
          bySession.set(sessionId, rec);
        }

        const d = new Date(tsMs);
        const dk = dayKeyFromMs(tsMs);
        const hour = d.getHours();

        let day = rec.days[dk];
        if (!day) {
          day = {
            calls: 0,
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            total: 0,
            hours: new Array(24).fill(0),
            models: {},
          };
          rec.days[dk] = day;
        }

        rec.calls += 1;
        day.calls += 1;
        day.input += uncachedIn;
        day.cacheRead += cachedIn;
        day.cacheWrite += cacheWrite;
        day.output += output + reasoning;
        day.total += total;
        day.hours[hour] = (day.hours[hour] || 0) + 1;

        let mod = day.models[modelId];
        if (!mod) {
          mod = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, calls: 0 };
          day.models[modelId] = mod;
        }
        mod.input += uncachedIn;
        mod.cacheRead += cachedIn;
        mod.cacheWrite += cacheWrite;
        mod.output += output + reasoning;
        mod.total += total;
        mod.calls += 1;
      }
    }

    cachedRecords = Array.from(bySession.values());
    cachedFilePath = filePath;
    cachedMtimeMs = stat.mtimeMs;
    return cachedRecords;
  } catch {
    return cachedRecords || [];
  }
}

module.exports = {
  getT3UsageDirs,
  findLatestUsageCacheFile,
  loadT3UsageRecords,
};

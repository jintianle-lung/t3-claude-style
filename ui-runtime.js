// T3 Claude Style UI Runtime — tailored cleanly to T3 Code (Beta)'s live DOM.
// Combines MIT core engines from agy-claude-style:
//   usage-core.js · ripple-core.js · mascot-core.js · crab-assets.js · effort-core.js
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.__t3CsUiMain = factory;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (initialConfig) {
  const VERSION = 1;
  const CODE_HASH = initialConfig?.codeHash || '';

  if (
    window.__t3ClaudeStyle &&
    window.__t3ClaudeStyle.version === VERSION &&
    (!CODE_HASH || window.__t3ClaudeStyle.codeHash === CODE_HASH)
  ) {
    window.__t3ClaudeStyle.refreshConfig(initialConfig);
    return;
  }

  if (window.__t3ClaudeStyle && typeof window.__t3ClaudeStyle.destroy === 'function') {
    try {
      window.__t3ClaudeStyle.destroy();
    } catch {}
    delete window.__t3ClaudeStyle;
  }

  const usageCore = globalThis.__agCsUsageCore;
  const rippleCore = globalThis.__agCsRippleCore;
  const mascotCore = globalThis.__agCsMascotCore;
  const crabAssets = globalThis.__agCsCrabAssets;
  const effortCore = globalThis.__agCsEffortCore;

  const STORAGE_SETTINGS_KEY = 't3ClaudeStyle.settings.v1';
  const STORAGE_FILE_CFG_KEY = 't3ClaudeStyle.lastFileConfig.v1';

  let usageRecords = Array.isArray(initialConfig?.usageRecords) ? initialConfig.usageRecords : [];

  function loadSettings(base) {
    try {
      const cleanBase = { ...base };
      delete cleanBase.binding;
      delete cleanBase.pollIntervalMs;
      delete cleanBase.codeHash;
      delete cleanBase.usageRecords;
      const baseJson = JSON.stringify(cleanBase);
      const prevBaseJson = localStorage.getItem(STORAGE_FILE_CFG_KEY);
      if (prevBaseJson && prevBaseJson !== baseJson) {
        localStorage.setItem(STORAGE_FILE_CFG_KEY, baseJson);
        localStorage.setItem(STORAGE_SETTINGS_KEY, baseJson);
        return { ...cleanBase, binding: base.binding };
      }
      if (!prevBaseJson) localStorage.setItem(STORAGE_FILE_CFG_KEY, baseJson);
      const saved = JSON.parse(localStorage.getItem(STORAGE_SETTINGS_KEY) || '{}');
      return { ...cleanBase, ...saved, binding: base.binding };
    } catch {
      return { ...base };
    }
  }

  let cfg = loadSettings(initialConfig || {});
  let destroyed = false;
  let lastThemeKey = '';

  function isDarkTheme() {
    return document.documentElement?.classList?.contains('dark') === true;
  }

  function motionReduced() {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function getLang() {
    const raw = cfg.language || 'zh-CN';
    return raw === 'en' || raw === 'ja' || raw === 'zh-TW' ? raw : 'zh-CN';
  }

  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function saveSetting(key, value) {
    cfg[key] = value;
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_SETTINGS_KEY) || '{}');
      saved[key] = value;
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(saved));
    } catch {}
    try {
      const send = cfg.binding && window[cfg.binding];
      if (typeof send === 'function') send(JSON.stringify({ key, value }));
    } catch {}
    applyRootAttrs();
    scheduleSync();
  }

  function detectHostOs() {
    if (document.documentElement?.classList?.contains('electron-macos')) return 'mac';
    const raw = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || '';
    if (/mac|darwin|iphone|ipad/i.test(raw)) return 'mac';
    if (/win/i.test(raw)) return 'win';
    return 'linux';
  }

  function normalizeEffortStyle(raw) {
    if (raw === 'native' || raw === 'claude' || raw === 'galaxy' || raw === 'comet' || raw === 'chatgpt') return raw;
    return 'chatgpt';
  }

  function applyRootAttrs() {
    const html = document.documentElement;
    if (!html) return;
    const palette = cfg.palette === 'obsidian' ? 'obsidian' : cfg.palette === 'host' ? 'host' : 'claude';
    const effortStyle = normalizeEffortStyle(cfg.effortSliderStyle);
    html.setAttribute('data-t3-cs-style', '1');
    html.setAttribute('data-t3-cs-os', detectHostOs());
    html.setAttribute('data-t3-cs-palette', palette);
    html.setAttribute('data-t3-cs-home', cfg.homeLayout === 'off' ? 'off' : 'studio');
    html.setAttribute('data-t3-cs-composer', cfg.composerRestyle === false ? 'off' : 'on');
    html.setAttribute('data-t3-cs-sidebar', cfg.sidebarRestyle === false ? 'off' : 'on');
    html.setAttribute('data-t3-cs-effort-accent', cfg.effortAccent === false ? 'off' : 'on');
    html.setAttribute('data-t3-cs-effort-style', effortStyle);
    html.setAttribute('data-t3-cs-lang', getLang());

    const themeKey = `${palette}|${isDarkTheme() ? 'd' : 'l'}`;
    if (themeKey !== lastThemeKey) {
      lastThemeKey = themeKey;
      if (rippleMount && typeof rippleMount.refreshTheme === 'function') {
        rippleMount.refreshTheme();
      }
      // Re-sync any open inline effort slider on theme flip
      resetInlineEffortSliders();
    }
  }

  // ── 1. Draft / New-Chat Home Detection ─────────────────────────────────
  function isDraftHomeView() {
    if (location.hash && location.hash.startsWith('#/settings')) return false;
    const timelineRows = document.querySelectorAll('[data-timeline-row-kind]').length;
    if (timelineRows > 0) return false;
    if (location.hash && location.hash.startsWith('#/draft/')) return true;
    return Boolean(document.querySelector('[data-draft-project-trigger]'));
  }

  // ── 2. Interactive ASCII Matrix Ripple Field ───────────────────────────
  let rippleMount = null;

  function readRipplePalette(canvas) {
    const cs = getComputedStyle(document.documentElement);
    const ink = rippleCore.parseCssColorToRgb(cs.getPropertyValue('--t3-cs-ripple-ink')) || [140, 130, 123];
    const wave = rippleCore.parseCssColorToRgb(cs.getPropertyValue('--t3-cs-ripple-wave')) || [217, 119, 87];
    const dark = isDarkTheme();
    const fontFamily = cs.getPropertyValue('--font-mono').trim() || 'Consolas, monospace';
    return { ink, wave, dark, fontFamily };
  }

  function unmountRipple() {
    if (!rippleMount) return;
    clearTimeout(rippleMount.timer);
    if (rippleMount.rafId) cancelAnimationFrame(rippleMount.rafId);
    if (rippleMount.ro) rippleMount.ro.disconnect();
    rippleMount.root.removeEventListener('pointerdown', rippleMount.onPress);
    rippleMount.root.removeAttribute('data-t3-cs-ripple-root');
    document.removeEventListener('visibilitychange', rippleMount.onVis);
    rippleMount.field.dispose();
    rippleMount.host.remove();
    rippleMount = null;
  }

  function syncRipple() {
    const inHome = isDraftHomeView();
    const canvasRoot =
      inHome && cfg.homeRipple !== false && cfg.homeLayout !== 'off'
        ? document.querySelector('[data-chat-canvas="true"]') || document.querySelector('[data-workspace-area="conversation"]')
        : null;

    if (rippleMount && (rippleMount.root !== canvasRoot || !rippleMount.canvas.isConnected)) {
      unmountRipple();
    }
    if (!canvasRoot || rippleMount || !rippleCore) return;

    canvasRoot.setAttribute('data-t3-cs-ripple-root', '1');
    const host = document.createElement('div');
    host.className = 't3-cs-ripple-host';
    host.setAttribute('aria-hidden', 'true');
    const canvas = document.createElement('canvas');
    canvas.className = 't3-cs-ripple-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);
    canvasRoot.insertBefore(host, canvasRoot.firstChild);

    const state = {
      root: canvasRoot,
      host,
      canvas,
      width: -1,
      height: -1,
      dpr: 0,
      waves: rippleCore.createWaveField(0, 0),
      field: rippleCore.createGlyphField(canvas, 0, 0, rippleCore.createWaveField(0, 0)),
      timer: 0,
      rafId: 0,
      ro: null,
      onPress: null,
      onVis: null,
      refreshTheme: null,
    };
    let previous = performance.now();
    let frameWanted = false;
    let drawnOnce = false;

    function layout() {
      const w = canvasRoot.clientWidth;
      const h = canvasRoot.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      if (w <= 0 || h <= 0) return;
      if (w === state.width && h === state.height && dpr === state.dpr) return;
      const cols = Math.ceil(w / rippleCore.RIPPLE.cellWidth);
      const rows = Math.ceil(h / rippleCore.RIPPLE.cellHeight);
      state.width = w;
      state.height = h;
      state.dpr = dpr;
      canvas.width = Math.round(cols * rippleCore.RIPPLE.cellWidth * dpr);
      canvas.height = Math.round(rows * rippleCore.RIPPLE.cellHeight * dpr);
      canvas.style.width = `${cols * rippleCore.RIPPLE.cellWidth}px`;
      canvas.style.height = `${rows * rippleCore.RIPPLE.cellHeight}px`;
      state.field.dispose();
      state.waves = rippleCore.createWaveField(cols, rows);
      state.field = rippleCore.createGlyphField(canvas, cols, rows, state.waves);
      drawnOnce = false;
    }

    function wake() {
      clearTimeout(state.timer);
      state.timer = 0;
      if (destroyed || frameWanted) return;
      if (document.hidden) {
        if (!drawnOnce && canvas.width > 0) drawFrame(performance.now());
        return;
      }
      frameWanted = true;
      state.rafId = requestAnimationFrame(drawFrame);
    }

    function sleep(now) {
      if (destroyed || document.hidden) return;
      const period = 1000 / rippleCore.RIPPLE.changeRate;
      state.timer = setTimeout(wake, period - (now % period) + 1);
    }

    function drawFrame(now) {
      state.rafId = 0;
      frameWanted = false;
      if (destroyed) return;
      const still = motionReduced();
      state.waves.advance(still ? 0 : (now - previous) / 1000);
      previous = now;
      if (canvas.width > 0 && state.field.needsDraw(now, still)) {
        const pal = readRipplePalette(canvas);
        state.field.draw(now, pal, still);
        drawnOnce = true;
      }
      if (state.field.busy() && !still) wake();
      else sleep(now);
    }

    state.onPress = (ev) => {
      if (ev.button !== 0 || motionReduced()) return;
      const rect = canvas.getBoundingClientRect();
      const col = Math.floor((ev.clientX - rect.left) / rippleCore.RIPPLE.cellWidth);
      const row = Math.floor((ev.clientY - rect.top) / rippleCore.RIPPLE.cellHeight);
      previous = performance.now();
      state.waves.disturb(col, row);
      wake();
    };
    canvasRoot.addEventListener('pointerdown', state.onPress, { passive: true });

    state.onVis = () => {
      if (!document.hidden) {
        previous = performance.now();
        wake();
      } else {
        clearTimeout(state.timer);
        state.timer = 0;
        if (state.rafId) cancelAnimationFrame(state.rafId);
        state.rafId = 0;
        frameWanted = false;
      }
    };
    document.addEventListener('visibilitychange', state.onVis);

    if (typeof ResizeObserver === 'function') {
      state.ro = new ResizeObserver(() => {
        layout();
        wake();
      });
      state.ro.observe(canvasRoot);
    }

    layout();
    // Trigger one gentle initial center ripple on mount so the studio backdrop immediately feels alive
    if (!motionReduced() && state.width > 0 && state.height > 0) {
      const c0 = Math.floor((state.width * 0.72) / rippleCore.RIPPLE.cellWidth);
      const r0 = Math.floor((state.height * 0.36) / rippleCore.RIPPLE.cellHeight);
      state.waves.disturb(c0, r0);
    }
    state.relayout = () => {
      layout();
      wake();
    };
    state.refreshTheme = () => {
      state.field.invalidate();
      if (document.hidden && canvas.width > 0) drawFrame(performance.now());
      else wake();
    };
    wake();
    rippleMount = state;
  }

  // ── 3. Studio Home Usage Dashboard Panel ───────────────────────────────
  let panelSeat = null;
  let panelEl = null;
  let heatTipEl = null;
  let activeTab = 'overview';
  let activeRange = 'all';
  let modelsExpanded = false;
  let bookPick = 0.24;
  let lastPanelRenderKey = '';
  let wasHome = false;
  const modelColours = usageCore ? usageCore.createHomeModelColours() : () => ({});

  function unmountHomePanel() {
    if (panelSeat && panelSeat.parentElement) panelSeat.parentElement.removeChild(panelSeat);
    document.querySelectorAll('[data-t3-cs-home-stage]').forEach((el) => el.removeAttribute('data-t3-cs-home-stage'));
    panelSeat = null;
    panelEl = null;
    heatTipEl = null;
    lastPanelRenderKey = '';
  }

  function findHomeAnchor() {
    // In T3 Code draft screen, composer sits inside [data-workspace-area="composer"] or centered stage
    const h1 = document.querySelector('[data-chat-canvas="true"] h1, [data-workspace-area="conversation"] h1, main h1');
    const draftTrigger = document.querySelector('[data-draft-project-trigger]');
    const composerHost = document.querySelector('[data-slot="composer-host"]');
    if (h1 && h1.parentElement) {
      // Climb to the centered column holding the greeting & composer
      const stage = h1.closest('[data-workspace-area="conversation"]') || h1.parentElement.parentElement;
      return {
        mode: 'after-heading',
        insertParent: h1.parentElement.parentElement || h1.parentElement,
        insertBefore: h1.parentElement.nextSibling,
        stage,
        headingText: (h1.textContent || '').trim(),
      };
    }
    if (draftTrigger && draftTrigger.parentElement) {
      return {
        mode: 'before-composer',
        insertParent: draftTrigger.parentElement.parentElement || draftTrigger.parentElement,
        insertBefore: draftTrigger.parentElement.nextSibling,
        stage: draftTrigger.closest('[data-chat-canvas="true"]'),
        headingText: '接下来构建什么？',
      };
    }
    if (composerHost) {
      const conv = document.querySelector('[data-workspace-area="conversation"]');
      if (conv) {
        return {
          mode: 'in-conv',
          insertParent: conv,
          insertBefore: conv.firstChild,
          stage: conv,
          headingText: '接下来构建什么？',
        };
      }
    }
    return null;
  }

  function showHeatTip(cell, grid) {
    const tipText = cell.getAttribute('data-tip');
    if (!tipText || !heatTipEl) return;
    heatTipEl.textContent = tipText;
    heatTipEl.setAttribute('data-shown', 'true');
    const gBox = grid.getBoundingClientRect();
    const cBox = cell.getBoundingClientRect();
    const tBox = heatTipEl.getBoundingClientRect();
    const centred = cBox.left + cBox.width / 2 - tBox.width / 2;
    const left = Math.min(Math.max(centred, gBox.left), gBox.right - tBox.width) - gBox.left;
    const above = cBox.top - gBox.top;
    const below = gBox.bottom - cBox.bottom;
    const sideBelow = below > above && below >= tBox.height + 6;
    const top = (sideBelow ? cBox.bottom + 6 : cBox.top - 6 - tBox.height) - gBox.top;
    heatTipEl.style.left = Math.round(left) + 'px';
    heatTipEl.style.top = Math.round(top) + 'px';
  }

  function hideHeatTip() {
    if (heatTipEl) heatTipEl.removeAttribute('data-shown');
  }

  function renderHomePanel(force = false) {
    const inHome = isDraftHomeView();
    if (inHome && !wasHome) {
      bookPick = Math.random();
    }
    wasHome = inHome;

    if (!inHome || cfg.homeLayout === 'off' || !usageCore) {
      unmountHomePanel();
      return;
    }

    const anchor = findHomeAnchor();
    if (!anchor || !anchor.insertParent) {
      unmountHomePanel();
      return;
    }

    if (!panelSeat || !panelSeat.isConnected || panelSeat.parentElement !== anchor.insertParent) {
      unmountHomePanel();
      panelSeat = document.createElement('div');
      panelSeat.className = 't3-cs-home-panel-seat';

      // Greeting sparkle header bar (only when in-conv mode without native h1 above us)
      if (anchor.mode === 'in-conv') {
        const gBar = document.createElement('div');
        gBar.className = 't3-cs-home-greeting-bar';
        gBar.innerHTML = `
          <span class="t3-cs-home-spark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2l2.1 6.7 6.7 2.1-6.7 2.1L12 19.6l-2.1-6.7L3.2 10.8l6.7-2.1L12 2z"/>
            </svg>
          </span>
          <span class="t3-cs-home-title">${escapeHtml(anchor.headingText || '接下来构建什么？')}</span>
          <span class="t3-cs-home-badge">AGY Claude Studio</span>
        `;
        panelSeat.appendChild(gBar);
      }

      panelEl = document.createElement('section');
      panelEl.className = 't3-cs-home-panel';
      panelSeat.appendChild(panelEl);

      if (anchor.insertBefore && anchor.insertBefore.parentElement === anchor.insertParent) {
        anchor.insertParent.insertBefore(panelSeat, anchor.insertBefore);
      } else {
        anchor.insertParent.appendChild(panelSeat);
      }
      if (anchor.stage) anchor.stage.setAttribute('data-t3-cs-home-stage', '1');
    }

    const lang = getLang();
    const isEn = lang === 'en';
    const data = usageCore.aggregateUsageRollup(usageRecords, activeRange, bookPick, lang);
    const renderKey = [
      lang,
      activeTab,
      activeRange,
      modelsExpanded ? '1' : '0',
      usageRecords.length,
      data.sessions,
      data.calls,
      data.tokens,
      data.activeDays,
      data.peakHour || '',
      data.model || '',
    ].join('|');

    if (!force && renderKey === lastPanelRenderKey && panelEl.childElementCount > 0) return;
    lastPanelRenderKey = renderKey;
    panelEl.innerHTML = '';

    // Header: Tabs + Ranges
    const head = document.createElement('div');
    head.className = 't3-cs-home-panel-head';

    const tabs = document.createElement('div');
    tabs.className = 't3-cs-home-tabs';
    for (const [id, label] of [
      ['overview', isEn ? 'Overview' : '概览'],
      ['models', isEn ? 'Models' : '模型'],
    ]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 't3-cs-home-tab';
      btn.setAttribute('data-tab', id);
      btn.textContent = label;
      if (activeTab === id) btn.setAttribute('data-active', '');
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        activeTab = id;
        renderHomePanel(true);
      });
      tabs.appendChild(btn);
    }

    const ranges = document.createElement('div');
    ranges.className = 't3-cs-home-ranges';
    for (const r of usageCore.HOME_RANGES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 't3-cs-home-range';
      btn.setAttribute('data-range', r.id);
      btn.textContent = typeof usageCore.homeRangeLabel === 'function' ? usageCore.homeRangeLabel(r, lang) : r.labelZh;
      if (activeRange === r.id) btn.setAttribute('data-active', '');
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        activeRange = r.id;
        renderHomePanel(true);
      });
      ranges.appendChild(btn);
    }

    head.appendChild(tabs);
    head.appendChild(ranges);
    panelEl.appendChild(head);

    if (activeTab === 'overview') {
      const gridWrap = document.createElement('div');
      gridWrap.className = 't3-cs-home-overview-grid';

      const stats = document.createElement('div');
      stats.className = 't3-cs-home-stats';
      const items = [
        ['sessions', isEn ? 'Sessions' : '会话数', usageCore.formatHomeCount(data.sessions), String(data.sessions)],
        ['calls', isEn ? 'Messages' : '消息调用', usageCore.formatHomeCount(data.calls), String(data.calls)],
        ['tokens', isEn ? 'Total tokens' : '总 Token', usageCore.formatCompactTokens(data.tokens), usageCore.formatHomeCount(data.tokens) + ' tokens'],
        ['days', isEn ? 'Active days' : '活跃天数', usageCore.formatHomeCount(data.activeDays), String(data.activeDays)],
        ['peak', isEn ? 'Peak hour' : '高频时段', data.peakHour || '—', data.peakHour || '—'],
        ['model', isEn ? 'Top model' : '常用模型', data.model || '—', data.model || '—'],
      ];
      for (const [k, label, valText, titleText] of items) {
        const cell = document.createElement('div');
        cell.className = 't3-cs-home-stat';
        cell.setAttribute('data-stat', k);
        const lbl = document.createElement('span');
        lbl.className = 't3-cs-home-stat-label';
        lbl.textContent = label;
        const val = document.createElement('span');
        val.className = 't3-cs-home-stat-value';
        val.textContent = valText;
        val.title = titleText;
        cell.appendChild(lbl);
        cell.appendChild(val);
        stats.appendChild(cell);
      }

      const heatCol = document.createElement('div');
      heatCol.className = 't3-cs-home-heat-col';

      const heat = document.createElement('div');
      heat.className = 't3-cs-home-heat';
      const fmt = usageCore.homeShortDateFormat(lang);
      for (const c of data.grid.cells) {
        const sq = document.createElement('span');
        sq.className = 't3-cs-home-heat-cell';
        sq.setAttribute('data-level', String(c.level));
        const tip = `${usageCore.homeShortDate(fmt, c.date)} — ${usageCore.formatCompactTokens(c.tokens)} tokens`;
        sq.setAttribute('data-tip', tip);
        sq.setAttribute('aria-label', tip);
        heat.appendChild(sq);
      }
      heatTipEl = document.createElement('span');
      heatTipEl.className = 't3-cs-home-heat-hint';
      heatTipEl.setAttribute('aria-hidden', 'true');
      heat.appendChild(heatTipEl);

      heat.addEventListener('mouseover', (ev) => {
        const target = ev.target && ev.target.closest ? ev.target.closest('.t3-cs-home-heat-cell') : null;
        if (target) showHeatTip(target, heat);
      });
      heat.addEventListener('mouseleave', hideHeatTip);
      heatCol.appendChild(heat);

      const footRow = document.createElement('div');
      footRow.className = 't3-cs-home-foot-row';
      if (data.funBook) {
        const fun = document.createElement('span');
        fun.className = 't3-cs-home-fun';
        fun.textContent = data.funBook;
        footRow.appendChild(fun);
      }
      const legend = document.createElement('span');
      legend.className = 't3-cs-home-legend';
      legend.setAttribute('aria-hidden', 'true');
      legend.innerHTML = `${isEn ? 'Less' : '少'} <span class="t3-cs-home-legend-sq" data-level="0"></span><span class="t3-cs-home-legend-sq" data-level="1"></span><span class="t3-cs-home-legend-sq" data-level="3"></span><span class="t3-cs-home-legend-sq" data-level="5"></span> ${isEn ? 'More' : '多'}`;
      footRow.appendChild(legend);
      heatCol.appendChild(footRow);

      gridWrap.appendChild(stats);
      gridWrap.appendChild(heatCol);
      panelEl.appendChild(gridWrap);
    } else {
      const models = data.models || [];
      if (models.length === 0) {
        const empty = document.createElement('div');
        empty.className = 't3-cs-home-models-empty';
        empty.textContent = isEn ? 'No model usage data yet' : '暂无模型用量记录';
        panelEl.appendChild(empty);
        return;
      }

      const ids = models.map((m) => m.id);
      for (const col of data.modelDays || []) {
        for (const id of Object.keys(col.models || {})) ids.push(id);
      }
      const colours = modelColours(ids);
      const columns = data.modelDays || [];
      const fmt = usageCore.homeShortDateFormat(lang);

      const modelsGrid = document.createElement('div');
      modelsGrid.className = 't3-cs-home-models-grid';

      if (columns.length > 0) {
        let peak = 0;
        for (const col of columns) {
          let sum = 0;
          for (const t of Object.values(col.models)) sum += t;
          if (sum > peak) peak = sum;
        }
        const top = usageCore.axisMax(peak);
        const chart = document.createElement('div');
        chart.className = 't3-cs-home-chart';

        const plot = document.createElement('div');
        plot.className = 't3-cs-home-chart-plot';
        for (const at of [1, 0.75, 0.5, 0.25, 0]) {
          const tick = document.createElement('span');
          tick.className = 't3-cs-home-chart-tick';
          tick.style.bottom = `${at * 100}%`;
          tick.textContent = top > 0 ? usageCore.formatCompactTokens(top * at) : '';
          plot.appendChild(tick);
        }

        const bars = document.createElement('div');
        bars.className = 't3-cs-home-chart-bars';
        for (const col of columns) {
          let dayTotal = 0;
          const stack = [];
          for (const [mId, tok] of Object.entries(col.models)) {
            dayTotal += tok;
            stack.push({ id: mId, tokens: tok });
          }
          stack.sort((a, b) => b.tokens - a.tokens || a.id.localeCompare(b.id));
          const colEl = document.createElement('span');
          colEl.className = 't3-cs-home-chart-col';
          colEl.title = `${usageCore.homeShortDate(fmt, col.date)} · ${usageCore.formatCompactTokens(dayTotal)}`;
          colEl.style.height = `${top > 0 ? (dayTotal / top) * 100 : 0}%`;
          for (const slice of stack) {
            const seg = document.createElement('span');
            seg.className = 't3-cs-home-chart-seg';
            seg.setAttribute('data-color', String(colours[slice.id] ?? 0));
            seg.style.height = `${dayTotal > 0 ? (slice.tokens / dayTotal) * 100 : 0}%`;
            colEl.appendChild(seg);
          }
          bars.appendChild(colEl);
        }
        plot.appendChild(bars);
        chart.appendChild(plot);

        const axis = document.createElement('div');
        axis.className = 't3-cs-home-chart-axis';
        chart.appendChild(axis);
        modelsGrid.appendChild(chart);

        requestAnimationFrame(() => {
          if (!axis.isConnected) return;
          const labels = columns.map((c) => usageCore.homeShortDate(fmt, c.date));
          const widths = labels.map((l) => Math.max(32, l.length * 6.5));
          const ticks = usageCore.homeChartTicks(widths, plot.clientWidth || 320);
          axis.innerHTML = '';
          for (const tk of ticks) {
            const sp = document.createElement('span');
            sp.className = 't3-cs-home-chart-label';
            sp.style.left = `${tk.left}px`;
            sp.textContent = labels[tk.index];
            axis.appendChild(sp);
          }
        });
      }

      let totalAll = 0;
      for (const m of models) totalAll += m.tokens;
      const shown = modelsExpanded ? models : models.slice(0, 5);
      const listEl = document.createElement('div');
      listEl.className = 't3-cs-home-models';
      for (const m of shown) {
        const row = document.createElement('div');
        row.className = 't3-cs-home-model';
        row.title = `${m.id} · ${m.sessions} 会话`;
        const sw = document.createElement('span');
        sw.className = 't3-cs-home-model-swatch';
        sw.setAttribute('data-color', String(colours[m.id] ?? 0));
        const nm = document.createElement('span');
        nm.className = 't3-cs-home-model-name';
        nm.textContent = m.id;
        const inp = (m.input || 0) + (m.cacheRead || 0) + (m.cacheWrite || 0);
        const outTok = m.output || 0;
        const sp = document.createElement('span');
        sp.className = 't3-cs-home-model-split';
        sp.textContent = `${usageCore.formatCompactTokens(inp)} / ${usageCore.formatCompactTokens(outTok)}`;
        const sh = document.createElement('span');
        sh.className = 't3-cs-home-model-share';
        sh.textContent = totalAll > 0 ? (Math.round((m.tokens / totalAll) * 1000) / 10).toFixed(1) + '%' : '—';
        row.appendChild(sw);
        row.appendChild(nm);
        row.appendChild(sp);
        row.appendChild(sh);
        listEl.appendChild(row);
      }
      if (models.length > 5) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 't3-cs-home-models-more';
        const hiddenCount = models.length - shown.length;
        more.textContent = modelsExpanded ? (isEn ? 'Show less' : '收起') : isEn ? `Show ${hiddenCount} more` : `展开其余 ${hiddenCount} 个模型`;
        more.addEventListener('click', (ev) => {
          ev.stopPropagation();
          modelsExpanded = !modelsExpanded;
          renderHomePanel(true);
        });
        listEl.appendChild(more);
      }
      modelsGrid.appendChild(listEl);
      panelEl.appendChild(modelsGrid);
    }
  }

  // ── 4. Interactive 19-Animation Pixel Crab Mascot (Clawd) ──────────────
  let lastTypingAt = 0;
  const crabState = {
    root: null,
    sprite: null,
    strip: null,
    stage: mascotCore ? mascotCore.freshStage(Date.now()) : null,
    wasRunning: false,
    anchor: null,
  };

  function detectLiveActivity() {
    const form = document.querySelector('[data-chat-composer-form="true"]');
    let isRunning = false;
    if (form) {
      const stopBtn = form.querySelector(
        'button[aria-label*="停止" i], button[aria-label*="Stop" i], button[aria-label*="中断" i], button[aria-label*="Interrupt" i], button:has(svg.lucide-square)'
      );
      if (stopBtn && !stopBtn.disabled) isRunning = true;
    }
    if (!isRunning) {
      const busyWork = document.querySelector('[data-timeline-row-kind="work"] [aria-busy="true"], [data-timeline-row-kind="turn-fold"] [aria-busy="true"]');
      if (busyWork) isRunning = true;
    }
    const isTyping = Date.now() - lastTypingAt < 2500;
    const hasError = Boolean(document.querySelector('[data-timeline-row-kind="work"] [data-status="error"], [data-timeline-row-kind="work"] [data-status="failed"]'));
    return {
      isRunning,
      isThinking: isRunning,
      isTyping,
      hasError,
    };
  }

  function playCrabAnimation(strip, key, mode) {
    if (!crabState.stage || !crabAssets || !mascotCore) return;
    if (crabState.stage.animation) {
      crabState.stage.animation.cancel();
      crabState.stage.animation = null;
    }
    const sheet = crabAssets.CRAB_SHEETS[key];
    if (!sheet) return;
    if (motionReduced() && !crabState.stage.reaction) {
      strip.style.transform = mascotCore.frameOffset(sheet, sheet.still, crabAssets.CRAB_GUTTER);
      return;
    }
    strip.style.transform = '';
    const keyframes = [];
    const duration = sheet.frames * crabAssets.CRAB_FRAME_MS;
    for (let f = 0; f < sheet.frames; f++) {
      keyframes.push({
        offset: f / sheet.frames,
        transform: mascotCore.frameOffset(sheet, f, crabAssets.CRAB_GUTTER),
        easing: 'steps(1)',
      });
    }
    keyframes.push({
      offset: 1,
      transform: mascotCore.frameOffset(sheet, mode === 'loop' ? 0 : sheet.frames - 1, crabAssets.CRAB_GUTTER),
    });
    const anim = strip.animate(keyframes, {
      duration,
      iterations: mode === 'loop' ? Infinity : 1,
      fill: 'forwards',
    });
    crabState.stage.animation = anim;
    if (mode === 'once') {
      anim.finished.then(
        () => {
          if (
            crabState.stage.animation !== anim ||
            !crabState.stage.current ||
            crabState.stage.current.key !== key ||
            crabState.stage.current.done
          ) {
            return;
          }
          crabState.stage.current.done = true;
          mascotCore.finishStage(crabState.stage, key, Date.now(), Math.random);
          stepCrab();
        },
        () => {}
      );
    }
  }

  function showCrabSheet(next, now) {
    const sheet = crabAssets.CRAB_SHEETS[next.key];
    const urls = crabAssets.CRAB_SHEET_URLS[next.key];
    if (!sheet || !urls || !crabState.root || !crabState.strip) return;
    const [cw, ch] = mascotCore.cellSize(sheet, crabAssets.CRAB_GUTTER);
    crabState.stage.current = { key: next.key, mode: next.mode, priority: next.priority, start: now };
    if (crabState.stage.reaction && crabState.stage.reaction.key === next.key) {
      crabState.stage.reaction.fresh = false;
    }
    const st = crabState.root.style;
    st.setProperty('--t3-cs-mascot-sheet', `url("${urls.body}")`);
    st.setProperty('--t3-cs-crab-ink', `url("${urls.ink}")`);
    st.setProperty('--t3-cs-mascot-x', String(sheet.box[0]));
    st.setProperty('--t3-cs-mascot-y', String(sheet.box[1]));
    st.setProperty('--t3-cs-mascot-w', String(sheet.box[2]));
    st.setProperty('--t3-cs-mascot-h', String(sheet.box[3]));
    st.setProperty('--t3-cs-mascot-cell-w', String(cw));
    st.setProperty('--t3-cs-mascot-columns', '8');
    st.setProperty('--t3-cs-mascot-strip-h', String(ch * Math.ceil(sheet.frames / 8)));
    crabState.root.setAttribute('data-animation', next.key);
    playCrabAnimation(crabState.strip, next.key, next.mode);
    if (!crabState.root.hasAttribute('data-ready')) crabState.root.setAttribute('data-ready', '');
  }

  function stepCrab() {
    if (destroyed || !crabState.root || !crabState.strip || !crabState.stage) return;
    const now = Date.now();
    if (
      crabState.stage.current &&
      crabState.stage.current.mode === 'once' &&
      !crabState.stage.current.done &&
      now - crabState.stage.current.start >= (crabAssets.CRAB_SHEETS[crabState.stage.current.key]?.frames || 1) * crabAssets.CRAB_FRAME_MS
    ) {
      crabState.stage.current.done = true;
      mascotCore.finishStage(crabState.stage, crabState.stage.current.key, now, Math.random);
    }
    const next = mascotCore.decideStage(crabState.stage, now, crabState.stage.level, {
      extras: mascotCore.CRAB_EXTRAS,
      extrasAllowed: !motionReduced() && !document.hidden,
      random: Math.random,
    });
    const switching =
      !crabState.stage.current ||
      next.key !== crabState.stage.current.key ||
      (crabState.stage.reaction && crabState.stage.reaction.fresh);
    const settled = mascotCore.switchSettles(crabState.stage, next, now);
    if (switching && settled) showCrabSheet(next, now);
    if (crabState.stage.timer) clearTimeout(crabState.stage.timer);
    crabState.stage.timer = null;
    const at = mascotCore.nextDecisionAt(
      crabState.stage,
      now,
      switching && !settled,
      (k) => (crabAssets.CRAB_SHEETS[k]?.frames || 1) * crabAssets.CRAB_FRAME_MS
    );
    if (at !== Infinity) {
      crabState.stage.timer = setTimeout(() => {
        crabState.stage.timer = null;
        stepCrab();
      }, Math.max(0, at - now));
    }
  }

  function buildCrabNode() {
    const root = document.createElement('span');
    root.className = 't3-cs-crab';
    root.setAttribute('aria-hidden', 'true');
    const sprite = document.createElement('span');
    sprite.className = 't3-cs-crab-sprite';
    const strip = document.createElement('span');
    strip.className = 't3-cs-crab-strip';
    sprite.appendChild(strip);
    root.appendChild(sprite);

    const hit = document.createElement('span');
    hit.className = 't3-cs-crab-hit';
    hit.title = '戳戳 Clawd · 连点 4 下挠痒痒 · 拖拽摇晃';
    hit.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      crabState.stage.quietSince = Date.now();
      crabState.stage.press = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, lifted: false };
      try {
        hit.setPointerCapture(ev.pointerId);
      } catch {}
    });
    hit.addEventListener('pointermove', (ev) => {
      const p = crabState.stage.press;
      if (!p || p.lifted || ev.pointerId !== p.id) return;
      if (Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < 4) return;
      p.lifted = true;
      crabState.stage.clicks = [];
      crabState.stage.reaction = { key: 'drag', mode: 'loop', fresh: true };
      stepCrab();
    });
    const endPress = (ev, allowPoke) => {
      const p = crabState.stage.press;
      if (!p || ev.pointerId !== p.id) return;
      const lifted = p.lifted;
      crabState.stage.press = null;
      if (lifted) {
        crabState.stage.reaction = null;
        stepCrab();
        return;
      }
      if (!allowPoke) return;
      const now = Date.now();
      if (crabState.stage.clicks.length > 0 && now - crabState.stage.clicks[crabState.stage.clicks.length - 1] > 450) {
        crabState.stage.clicks = [];
      }
      crabState.stage.clicks.push(now);
      if (crabState.stage.clicks.length >= 4) {
        crabState.stage.clicks = [];
        crabState.stage.reaction = { key: 'tickle', mode: 'once', fresh: true };
        stepCrab();
        return;
      }
      const box = hit.getBoundingClientRect();
      const key = ev.clientX - box.left < box.width / 2 ? 'poke-left' : 'poke-right';
      crabState.stage.reaction = { key, mode: 'once', fresh: true };
      stepCrab();
    };
    hit.addEventListener('pointerup', (ev) => endPress(ev, true));
    hit.addEventListener('pointercancel', (ev) => endPress(ev, false));
    hit.addEventListener('click', (ev) => ev.stopPropagation());
    root.appendChild(hit);
    return { root, sprite, strip };
  }

  function unmountCrab() {
    if (crabState.stage?.timer) clearTimeout(crabState.stage.timer);
    if (crabState.stage?.animation) crabState.stage.animation.cancel();
    if (crabState.root && crabState.root.parentElement) crabState.root.parentElement.removeChild(crabState.root);
    if (crabState.anchor) crabState.anchor.removeAttribute('data-t3-cs-crab-anchor');
    crabState.root = null;
    crabState.sprite = null;
    crabState.strip = null;
    crabState.anchor = null;
    if (mascotCore) crabState.stage = mascotCore.freshStage(Date.now());
  }

  function syncCrab() {
    const host =
      cfg.mascot === 'crab' && mascotCore && crabAssets
        ? document.querySelector('[data-workspace-area="conversation"] [data-slot="composer-host"]') ||
          document.querySelector('[data-chat-canvas="true"] [data-slot="composer-host"]') ||
          document.querySelector('[data-slot="composer-host"]:not([data-workspace-area="panel"] [data-slot="composer-host"])') ||
          document.querySelector('[data-chat-composer-form="true"]:not([data-workspace-area="panel"] [data-chat-composer-form="true"])')
        : null;
    if (!host) {
      unmountCrab();
      return;
    }
    let needsStep = false;
    if (!crabState.root) {
      const built = buildCrabNode();
      crabState.root = built.root;
      crabState.sprite = built.sprite;
      crabState.strip = built.strip;
      needsStep = true;
    }
    if (crabState.root.parentElement !== host) {
      if (crabState.anchor) crabState.anchor.removeAttribute('data-t3-cs-crab-anchor');
      host.setAttribute('data-t3-cs-crab-anchor', 'composer');
      host.appendChild(crabState.root);
      crabState.anchor = host;
      needsStep = true;
    }
    const now = Date.now();
    const activity = detectLiveActivity();
    if (crabState.wasRunning && !activity.isRunning) {
      mascotCore.takeMoment(crabState.stage, activity.hasError ? 'error' : 'attention', now);
      needsStep = true;
    }
    crabState.wasRunning = activity.isRunning;

    let nextLevel;
    if (activity.isRunning) {
      nextLevel = mascotCore.levelFromActiveInfo({ isRunning: true, isThinking: true });
    } else if (activity.isTyping) {
      nextLevel = { state: 'busy', variant: 'laptop', priority: 2 };
    } else {
      nextLevel = mascotCore.levelFromActiveInfo(null);
    }

    if (!crabState.stage.level || crabState.stage.level.state !== nextLevel.state || crabState.stage.level.variant !== nextLevel.variant) {
      crabState.stage.level = nextLevel;
      needsStep = true;
    }
    if (needsStep || !crabState.stage.current) stepCrab();
  }

  // ── 5. Codex Starry Effort Slider (Inline + Standalone Floating Popover) ─
  const activeEffortSliders = new WeakMap(); // radiogroup -> { el, sig, cancelRaf }
  const boundSplitListeners = new Map(); // picker -> { onClick, onPointerDown }
  let effortStealthAnchor = null;
  let effortStealthArmedAt = 0;

  const STEALTH_INLINE_PROPS = [
    ['position', 'relative'],
    ['background', 'transparent'],
    ['background-color', 'transparent'],
    ['backdrop-filter', 'none'],
    ['-webkit-backdrop-filter', 'none'],
    ['filter', 'none'],
    ['border', '0'],
    ['box-shadow', 'none'],
    ['padding', '0'],
    ['overflow', 'visible'],
    ['pointer-events', 'none'],
  ];

  function setPopupStealthInline(popup, enabled) {
    if (!popup || !popup.style) return;
    const pos = popup.closest ? popup.closest('[data-slot="popover-positioner"]') : null;
    if (enabled) {
      popup.setAttribute('data-t3-cs-stealth-popup', '1');
      for (const [k, v] of STEALTH_INLINE_PROPS) popup.style.setProperty(k, v, 'important');
      if (pos && pos.style) {
        pos.style.setProperty('backdrop-filter', 'none', 'important');
        pos.style.setProperty('-webkit-backdrop-filter', 'none', 'important');
        pos.style.setProperty('background', 'transparent', 'important');
        pos.style.setProperty('overflow', 'visible', 'important');
      }
    } else {
      popup.removeAttribute('data-t3-cs-stealth-popup');
      for (const [k] of STEALTH_INLINE_PROPS) popup.style.removeProperty(k);
      popup.style.removeProperty('left');
      popup.style.removeProperty('top');
      if (pos && pos.style) {
        pos.style.removeProperty('backdrop-filter');
        pos.style.removeProperty('-webkit-backdrop-filter');
        pos.style.removeProperty('background');
        pos.style.removeProperty('overflow');
      }
    }
  }

  function clearEffortStealth() {
    effortStealthAnchor = null;
    effortStealthArmedAt = 0;
    document.documentElement?.removeAttribute('data-t3-cs-effort-stealth');
    document.querySelectorAll('[data-t3-cs-stealth-popup="1"]').forEach((p) => setPopupStealthInline(p, false));
    document.querySelectorAll('.t3-cs-effort-floating').forEach((n) => {
      if (typeof n._cleanup === 'function') n._cleanup();
      n.remove();
    });
    document.querySelectorAll('[data-model-picker-effort="true"] [data-t3-cs-effort-wrapped="1"]').forEach((rg) => {
      if (!rg.parentElement?.querySelector('.t3-cs-effort-inline')) {
        rg.removeAttribute('data-t3-cs-effort-wrapped');
      }
    });
  }

  function dismissStealthEffortPopover() {
    if (document.documentElement?.getAttribute('data-t3-cs-effort-stealth') !== '1') return;
    const openPicker = document.querySelector(
      '[data-chat-provider-model-picker="true"][data-popup-open], [data-chat-provider-model-picker="true"][aria-expanded="true"]'
    );
    clearEffortStealth();
    if (openPicker) {
      try {
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0 }));
      } catch {}
      setTimeout(() => {
        if (!destroyed && (openPicker.hasAttribute('data-popup-open') || openPicker.getAttribute('aria-expanded') === 'true')) {
          try {
            openPicker.click();
          } catch {}
        }
      }, 20);
    }
  }

  function effortDescFor(levelName) {
    const norm = String(levelName || '').trim().toLowerCase().replace(/\s+/g, '');
    if (norm === 'low' || norm === 'minimal' || norm === 'light') return '极速响应 · 适合快速问答与轻量修改';
    if (norm === 'medium' || norm === 'med') return '均衡推理 · 兼顾响应速度与思考深度';
    if (norm === 'high') return '深度思考 · 适合复杂编码与多步调试';
    if (norm === 'extrahigh' || norm === 'extra' || norm === 'xhigh') return '超强推理 · 扩展思考预算与架构推演';
    if (norm === 'max') return '极限推理 · 最大化思考深度与自我校验';
    if (norm === 'ultra') return '终极推理 · 超长链深度推演与全局审校';
    return '';
  }

  function resetInlineEffortSliders() {
    clearEffortStealth();
    document.querySelectorAll('.t3-cs-effort-inline').forEach((el) => {
      if (typeof el._cleanup === 'function') el._cleanup();
      el.remove();
    });
    document.querySelectorAll('[data-t3-cs-effort-wrapped]').forEach((el) => el.removeAttribute('data-t3-cs-effort-wrapped'));
  }

  function buildCodexInlineSlider(radios, selectedIdx, styleMode, onSelectIdx, opts = {}) {
    const isCompact = Boolean(opts && opts.compact);
    const knobSize = isCompact ? 32 : effortCore.CODEX_KNOB_SIZE;
    const knobRadius = knobSize / 2;
    const titleLabel =
      (opts && opts.titleText) ||
      (isCompact ? (getLang() === 'en' ? 'Reasoning' : '推理等级') : getLang() === 'en' ? 'Reasoning Effort' : '思考深度');

    const count = radios.length;
    const steps = radios.map((btn) => {
      const rawLevel = btn.getAttribute('data-effort-level') || (btn.textContent || '').trim();
      const display = rawLevel.replace(/\s*默认\s*$/i, '').trim() || rawLevel;
      const isDefault = /默认|default/i.test(btn.textContent || '');
      return {
        btn,
        id: display.toLowerCase().replace(/\s+/g, ''),
        display,
        isDefault,
        desc: effortDescFor(display),
      };
    });

    const wrap = document.createElement('div');
    wrap.className = isCompact ? 't3-cs-effort-inline t3-cs-effort-floating' : 't3-cs-effort-inline';
    wrap.setAttribute('data-effort-style', styleMode);
    if (isCompact) wrap.setAttribute('data-effort-compact', '1');

    let currentIdx = Math.max(0, Math.min(count - 1, selectedIdx));
    let rafId = 0;

    if (styleMode === 'claude' && effortCore) {
      const maxIdx = Math.max(1, count - 1);
      let currentProgress = currentIdx / maxIdx;
      let matrixStartTime = performance.now();
      const matrixState = { field: null };

      const initStep = steps[currentIdx] || steps[0];
      wrap.innerHTML = `
        <div class="t3-cs-codex-head">
          <span class="t3-cs-codex-title">${escapeHtml(titleLabel)}</span>
          <span class="t3-cs-codex-value">${escapeHtml(initStep.display)}</span>
        </div>
        <div class="t3-cs-claude-track" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="${maxIdx}" aria-valuenow="${currentIdx}" aria-valuetext="${escapeHtml(initStep.display)}">
          <div class="t3-cs-claude-groove">
            <div class="t3-cs-claude-fill"></div>
            <canvas class="t3-cs-claude-matrix"></canvas>
          </div>
          <div class="t3-cs-claude-knob"></div>
        </div>
        ${
          isCompact
            ? ''
            : `<div class="t3-cs-effort-chips">
          ${steps.map((s, i) => `<button type="button" class="t3-cs-effort-chip${i === currentIdx ? ' is-active' : ''}" data-idx="${i}">${escapeHtml(s.display)}</button>`).join('')}
        </div>
        <div class="t3-cs-effort-desc">${escapeHtml(initStep.desc)}</div>`
        }
      `;

      const valEl = wrap.querySelector('.t3-cs-codex-value');
      const track = wrap.querySelector('.t3-cs-claude-track');
      const knob = wrap.querySelector('.t3-cs-claude-knob');
      const canvas = wrap.querySelector('.t3-cs-claude-matrix');
      const chips = Array.from(wrap.querySelectorAll('.t3-cs-effort-chip'));
      const descEl = wrap.querySelector('.t3-cs-effort-desc');

      const paintMatrix = () => {
        if (!canvas || !wrap.isConnected) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const cssW = Math.max(160, Math.round(canvas.clientWidth || 204));
        const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
        const wDev = Math.round(cssW * dpr);
        const hDev = Math.round(effortCore.BAND_H * dpr);
        if (canvas.width !== wDev || canvas.height !== hDev) {
          canvas.width = wDev;
          canvas.height = hDev;
        }
        ctx.clearRect(0, 0, wDev, hDev);
        if (currentIdx !== count - 1) return;
        if (!matrixState.field || matrixState.field.widthDev !== wDev) {
          matrixState.field = effortCore.solveField(wDev, dpr);
        }
        const dark = isDarkTheme();
        const accent = dark ? [163, 89, 255] : [124, 58, 237];
        const flash = dark ? [242, 232, 255] : [196, 181, 253];
        const t = motionReduced() ? 10 : Math.max(0, (performance.now() - matrixStartTime) / 1000);
        const rgb = [0, 0, 0];
        for (const block of matrixState.field.blocks) {
          if (block.fade <= 0.004) continue;
          const phase = motionReduced() ? 1 : effortCore.arrivalPhase(t, block.entrance);
          const rise = motionReduced() ? 1 : effortCore.arrivalRise(phase);
          if (rise <= 0.004) continue;
          const glow = motionReduced() ? 0 : effortCore.arrivalGlow(phase);
          const flashShare = effortCore.flashAt(block, t);
          const flow = effortCore.flowAt(block, t);
          effortCore.composeBlockColour(accent, flash, flashShare, glow, flow, rgb);
          const alpha = Math.max(0, Math.min(0.95, block.fade * rise * (0.3 + 0.64 * Math.max(flashShare, flow, glow))));
          if (alpha <= 0.01) continue;
          ctx.fillStyle = `rgba(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])},${alpha.toFixed(3)})`;
          ctx.fillRect(block.x, block.y, block.size, block.size);
        }
      };

      const stepMatrixLoop = () => {
        if (!wrap.isConnected) {
          rafId = 0;
          return;
        }
        paintMatrix();
        if (currentIdx === count - 1 && !motionReduced()) rafId = requestAnimationFrame(stepMatrixLoop);
        else rafId = 0;
      };

      const applyVisual = (prog, idx, commit) => {
        const wasApex = currentIdx === count - 1;
        currentProgress = Math.max(0, Math.min(1, prog));
        currentIdx = Math.max(0, Math.min(count - 1, idx));
        const st = steps[currentIdx];
        const apex = currentIdx === count - 1;
        wrap.style.setProperty('--t3-cs-effort-progress', currentProgress.toFixed(4));
        wrap.style.setProperty('--t3-cs-effort-ink', apex ? '#a359ff' : '#6d6eff');
        if (apex) wrap.setAttribute('data-effort-apex', '1');
        else wrap.removeAttribute('data-effort-apex');
        if (valEl) {
          valEl.textContent = st.display;
          valEl.style.color = apex ? '#a359ff' : '#6d6eff';
        }
        if (descEl) descEl.textContent = st.desc;
        chips.forEach((c, i) => c.classList.toggle('is-active', i === currentIdx));
        const tw = track.clientWidth || 204;
        knob.style.setProperty('--t3-cs-knob-x', `${(currentProgress * Math.max(1, tw - 14)).toFixed(2)}px`);
        if (apex && !wasApex) matrixStartTime = performance.now();
        paintMatrix();
        if (apex && !rafId && !motionReduced()) rafId = requestAnimationFrame(stepMatrixLoop);
        else if (!apex && rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (commit) onSelectIdx(currentIdx);
      };

      requestAnimationFrame(() => applyVisual(currentProgress, currentIdx, false));

      let activePtr = false;
      const resolvePtr = (cx) => {
        const r = track.getBoundingClientRect();
        const span = Math.max(1, r.width - 14);
        const rawX = Math.max(0, Math.min(span, cx - r.left - 7));
        const idx = effortCore.nearestStepIndex(rawX, span, count);
        return { prog: effortCore.dampTravel(rawX, span, count) / span, idx };
      };
      track.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        ev.stopPropagation();
        activePtr = true;
        try { track.setPointerCapture(ev.pointerId); } catch {}
        const { prog, idx } = resolvePtr(ev.clientX);
        applyVisual(prog, idx, false);
      });
      track.addEventListener('pointermove', (ev) => {
        if (!activePtr) return;
        const { prog, idx } = resolvePtr(ev.clientX);
        applyVisual(prog, idx, false);
      });
      const donePtr = (ev) => {
        if (!activePtr) return;
        activePtr = false;
        const { idx } = resolvePtr(ev.clientX);
        applyVisual(idx / maxIdx, idx, true);
      };
      track.addEventListener('pointerup', donePtr);
      track.addEventListener('pointercancel', donePtr);
      track.addEventListener('keydown', (ev) => {
        let next = -1;
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') next = Math.min(count - 1, currentIdx + 1);
        else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') next = Math.max(0, currentIdx - 1);
        else if (ev.key === 'Home') next = 0;
        else if (ev.key === 'End') next = count - 1;
        if (next >= 0) {
          ev.preventDefault();
          applyVisual(next / maxIdx, next, true);
        }
      });
      chips.forEach((c) => {
        c.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const idx = Number(c.getAttribute('data-idx') || 0);
          applyVisual(idx / maxIdx, idx, true);
        });
      });

      wrap._syncExternalIdx = (newIdx) => {
        if (activePtr) return;
        if (newIdx !== currentIdx && newIdx >= 0 && newIdx < count) {
          applyVisual(newIdx / maxIdx, newIdx, false);
        }
      };
      wrap._cleanup = () => {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
      };
      return wrap;
    }

    // Default: ChatGPT Codex Starry Effort Slider (22 stars + blue->violet->deep-purple energy + nebula sweep + spring physics)
    const initPct = effortCore.codexPctFromIndex(currentIdx, count);
    const motion = { x: initPct, v: 0, a: 0, target: initPct };
    let dragging = false;
    let pointerActive = false;
    let downClientX = 0;
    let snapTargetIdx = currentIdx;
    let shownIdx = currentIdx;
    let lastAt = performance.now();
    let starAnimCache = null;

    const particles = effortCore.CODEX_PARTICLES;
    const ticksHtml = steps
      .map(
        (s, idx) =>
          `<span class="t3-cs-codex-tick" data-tick-idx="${idx}" data-on="${idx <= currentIdx ? '1' : '0'}" style="left:${effortCore.codexKnobOffsetOf(effortCore.codexPctFromIndex(idx, count))}" title="${escapeHtml(s.display)}"></span>`
      )
      .join('');

    const starsHtml = particles
      .map((p, idx) => {
        const dur = effortCore.codexStarDurationFor(idx);
        const delay = effortCore.codexStarDelayFor(idx, dur, particles);
        const bright = effortCore.codexStarBrightnessFor(idx);
        return `<span class="t3-cs-codex-star" style="top:${p.y.toFixed(3)}%;animation-duration:${dur.toFixed(3)}s;animation-delay:${delay.toFixed(3)}s"><span class="t3-cs-codex-star-dot" style="--t3-cs-codex-b:${bright.toFixed(3)};opacity:0"></span></span>`;
      })
      .join('');

    const isCanvasGalaxy = styleMode === 'galaxy' || styleMode === 'comet';
    const initStep = steps[currentIdx] || steps[0];
    wrap.innerHTML = `
      <div class="t3-cs-codex-head">
        <span class="t3-cs-codex-title">${escapeHtml(titleLabel)}</span>
        <span class="t3-cs-codex-value">${escapeHtml(initStep.display)}</span>
      </div>
      <div class="t3-cs-codex-track" role="slider" tabindex="0" aria-label="${escapeHtml(titleLabel)}" aria-valuemin="0" aria-valuemax="${Math.max(0, count - 1)}" aria-valuenow="${currentIdx}" aria-valuetext="${escapeHtml(initStep.display)}">
        ${isCanvasGalaxy ? '<canvas class="t3-cs-galaxy-canvas"></canvas>' : ''}
        <div class="t3-cs-codex-fill"></div>
        <div class="t3-cs-codex-energy"><div class="t3-cs-codex-sweep"></div></div>
        <div class="t3-cs-codex-stars">${starsHtml}</div>
        ${ticksHtml}
        <div class="t3-cs-codex-knob"></div>
      </div>
      ${
        isCompact
          ? ''
          : `<div class="t3-cs-effort-chips">
        ${steps
          .map(
            (s, idx) =>
              `<button type="button" class="t3-cs-effort-chip${idx === currentIdx ? ' is-active' : ''}" data-idx="${idx}">${escapeHtml(s.display)}</button>`
          )
          .join('')}
      </div>
      <div class="t3-cs-effort-desc">${escapeHtml(initStep.desc)}</div>`
      }
    `;

    const valEl = wrap.querySelector('.t3-cs-codex-value');
    const track = wrap.querySelector('.t3-cs-codex-track');
    const fillEl = wrap.querySelector('.t3-cs-codex-fill');
    const energyEl = wrap.querySelector('.t3-cs-codex-energy');
    const starsEl = wrap.querySelector('.t3-cs-codex-stars');
    const knobEl = wrap.querySelector('.t3-cs-codex-knob');
    const tickEls = Array.from(wrap.querySelectorAll('.t3-cs-codex-tick'));
    const starTrackEls = Array.from(wrap.querySelectorAll('.t3-cs-codex-star'));
    const starDotEls = Array.from(wrap.querySelectorAll('.t3-cs-codex-star-dot'));
    const chipEls = Array.from(wrap.querySelectorAll('.t3-cs-effort-chip'));
    const descEl = wrap.querySelector('.t3-cs-effort-desc');

    const updateStarRates = (pct) => {
      const rate = motionReduced() ? Math.max(0.25, effortCore.codexSpeedFor(pct) / 2.6) : effortCore.codexSpeedFor(pct);
      if (!starAnimCache) {
        starAnimCache = starTrackEls.map((el) => {
          try {
            const list = typeof el.getAnimations === 'function' ? el.getAnimations() : [];
            return list && list.length > 0 ? list : null;
          } catch {
            return null;
          }
        });
      }
      for (let i = 0; i < starAnimCache.length; i++) {
        const anims = starAnimCache[i];
        if (!anims) continue;
        for (let a = 0; a < anims.length; a++) {
          try {
            anims[a].playbackRate = rate;
          } catch {}
        }
      }
    };

    const resolveKnobOffset = (pct) => {
      const trackW = track ? track.clientWidth || 0 : 0;
      if (trackW > knobSize) {
        const px = knobRadius + effortCore.codexClamp01(pct) * (trackW - knobSize);
        return `${px.toFixed(2)}px`;
      }
      return effortCore.codexKnobOffsetOf(pct);
    };

    const applyShown = (shownPct, displayIdx) => {
      const clampedPct = effortCore.codexClamp01(shownPct);
      const safeIdx = Math.max(0, Math.min(count - 1, displayIdx));
      const st = steps[safeIdx] || steps[0];
      const energy = effortCore.codexEnergyFor(clampedPct);
      const knobOffset = resolveKnobOffset(clampedPct);

      wrap.setAttribute('data-energy', energy > 0 ? '1' : '0');
      wrap.style.setProperty('--t3-cs-codex-energy', String(energy));

      if (fillEl) {
        fillEl.style.width = knobOffset;
        fillEl.style.background = effortCore.codexFillBackgroundFor(clampedPct);
      }
      if (energyEl) energyEl.style.width = knobOffset;
      if (starsEl) {
        starsEl.style.width = knobOffset;
        starsEl.style.opacity = effortCore.codexStarLayerOpacityFor(clampedPct).toFixed(3);
      }
      if (knobEl) knobEl.style.left = knobOffset;

      const progress = effortCore.codexStarProgressFor(clampedPct, count);
      const glow = 0.45 + 0.55 * progress;
      for (let s = 0; s < starDotEls.length; s++) {
        const dot = starDotEls[s];
        const reveal = effortCore.codexParticleReveal(s, progress, starDotEls.length);
        const bright = effortCore.codexStarBrightnessFor(s) * glow;
        dot.style.setProperty('--t3-cs-codex-b', bright.toFixed(3));
        dot.style.opacity = reveal.toFixed(3);
      }
      updateStarRates(clampedPct);

      for (let t = 0; t < tickEls.length; t++) {
        tickEls[t].setAttribute('data-on', t <= safeIdx ? '1' : '0');
        tickEls[t].style.left = resolveKnobOffset(effortCore.codexPctFromIndex(t, count));
      }
      for (let c = 0; c < chipEls.length; c++) {
        chipEls[c].classList.toggle('is-active', c === safeIdx);
      }
      if (valEl && st) {
        if (valEl.textContent !== st.display) valEl.textContent = st.display;
        valEl.style.color = effortCore.codexValueColorFor(clampedPct, st);
      }
      if (descEl && st) descEl.textContent = st.desc;
      if (track && st) {
        track.setAttribute('aria-valuenow', String(safeIdx));
        track.setAttribute('aria-valuetext', st.display);
      }
    };

    const runMotionLoop = () => {
      if (rafId) cancelAnimationFrame(rafId);
      const tick = (now) => {
        if (!wrap.isConnected) {
          rafId = 0;
          return;
        }
        const dt = Math.min(0.05, Math.max(0.001, (now - lastAt) / 1000));
        lastAt = now;
        effortCore.codexMotionStep(motion, dt);
        shownIdx = dragging ? effortCore.codexIndexFromPct(motion.x, count) : snapTargetIdx;
        applyShown(motion.x, shownIdx);
        if (!effortCore.codexMotionSettled(motion) && !motionReduced()) {
          rafId = requestAnimationFrame(tick);
        } else {
          motion.x = motion.target;
          motion.v = 0;
          motion.a = 0;
          shownIdx = snapTargetIdx;
          applyShown(motion.target, snapTargetIdx);
          rafId = 0;
        }
      };
      lastAt = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const setTarget = (targetPct, nextIdx, commit) => {
      const clampedTarget = effortCore.codexClamp01(targetPct);
      const boundedIdx = Math.max(0, Math.min(count - 1, nextIdx));
      snapTargetIdx = boundedIdx;
      motion.target = clampedTarget;
      if (commit) {
        currentIdx = boundedIdx;
        onSelectIdx(boundedIdx);
      }
      const trackW = track ? track.clientWidth || 0 : 0;
      if (motionReduced() || trackW <= 0) {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        motion.x = clampedTarget;
        motion.v = 0;
        motion.a = 0;
        shownIdx = boundedIdx;
        applyShown(clampedTarget, boundedIdx);
      } else {
        shownIdx = boundedIdx;
        applyShown(motion.x, boundedIdx);
        runMotionLoop();
      }
    };

    // Initial render after layout so clientWidth is accurate
    applyShown(initPct, currentIdx);
    requestAnimationFrame(() => {
      if (wrap.isConnected) applyShown(motion.x, shownIdx);
    });

    const pctFromClientX = (clientX) => {
      const r = track.getBoundingClientRect();
      const trackW = track.clientWidth || r.width || 1;
      const localX = clientX - r.left;
      const usable = Math.max(1, trackW - knobSize);
      return effortCore.codexClamp01((localX - knobRadius) / usable);
    };

    track.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      pointerActive = true;
      dragging = false;
      downClientX = ev.clientX;
      try {
        track.setPointerCapture(ev.pointerId);
      } catch {}
      const pct = pctFromClientX(ev.clientX);
      const idx = effortCore.codexIndexFromPct(pct, count);
      setTarget(pct, idx, false);
    });

    track.addEventListener('pointermove', (ev) => {
      if (!pointerActive) return;
      if (!dragging && Math.abs(ev.clientX - downClientX) >= effortCore.DRAG_THRESHOLD_PX) {
        dragging = true;
      }
      if (!dragging) return;
      const pct = pctFromClientX(ev.clientX);
      const idx = effortCore.codexIndexFromPct(pct, count);
      setTarget(pct, idx, false);
    });

    const finishPointer = (ev) => {
      if (!pointerActive) return;
      pointerActive = false;
      dragging = false;
      const pct = pctFromClientX(ev.clientX);
      const idx = effortCore.codexIndexFromPct(pct, count);
      setTarget(effortCore.codexPctFromIndex(idx, count), idx, true);
    };
    track.addEventListener('pointerup', finishPointer);
    track.addEventListener('pointercancel', finishPointer);

    track.addEventListener('keydown', (ev) => {
      let next = -1;
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') next = Math.min(count - 1, currentIdx + 1);
      else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') next = Math.max(0, currentIdx - 1);
      else if (ev.key === 'Home') next = 0;
      else if (ev.key === 'End') next = count - 1;
      if (next >= 0) {
        ev.preventDefault();
        setTarget(effortCore.codexPctFromIndex(next, count), next, true);
      }
    });

    chipEls.forEach((chip) => {
      chip.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const idx = Number(chip.getAttribute('data-idx') || 0);
        setTarget(effortCore.codexPctFromIndex(idx, count), idx, true);
      });
    });

    let galaxyRaf = 0;
    const galCanvas = isCanvasGalaxy ? wrap.querySelector('.t3-cs-galaxy-canvas') : null;
    if (galCanvas) {
      const gNoise = (i, s) => {
        const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
        return v - Math.floor(v);
      };
      const gStars = Array.from({ length: 94 }, (_, i) => ({
        x: (i + gNoise(i, 1)) / 94,
        y: 0.1 + 0.8 * gNoise(i, 2),
        depth: i % 3,
        phase: gNoise(i, 3) * Math.PI * 2,
        r: 0.42 + 0.34 * (i % 3) + 0.24 * gNoise(i, 5),
      }));
      const drawGalaxy = (ts) => {
        if (!wrap.isConnected) {
          galaxyRaf = 0;
          return;
        }
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        const w = track.clientWidth || 280;
        const h = track.clientHeight || (isCompact ? 36 : 28);
        const rw = Math.round(w * dpr);
        const rh = Math.round(h * dpr);
        if (galCanvas.width !== rw || galCanvas.height !== rh) {
          galCanvas.width = rw;
          galCanvas.height = rh;
        }
        const ctx = galCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          const pct = effortCore.codexClamp01(motion.x);
          const knobX = knobRadius + pct * Math.max(0, w - knobSize);
          const fillW = Math.min(w, Math.max(knobRadius * 1.45, knobX + knobRadius * 0.45));
          const t = motionReduced() ? 2.4 : ts / 1000;
          const gradColors =
            pct < 0.28
              ? ['#1e3a8a', '#3b82f6', '#60a5fa']
              : pct < 0.58
              ? ['#312e81', '#4f46e5', '#818cf8']
              : pct < 0.86
              ? ['#3b1178', '#7c3aed', '#c084fc']
              : ['#4c1d95', '#c026d3', '#f97316'];
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(0, 0, fillW, h, h / 2);
          ctx.clip();
          const gr = ctx.createLinearGradient(0, 0, fillW, 0);
          gr.addColorStop(0, gradColors[0]);
          gr.addColorStop(0.55, gradColors[1]);
          gr.addColorStop(1, gradColors[2]);
          ctx.fillStyle = gr;
          ctx.fillRect(0, 0, fillW, h);

          if (styleMode === 'galaxy') {
            for (let r = 0; r < 2; r++) {
              ctx.beginPath();
              const yAt = (x) =>
                h * (0.42 + r * 0.16 + 0.16 * Math.sin(x / 40 + t * 0.65 + r * 2.1) + 0.09 * Math.sin(x / 20 - t * 0.4));
              ctx.moveTo(-4, yAt(-4));
              for (let x = 0; x <= fillW + 6; x += 6) ctx.lineTo(x, yAt(x));
              for (let x = fillW + 6; x >= -4; x -= 6) ctx.lineTo(x, yAt(x) + 4.5 + 2.2 * Math.sin(x / 28 + t));
              ctx.closePath();
              ctx.fillStyle = r === 0 ? 'rgba(255,240,255,0.22)' : 'rgba(173,211,255,0.18)';
              ctx.fill();
            }
          } else {
            const cg = ctx.createLinearGradient(Math.max(0, knobX - 160), 0, knobX, 0);
            cg.addColorStop(0, 'rgba(255,255,255,0)');
            cg.addColorStop(0.68, 'rgba(255,255,255,0.26)');
            cg.addColorStop(1, 'rgba(255,255,255,0.78)');
            ctx.fillStyle = cg;
            ctx.fillRect(0, h / 2 - 2.2, knobX, 4.4);
          }

          for (const st of gStars) {
            const spd = 6 + pct * 26 + st.depth * (5 + pct * 12);
            const sx = ((st.x * w + t * spd) % (w + 4)) - 2;
            if (sx > fillW - 3) continue;
            const sy = st.y * h + Math.sin(t * 1.1 + st.phase) * (0.7 + st.depth * 0.3);
            const al = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.2 + st.phase));
            ctx.fillStyle = `rgba(255,250,255,${al.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
        if (!motionReduced()) galaxyRaf = requestAnimationFrame(drawGalaxy);
        else galaxyRaf = 0;
      };
      galaxyRaf = requestAnimationFrame(drawGalaxy);
    }

    wrap._syncExternalIdx = (newIdx) => {
      if (pointerActive || dragging) return;
      if (newIdx !== currentIdx && newIdx >= 0 && newIdx < count) {
        currentIdx = newIdx;
        setTarget(effortCore.codexPctFromIndex(newIdx, count), newIdx, false);
      }
    };
    wrap._cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (galaxyRaf) cancelAnimationFrame(galaxyRaf);
      galaxyRaf = 0;
    };
    return wrap;
  }

  function positionFloatingEffort(floatingEl, popupEl, anchorEl) {
    if (!floatingEl || !popupEl) return;
    const targetAnchor =
      (anchorEl && anchorEl.isConnected ? anchorEl : null) ||
      document.querySelector('[data-t3-cs-effort-zone="1"]') ||
      document.querySelector('[data-chat-provider-model-picker="true"]');
    if (!targetAnchor) return;
    const ancRect = targetAnchor.getBoundingClientRect();
    const compEl =
      (targetAnchor.closest && targetAnchor.closest('[data-slot="composer-host"]')) ||
      document.querySelector('[data-slot="composer-host"]');
    const compRect = compEl ? compEl.getBoundingClientRect() : null;
    const posEl = (popupEl.closest && popupEl.closest('[data-slot="popover-positioner"]')) || popupEl.parentElement;
    const posRect = posEl ? posEl.getBoundingClientRect() : popupEl.getBoundingClientRect();
    const w = floatingEl.offsetWidth || Math.min(296, window.innerWidth - 24);
    const h = floatingEl.offsetHeight || 98;
    const idealRight = compRect ? Math.min(compRect.right - 10, ancRect.right + 86) : ancRect.right + 72;
    const desiredLeft = Math.max(12, Math.min(window.innerWidth - w - 12, idealRight - w));
    const aboveTop = ancRect.top - 10 - h;
    const desiredTop =
      aboveTop >= 12
        ? aboveTop
        : Math.max(12, Math.min(window.innerHeight - h - 12, ancRect.bottom + 10));
    const dx = Math.round(desiredLeft - posRect.left);
    const dy = Math.round(desiredTop - posRect.top);
    popupEl.style.setProperty('position', 'relative', 'important');
    popupEl.style.setProperty('left', `${dx}px`, 'important');
    popupEl.style.setProperty('top', `${dy}px`, 'important');
    floatingEl.style.left = '0px';
  }

  function syncModelPickerEffort() {
    const styleMode = normalizeEffortStyle(cfg.effortSliderStyle);
    const panes = Array.from(document.querySelectorAll('[data-model-picker-effort="true"]')).filter((pane) => {
      const pop = pane.closest('[data-slot="popover-popup"]');
      return !pop || (pop.hasAttribute('data-open') && !pop.hasAttribute('data-closed'));
    });
    const isStealth = document.documentElement?.getAttribute('data-t3-cs-effort-stealth') === '1';

    if (panes.length === 0) {
      if (isStealth && Date.now() - effortStealthArmedAt > 360) clearEffortStealth();
      return;
    }

    if (styleMode === 'native' || !effortCore) {
      resetInlineEffortSliders();
      return;
    }

    for (const pane of panes) {
      const popup = pane.closest('[data-slot="popover-popup"]');
      const radioGroup = pane.querySelector('[role="radiogroup"]');
      const radios = radioGroup ? Array.from(radioGroup.querySelectorAll('button[role="radio"][data-effort-level]')) : [];
      if (!radioGroup || radios.length < 2) {
        if (isStealth && Date.now() - effortStealthArmedAt > 360) clearEffortStealth();
        const stale = pane.querySelector('.t3-cs-effort-inline');
        if (stale) {
          if (typeof stale._cleanup === 'function') stale._cleanup();
          stale.remove();
        }
        if (radioGroup) radioGroup.removeAttribute('data-t3-cs-effort-wrapped');
        continue;
      }

      const selectedIdx = Math.max(0, radios.findIndex((r) => r.getAttribute('aria-checked') === 'true'));
      const modeTag = isStealth ? 'floating' : 'inline';
      const levelsSig = modeTag + '|' + styleMode + '|' + radios.map((r) => r.getAttribute('data-effort-level')).join(',');
      const existing = activeEffortSliders.get(radioGroup);

      if (existing && existing.el.isConnected && existing.sig === levelsSig) {
        if (typeof existing.el._syncExternalIdx === 'function') {
          existing.el._syncExternalIdx(selectedIdx);
        }
        continue;
      }

      // Clean up any previous slider (inline or floating)
      pane.querySelectorAll('.t3-cs-effort-inline').forEach((n) => {
        if (typeof n._cleanup === 'function') n._cleanup();
        n.remove();
      });
      document.querySelectorAll('.t3-cs-effort-floating').forEach((n) => {
        if (typeof n._cleanup === 'function') n._cleanup();
        n.remove();
      });

      radioGroup.setAttribute('data-t3-cs-effort-wrapped', '1');
      const commitIdx = (idx) => {
        const liveRadios = Array.from(radioGroup.querySelectorAll('button[role="radio"][data-effort-level]'));
        const targetBtn = liveRadios[idx];
        if (targetBtn && targetBtn.getAttribute('aria-checked') !== 'true') {
          targetBtn.click();
        }
      };

      if (isStealth && popup) {
        effortStealthArmedAt = 0;
        setPopupStealthInline(popup, true);
        const floatingEl = buildCodexInlineSlider(radios, selectedIdx, styleMode, commitIdx, { compact: true });
        popup.appendChild(floatingEl);
        positionFloatingEffort(floatingEl, popup, effortStealthAnchor);
        requestAnimationFrame(() => {
          if (floatingEl.isConnected && popup.isConnected) {
            positionFloatingEffort(floatingEl, popup, effortStealthAnchor);
          }
        });
        activeEffortSliders.set(radioGroup, { el: floatingEl, sig: levelsSig });
      } else {
        if (popup) setPopupStealthInline(popup, false);
        const sliderEl = buildCodexInlineSlider(radios, selectedIdx, styleMode, commitIdx, { compact: false });
        radioGroup.parentElement.insertBefore(sliderEl, radioGroup);
        activeEffortSliders.set(radioGroup, { el: sliderEl, sig: levelsSig });
      }
    }
  }

  function bindSplitModelPicker(picker) {
    if (!picker || boundSplitListeners.has(picker)) return;
    let suppressNextClick = false;

    const onClick = (ev) => {
      if (destroyed) return;
      if (suppressNextClick) {
        suppressNextClick = false;
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    };

    const onPointerDown = (ev) => {
      if (destroyed || ev.button !== 0) return;
      suppressNextClick = false;
      const effortZone = ev.target && ev.target.closest ? ev.target.closest('[data-t3-cs-effort-zone="1"]') : null;
      const isOpen = picker.hasAttribute('data-popup-open') || picker.getAttribute('aria-expanded') === 'true';
      const isStealth = document.documentElement?.getAttribute('data-t3-cs-effort-stealth') === '1';

      if (effortZone && normalizeEffortStyle(cfg.effortSliderStyle) !== 'native') {
        if (isOpen && isStealth) {
          // Clicking effort zone again while floating slider is open -> let Base-UI toggle closed cleanly
          return;
        }
        if (isOpen && !isStealth) {
          // Full model picker is open -> switch right into floating effort slider without closing!
          suppressNextClick = true;
          ev.preventDefault();
          ev.stopImmediatePropagation();
          effortStealthArmedAt = Date.now();
          effortStealthAnchor = effortZone;
          document.documentElement?.setAttribute('data-t3-cs-effort-stealth', '1');
          syncModelPickerEffort();
          return;
        }
        // Closed -> arm stealth mode so Base-UI opens invisibly and renders standalone starry slider
        effortStealthArmedAt = Date.now();
        effortStealthAnchor = effortZone;
        document.documentElement?.setAttribute('data-t3-cs-effort-stealth', '1');
        return;
      }

      // Left zone (Provider icon + Model name) clicked
      if (isOpen && isStealth) {
        // Seamlessly reveal the full Provider & Model picker instead of closing
        suppressNextClick = true;
        ev.preventDefault();
        ev.stopImmediatePropagation();
        clearEffortStealth();
        syncModelPickerEffort();
        return;
      }
      clearEffortStealth();
    };

    picker.addEventListener('click', onClick, true);
    picker.addEventListener('pointerdown', onPointerDown, true);
    boundSplitListeners.set(picker, { onClick, onPointerDown });
  }

  function syncComposerBadges() {
    const pickers = document.querySelectorAll('[data-chat-provider-model-picker="true"]');
    for (const picker of pickers) {
      bindSplitModelPicker(picker);

      const label = picker.querySelector('[data-composer-control-label="true"]');
      const iconEl = picker.querySelector('[data-chat-provider-model-picker-icon="true"]');
      const modelNameEl = picker.querySelector('[data-chat-provider-model-picker-label="true"]');
      if (!label) {
        picker.removeAttribute('data-t3-cs-split');
        if (modelNameEl) modelNameEl.removeAttribute('data-t3-cs-model-zone');
        continue;
      }

      const txt = (label.textContent || '').trim().toLowerCase();
      let lvl = '';
      if (/\bultra\b/.test(txt)) lvl = 'ultra';
      else if (/\bmax\b/.test(txt)) lvl = 'max';
      else if (/\bextra\b|\bxhigh\b/.test(txt)) lvl = 'xhigh';
      else if (/\bhigh\b/.test(txt)) lvl = 'high';
      else if (/\bmed(?:ium)?\b/.test(txt)) lvl = 'medium';
      else if (/\blow\b|\bmin(?:imal)?\b/.test(txt)) lvl = 'low';

      const effortWrap = label.parentElement;
      if (lvl) {
        if (label.getAttribute('data-t3-cs-effort') !== lvl) label.setAttribute('data-t3-cs-effort', lvl);
        if (picker.getAttribute('data-t3-cs-split') !== '1') picker.setAttribute('data-t3-cs-split', '1');
        if (effortWrap && effortWrap !== picker && effortWrap.getAttribute('data-t3-cs-effort-zone') !== '1') {
          effortWrap.setAttribute('data-t3-cs-effort-zone', '1');
          effortWrap.title = getLang() === 'en' ? 'Click to adjust reasoning effort' : '点击调节推理等级';
        }
        if (modelNameEl && modelNameEl.getAttribute('data-t3-cs-model-zone') !== '1') {
          modelNameEl.setAttribute('data-t3-cs-model-zone', '1');
          modelNameEl.title = getLang() === 'en' ? 'Click to switch provider & model' : '点击切换 Provider 与模型';
        }
        if (iconEl && !iconEl.hasAttribute('title')) {
          iconEl.title = getLang() === 'en' ? 'Click to switch provider & model' : '点击切换 Provider 与模型';
        }
      } else {
        if (label.hasAttribute('data-t3-cs-effort')) label.removeAttribute('data-t3-cs-effort');
        picker.removeAttribute('data-t3-cs-split');
        if (effortWrap) effortWrap.removeAttribute('data-t3-cs-effort-zone');
        if (modelNameEl) modelNameEl.removeAttribute('data-t3-cs-model-zone');
      }
    }
  }

  // ── 6. Smooth Gliding Caret (IME-safe on .composer-tiptap) ─────────────
  let isComposing = false;
  let caretTypingTimer = null;
  let caretRaf = 0;
  let pendingCaretTyping = false;
  const caretPrevState = new WeakMap();

  function teardownSmoothCarets() {
    if (caretTypingTimer) {
      clearTimeout(caretTypingTimer);
      caretTypingTimer = null;
    }
    if (caretRaf) {
      cancelAnimationFrame(caretRaf);
      caretRaf = 0;
    }
    document.querySelectorAll('.t3-cs-smooth-caret').forEach((n) => n.remove());
    document.querySelectorAll('[data-t3-cs-smooth-caret]').forEach((n) => n.removeAttribute('data-t3-cs-smooth-caret'));
    document.querySelectorAll('[data-t3-cs-caret-host]').forEach((n) => n.removeAttribute('data-t3-cs-caret-host'));
  }

  function measureCaret(ed) {
    const sel = document.getSelection && document.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!ed.contains(range.startContainer)) return null;
    const rects = range.getClientRects ? range.getClientRects() : [];
    const r0 = rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect();
    if (r0 && r0.height > 0 && (r0.left > 0 || r0.top > 0)) {
      return { left: r0.left, top: r0.top, height: r0.height };
    }
    const edRect = ed.getBoundingClientRect();
    const cs = getComputedStyle(ed);
    const padL = parseFloat(cs.paddingLeft || '0') || 0;
    const padT = parseFloat(cs.paddingTop || '0') || 0;
    const fontSize = parseFloat(cs.fontSize || '14') || 14;
    const p = ed.querySelector('p');
    const pRect = p ? p.getBoundingClientRect() : null;
    if (pRect && pRect.height > 0) {
      return { left: pRect.left, top: pRect.top + 1, height: Math.min(22, Math.max(16, Math.round(fontSize * 1.32))) };
    }
    return { left: edRect.left + padL, top: edRect.top + padT, height: Math.round(fontSize * 1.32) };
  }

  function syncSmoothCaret(isTypingEvent = false) {
    if (destroyed || cfg.smoothCaret === false || isComposing) {
      if (cfg.smoothCaret === false) teardownSmoothCarets();
      else {
        document.querySelectorAll('.t3-cs-smooth-caret').forEach((c) => c.removeAttribute('data-t3-cs-caret-visible'));
        document.querySelectorAll('[data-t3-cs-smooth-caret]').forEach((e) => e.removeAttribute('data-t3-cs-smooth-caret'));
      }
      return;
    }
    const editors = document.querySelectorAll('.composer-tiptap[contenteditable="true"], [data-testid="composer-editor"] [contenteditable="true"]');
    const activeEl = document.activeElement;
    for (const ed of editors) {
      const host = ed.parentElement;
      if (!host) continue;
      host.setAttribute('data-t3-cs-caret-host', '1');
      let caret = host.querySelector(':scope > .t3-cs-smooth-caret');
      if (!caret) {
        caret = document.createElement('div');
        caret.className = 't3-cs-smooth-caret';
        caret.setAttribute('aria-hidden', 'true');
        host.appendChild(caret);
      }
      const isFocused = activeEl === ed || (activeEl && ed.contains(activeEl));
      const measured = isFocused ? measureCaret(ed) : null;
      if (!isFocused || !measured) {
        caret.removeAttribute('data-t3-cs-caret-visible');
        ed.removeAttribute('data-t3-cs-smooth-caret');
        continue;
      }
      const hostRect = host.getBoundingClientRect();
      const x = Math.round(measured.left - hostRect.left + (host.scrollLeft || 0));
      const y = Math.round(measured.top - hostRect.top + (host.scrollTop || 0));
      const h = Math.max(15, Math.min(26, Math.round(measured.height || 18)));
      const wasVisible = caret.getAttribute('data-t3-cs-caret-visible') === '1';
      if (!wasVisible) {
        caret.style.transition = 'none';
        caret.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        caret.style.height = `${h}px`;
        void caret.offsetWidth;
        caret.style.transition = '';
      } else {
        caret.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        caret.style.height = `${h}px`;
      }
      caretPrevState.set(caret, { x, y, h });
      caret.setAttribute('data-t3-cs-caret-visible', '1');
      ed.setAttribute('data-t3-cs-smooth-caret', '1');
      if (isTypingEvent) {
        caret.setAttribute('data-t3-cs-caret-typing', '1');
        if (caretTypingTimer) clearTimeout(caretTypingTimer);
        caretTypingTimer = setTimeout(() => {
          caretTypingTimer = null;
          if (caret.isConnected) caret.removeAttribute('data-t3-cs-caret-typing');
        }, 420);
      }
    }
  }

  function queueSmoothCaret(isTyping = false) {
    if (destroyed || cfg.smoothCaret === false) return;
    if (isTyping) pendingCaretTyping = true;
    if (caretRaf) cancelAnimationFrame(caretRaf);
    caretRaf = requestAnimationFrame(() => {
      caretRaf = 0;
      const t = pendingCaretTyping;
      pendingCaretTyping = false;
      syncSmoothCaret(t);
    });
  }

  // ── 7. Settings → Appearance Live Control Section ──────────────────────
  const SETTINGS_SEC_ID = 't3-cs-settings-sec';

  function ensureSettingsSection() {
    const scrolls = Array.from(document.querySelectorAll('[data-settings-page-scroll]'));
    const scroll = scrolls.find((el) => {
      const txt = el.textContent || '';
      return /配色模式|Appearance|Color scheme|主题|Themes/i.test(txt);
    });
    const container = scroll?.firstElementChild;
    if (!container) return;

    const isEn = getLang() === 'en';
    const existing = document.getElementById(SETTINGS_SEC_ID);
    if (existing && container.contains(existing)) {
      existing.querySelectorAll('button[data-t3-cs-key]').forEach((btn) => {
        const k = btn.getAttribute('data-t3-cs-key');
        const v = btn.getAttribute('data-t3-cs-val');
        const on = JSON.stringify(cfg[k]) === v;
        btn.toggleAttribute('data-pressed', on);
        btn.setAttribute('aria-pressed', String(on));
      });
      return;
    }

    const sec = document.createElement('section');
    sec.id = SETTINGS_SEC_ID;

    const rows = [
      {
        key: 'palette',
        title: isEn ? 'Color Palette' : '视觉配色方案',
        desc: isEn
          ? 'Warm-linen Claude high-contrast (dark/light), Obsidian slate-blue, or follow T3 native.'
          : 'Claude 暖陶土高对比（深/浅双色）、Obsidian 深蓝，或跟随 T3 原生主题。',
        opts: [
          ['claude', 'Claude'],
          ['obsidian', 'Obsidian'],
          ['host', isEn ? 'Native' : '跟随 T3'],
        ],
      },
      {
        key: 'homeLayout',
        title: isEn ? 'Studio Usage Dashboard' : '新会话 Studio 仪表盘',
        desc: isEn
          ? 'Display live token rollup, 32×7 activity heatmap, and stacked model chart on new-chat home.'
          : '在新建会话页面展示实时 Token 用量概览、32×7 活跃热力图与模型堆叠柱状图。',
        opts: [
          ['studio', isEn ? 'On' : '开启'],
          ['off', isEn ? 'Off' : '关闭'],
        ],
      },
      {
        key: 'homeRipple',
        title: isEn ? 'ASCII Matrix Ripple' : '新会话 ASCII 水波纹动效',
        desc: isEn
          ? 'Interactive glyph matrix backdrop on new-chat home; click blank space to ripple.'
          : '新会话背景字符矩阵，点击空白区域触发平滑水波纹扩散。',
        opts: [
          [true, isEn ? 'On' : '开启'],
          [false, isEn ? 'Off' : '关闭'],
        ],
      },
      {
        key: 'effortSliderStyle',
        title: isEn ? 'Reasoning Effort Slider' : '模型思考深度滑块',
        desc: isEn
          ? 'Click the effort pill on the model selector to open one of 4 animated sliders or the native list.'
          : '点击模型右侧档位即可独立呼出，支持 4 套炫酷动效滑块或原生列表自由切换。',
        opts: [
          ['chatgpt', isEn ? 'Codex Starry' : 'Codex 星空'],
          ['galaxy', isEn ? 'Galaxy' : '银河星云'],
          ['comet', isEn ? 'Comet' : '彗尾光带'],
          ['claude', isEn ? 'Claude Matrix' : 'Claude 像素'],
          ['native', isEn ? 'Native' : '原生列表'],
        ],
      },
      {
        key: 'mascot',
        title: isEn ? 'Pixel Crab Mascot (Clawd)' : '像素小螃蟹桌宠 (Clawd)',
        desc: isEn
          ? '19-animation interactive pixel crab perched on the composer (poke, tickle, drag, live status).'
          : '输入框右上角 19 态交互小螃蟹（戳一戳、连点 4 下挠痒痒、拖拽摇晃、运行/打字联动）。',
        opts: [
          ['crab', isEn ? 'On' : '开启'],
          ['off', isEn ? 'Off' : '关闭'],
        ],
      },
      {
        key: 'smoothCaret',
        title: isEn ? 'Smooth Gliding Caret' : '丝滑滑动光标',
        desc: isEn
          ? 'Smooth interpolated typing caret in the composer (IME-safe).'
          : '输入框打字时启用缓动跟手光标动画（自动兼容中文输入法）。',
        opts: [
          [true, isEn ? 'On' : '开启'],
          [false, isEn ? 'Off' : '关闭'],
        ],
      },
      {
        key: 'sidebarRestyle',
        title: isEn ? 'Arc 3D Sidebar & Tree' : 'Arc 立体侧边栏与树线',
        desc: isEn
          ? 'Arc 3D gradient folders, curved elbow tree lines, liquid chat bubbles & glass footer dock.'
          : '启用 Arc 3D 立体彩绘文件夹、圆角 L 形树线、液态对话气泡与底栏玻璃图标。',
        opts: [
          [true, isEn ? 'On' : '开启'],
          [false, isEn ? 'Off' : '关闭'],
        ],
      },
    ];

    sec.innerHTML = `
      <div class="t3-cs-set-heading">
        <h2>${isEn ? 'T3 Claude Style Enhancements' : 'AGY Claude Style 视觉增强'}</h2>
        <span class="t3-cs-set-badge">${isEn ? 'Live Hot-Reload' : '实时热生效'}</span>
      </div>
      <div class="t3-cs-set-card"></div>
    `;
    const card = sec.querySelector('.t3-cs-set-card');
    for (const r of rows) {
      const rowEl = document.createElement('div');
      rowEl.className = 't3-cs-set-row';
      const info = document.createElement('div');
      info.className = 't3-cs-set-info';
      info.innerHTML = `<div class="t3-cs-set-title">${escapeHtml(r.title)}</div><div class="t3-cs-set-desc">${escapeHtml(r.desc)}</div>`;
      const grp = document.createElement('div');
      grp.className = 't3-cs-set-group';
      grp.setAttribute('role', 'group');
      for (const [val, label] of r.opts) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 't3-cs-set-btn';
        b.textContent = label;
        b.setAttribute('data-t3-cs-key', r.key);
        b.setAttribute('data-t3-cs-val', JSON.stringify(val));
        const active = cfg[r.key] === val;
        if (active) b.setAttribute('data-pressed', '');
        b.setAttribute('aria-pressed', String(active));
        b.addEventListener('click', () => {
          saveSetting(r.key, val);
          ensureSettingsSection();
        });
        grp.appendChild(b);
      }
      rowEl.appendChild(info);
      rowEl.appendChild(grp);
      card.appendChild(rowEl);
    }
    container.appendChild(sec);
  }

  // ── 7.5 Arc Tactile 3D Folders & Liquid Gradient Chat Bubbles (Sidebar) ─
  const ARC_FOLDER_PALETTES = [
    ['#38bdf8', '#2563eb', '#7dd3fc', '#3b82f6'], // Sky Blue (Arc Signature)
    ['#f59e6c', '#d96543', '#fdba8c', '#e0724f'], // Warm Terracotta
    ['#a78bfa', '#7c3aed', '#c4b5fd', '#8b5cf6'], // Soft Violet
    ['#fbbf24', '#d97706', '#fde68a', '#f59e0b'], // Amber Gold
    ['#34d399', '#059669', '#6ee7b7', '#10b981'], // Emerald Mint
  ];

  function hashString(str) {
    let h = 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  function makeArcFolderSvg(paletteIdx, expanded) {
    const [b1, b2, f1, f2] = ARC_FOLDER_PALETTES[paletteIdx % ARC_FOLDER_PALETTES.length];
    const idB = `t3cs-fb-${paletteIdx}-${expanded ? 'o' : 'c'}`;
    const idF = `t3cs-ff-${paletteIdx}-${expanded ? 'o' : 'c'}`;
    if (expanded) {
      return `<svg class="t3-cs-arc-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="${idB}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${b1}"/><stop offset="100%" stop-color="${b2}"/></linearGradient>
          <linearGradient id="${idF}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${f1}"/><stop offset="100%" stop-color="${f2}"/></linearGradient>
        </defs>
        <path d="M3 6.8A2.3 2.3 0 0 1 5.3 4.5h4l1.9 2.1h7.5A2.3 2.3 0 0 1 21 8.9V11H3V6.8Z" fill="url(#${idB})"/>
        <rect x="5.4" y="7.6" width="13.2" height="3" rx="1.1" fill="#ffffff" opacity="0.82"/>
        <path d="M2.4 10.4A1.7 1.7 0 0 1 4.1 8.9h15.8a1.7 1.7 0 0 1 1.7 1.9l-1.1 6.8a2.4 2.4 0 0 1-2.4 2H5.9a2.4 2.4 0 0 1-2.4-2l-1.1-7.2Z" fill="url(#${idF})"/>
        <path d="M5 10.2h14" stroke="#ffffff" stroke-opacity="0.58" stroke-width="1.2" stroke-linecap="round"/>
      </svg>`;
    }
    return `<svg class="t3-cs-arc-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="${idB}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${b1}"/><stop offset="100%" stop-color="${b2}"/></linearGradient>
        <linearGradient id="${idF}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${f1}"/><stop offset="100%" stop-color="${f2}"/></linearGradient>
      </defs>
      <path d="M3 7.2A2.4 2.4 0 0 1 5.4 4.8h3.9l1.9 2h7.4A2.4 2.4 0 0 1 21 9.2v1.8H3V7.2Z" fill="url(#${idB})"/>
      <rect x="3" y="8.8" width="18" height="10.8" rx="2.5" fill="url(#${idF})"/>
      <path d="M5.2 10.2h13.6" stroke="#ffffff" stroke-opacity="0.52" stroke-width="1.2" stroke-linecap="round"/>
    </svg>`;
  }

  function makeArcInboxSvg() {
    return `<svg class="t3-cs-arc-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="t3cs-arc-inbox" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#64748b"/></linearGradient>
      </defs>
      <rect x="2.5" y="4" width="19" height="16" rx="5" fill="url(#t3cs-arc-inbox)" opacity="0.22"/>
      <path d="M4 13h4.5l1.6 2.2h3.8L15.5 13H20v3.5A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5V13Z" fill="url(#t3cs-arc-inbox)" opacity="0.88"/>
    </svg>`;
  }

  function makeArcBubbleSvg(state) {
    if (state === 'running') {
      return `<svg class="t3-cs-arc-svg" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs><linearGradient id="t3cs-bub-run" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#60a5fa"/><stop offset="100%" stop-color="#6366f1"/></linearGradient></defs>
        <path d="M21 11.5a8.3 8.3 0 0 1-8.5 8.2H5l2.1-3.1A8.2 8.2 0 1 1 21 11.5Z" fill="url(#t3cs-bub-run)"/>
        <circle class="t3-cs-arc-dot" cx="9.2" cy="11.5" r="1.35" fill="#ffffff"/>
        <circle class="t3-cs-arc-dot" cx="12.7" cy="11.5" r="1.35" fill="#ffffff"/>
        <circle class="t3-cs-arc-dot" cx="16.2" cy="11.5" r="1.35" fill="#ffffff"/>
      </svg>`;
    }
    if (state === 'active') {
      return `<svg class="t3-cs-arc-svg" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs><linearGradient id="t3cs-bub-act" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#d96543"/></linearGradient></defs>
        <path d="M21 11.5a8.3 8.3 0 0 1-8.5 8.2H5l2.1-3.1A8.2 8.2 0 1 1 21 11.5Z" fill="url(#t3cs-bub-act)"/>
        <path d="M9.2 11.5h5.8" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
      </svg>`;
    }
    return `<svg class="t3-cs-arc-svg" width="13" height="13" viewBox="0 0 24 24" fill="rgba(140,132,122,0.16)" stroke="#9a9085" stroke-width="1.8" aria-hidden="true">
      <path d="M21 11.5a8.3 8.3 0 0 1-8.5 8.2H5l2.1-3.1A8.2 8.2 0 1 1 21 11.5Z"/>
    </svg>`;
  }

  function makeArcFolderPlusSvg() {
    return `<svg class="t3-cs-arc-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="t3cs-fp-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f59e6c"/><stop offset="100%" stop-color="#d96543"/></linearGradient>
        <linearGradient id="t3cs-fp-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fdba8c"/><stop offset="100%" stop-color="#e0724f"/></linearGradient>
      </defs>
      <path d="M3 7.2A2.4 2.4 0 0 1 5.4 4.8h3.9l1.9 2h7.4A2.4 2.4 0 0 1 21 9.2v1.8H3V7.2Z" fill="url(#t3cs-fp-b)"/>
      <rect x="3" y="8.8" width="18" height="10.8" rx="2.5" fill="url(#t3cs-fp-f)"/>
      <path d="M12 11.6v5.2M9.4 14.2h5.2" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round"/>
    </svg>`;
  }

  function makeArcAllProjectsSvg() {
    return `<svg class="t3-cs-arc-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="4" width="8" height="8" rx="2.5" fill="#f2a679"/>
      <rect x="13" y="4" width="8" height="8" rx="2.5" fill="#d97757" opacity="0.82"/>
      <rect x="3" y="14" width="8" height="8" rx="2.5" fill="#8b7e74" opacity="0.52"/>
      <rect x="13" y="14" width="8" height="8" rx="2.5" fill="#a78bfa" opacity="0.78"/>
    </svg>`;
  }

  function paletteForProjectTitle(title) {
    const t = String(title || '').trim().toLowerCase();
    if (t === 'workspace') return 0;
    return hashString(t) % ARC_FOLDER_PALETTES.length;
  }

  function mountArcIconOnNode(targetEl, sig, svgMarkup) {
    if (!targetEl) return;
    const tag = targetEl.tagName;
    if (tag === 'IMG' || tag === 'SVG') {
      targetEl.setAttribute('data-t3-cs-arc-hidden', '1');
      let sibling = targetEl.previousElementSibling;
      if (!sibling || !sibling.classList.contains('t3-cs-arc-inline-host')) {
        sibling = document.createElement('span');
        sibling.className = 't3-cs-arc-inline-host';
        sibling.setAttribute('aria-hidden', 'true');
        targetEl.parentElement?.insertBefore(sibling, targetEl);
      }
      if (sibling.getAttribute('data-t3-cs-arc-sig') !== sig) {
        sibling.setAttribute('data-t3-cs-arc-sig', sig);
        sibling.innerHTML = svgMarkup;
      }
      return;
    }
    if (targetEl.getAttribute('data-t3-cs-arc-host') !== '1') {
      targetEl.setAttribute('data-t3-cs-arc-host', '1');
    }
    if (targetEl.getAttribute('data-t3-cs-arc-sig') !== sig) {
      targetEl.setAttribute('data-t3-cs-arc-sig', sig);
      targetEl.querySelectorAll(':scope > .t3-cs-arc-svg').forEach((n) => n.remove());
      targetEl.insertAdjacentHTML('beforeend', svgMarkup);
    }
  }

  function makeArcFooterSvg(kind) {
    if (kind === 'settings') {
      return `<svg class="t3-cs-arc-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs><linearGradient id="t3cs-ft-set" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#475569"/></linearGradient></defs>
        <path d="M10.3 3.2a1.8 1.8 0 0 1 3.4 0l.4 1.3a1.5 1.5 0 0 0 2.1.8l1.2-.7a1.8 1.8 0 0 1 2.4 2.4l-.7 1.2a1.5 1.5 0 0 0 .8 2.1l1.3.4a1.8 1.8 0 0 1 0 3.4l-1.3.4a1.5 1.5 0 0 0-.8 2.1l.7 1.2a1.8 1.8 0 0 1-2.4 2.4l-1.2-.7a1.5 1.5 0 0 0-2.1.8l-.4 1.3a1.8 1.8 0 0 1-3.4 0l-.4-1.3a1.5 1.5 0 0 0-2.1-.8l-1.2.7a1.8 1.8 0 0 1-2.4-2.4l.7-1.2a1.5 1.5 0 0 0-.8-2.1l-1.3-.4a1.8 1.8 0 0 1 0-3.4l1.3-.4a1.5 1.5 0 0 0 .8-2.1l-.7-1.2a1.8 1.8 0 0 1 2.4-2.4l1.2.7a1.5 1.5 0 0 0 2.1-.8l.4-1.3Z" fill="url(#t3cs-ft-set)" opacity="0.22" stroke="url(#t3cs-ft-set)" stroke-width="1.65"/>
        <circle cx="12" cy="12" r="3.2" fill="#d97757"/>
      </svg>`;
    }
    if (kind === 'pr') {
      return `<svg class="t3-cs-arc-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs><linearGradient id="t3cs-ft-pr" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#a78bfa"/><stop offset="100%" stop-color="#6366f1"/></linearGradient></defs>
        <path d="M6 9v9" stroke="url(#t3cs-ft-pr)" stroke-width="2" stroke-linecap="round"/>
        <path d="M18 15v-4.5A3.5 3.5 0 0 0 14.5 7H12" stroke="url(#t3cs-ft-pr)" stroke-width="2" stroke-linecap="round"/>
        <path d="M14 4.8 11.6 7l2.4 2.2" stroke="url(#t3cs-ft-pr)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="6" cy="6.5" r="2.7" fill="url(#t3cs-ft-pr)"/>
        <circle cx="18" cy="17.5" r="2.7" fill="url(#t3cs-ft-pr)"/>
      </svg>`;
    }
    if (kind === 'issue') {
      return `<svg class="t3-cs-arc-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs><linearGradient id="t3cs-ft-iss" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#34d399"/><stop offset="100%" stop-color="#059669"/></linearGradient></defs>
        <circle cx="12" cy="12" r="8.8" fill="url(#t3cs-ft-iss)" opacity="0.18" stroke="url(#t3cs-ft-iss)" stroke-width="1.85"/>
        <circle cx="12" cy="12" r="3" fill="url(#t3cs-ft-iss)"/>
      </svg>`;
    }
    if (kind === 'usage') {
      return `<svg class="t3-cs-arc-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="12" width="4" height="8" rx="1.5" fill="#f59e0b"/>
        <rect x="10" y="5" width="4" height="15" rx="1.5" fill="#d96543"/>
        <rect x="16" y="9" width="4" height="11" rx="1.5" fill="#8b5cf6"/>
      </svg>`;
    }
    if (kind === 'update') {
      return `<svg class="t3-cs-arc-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs><linearGradient id="t3cs-ft-upd" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#2563eb"/></linearGradient></defs>
        <path d="M20 11a8 8 0 0 0-13.7-5.6L4 7.7M4 4v3.8h3.8" stroke="url(#t3cs-ft-upd)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M4 13a8 8 0 0 0 13.7 5.6L20 16.3M20 20v-3.8h-3.8" stroke="url(#t3cs-ft-upd)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
    }
    if (kind === 'archive') {
      return `<svg class="t3-cs-arc-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs><linearGradient id="t3cs-ft-arc" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f59e6c"/><stop offset="100%" stop-color="#c9603b"/></linearGradient></defs>
        <rect x="3" y="4" width="18" height="4.5" rx="1.6" fill="url(#t3cs-ft-arc)"/>
        <path d="M4.5 9.5h15v8.2A2.3 2.3 0 0 1 17.2 20H6.8a2.3 2.3 0 0 1-2.3-2.3V9.5Z" fill="url(#t3cs-ft-arc)" opacity="0.24" stroke="url(#t3cs-ft-arc)" stroke-width="1.5"/>
        <path d="M9.5 13.5h5" stroke="url(#t3cs-ft-arc)" stroke-width="1.8" stroke-linecap="round"/>
      </svg>`;
    }
    return '';
  }

  function makeArcNewThreadSvg() {
    return `<svg class="t3-cs-arc-svg" data-t3-cs-arc-kind="new" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;
  }

  function mountArcButtonSvg(btn, attrName, kind, svgMarkup, position = 'beforeend') {
    if (!btn) return;
    if (btn.getAttribute(attrName) !== kind) {
      btn.setAttribute(attrName, kind);
    }
    const existing = btn.querySelector(':scope > .t3-cs-arc-svg');
    if (existing && existing.getAttribute('data-t3-cs-arc-kind') === kind) return;
    btn.querySelectorAll(':scope > .t3-cs-arc-svg').forEach((n) => n.remove());
    btn.insertAdjacentHTML(position, svgMarkup);
    const inserted =
      position === 'afterbegin'
        ? btn.querySelector(':scope > .t3-cs-arc-svg:first-of-type')
        : btn.querySelector(':scope > .t3-cs-arc-svg:last-of-type');
    if (inserted) inserted.setAttribute('data-t3-cs-arc-kind', kind);
  }

  function clearArcButton(btn) {
    if (!btn) return;
    btn.removeAttribute('data-t3-cs-arc-btn');
    btn.querySelectorAll(':scope > .t3-cs-arc-svg').forEach((n) => n.remove());
  }

  function syncSidebarArcIcons() {
    if (destroyed || cfg.sidebarRestyle === false) {
      document.querySelectorAll('.t3-cs-arc-svg, .t3-cs-arc-bubble, .t3-cs-arc-inline-host').forEach((n) => n.remove());
      document.querySelectorAll('[data-t3-cs-arc-host]').forEach((n) => {
        n.removeAttribute('data-t3-cs-arc-host');
        n.removeAttribute('data-t3-cs-arc-sig');
      });
      document.querySelectorAll('[data-t3-cs-arc-hidden]').forEach((n) => n.removeAttribute('data-t3-cs-arc-hidden'));
      document.querySelectorAll('[data-t3-cs-arc-btn]').forEach((n) => n.removeAttribute('data-t3-cs-arc-btn'));
      document.querySelectorAll('[data-t3-cs-arc-foot-btn]').forEach((n) => n.removeAttribute('data-t3-cs-arc-foot-btn'));
      return;
    }
    const sb = document.querySelector('[data-slot="sidebar-inner"]');
    if (sb) {
      // 1. Top toolbar buttons right next to search box — identify strictly by semantic icon/aria-label
      //    (NEVER by array index, which breaks when search clear button appears or during initial hydration!)
      const searchBox = sb.querySelector('div:has(> svg.lucide-search):has(> [data-slot="input-control"])');
      const topBar = searchBox?.parentElement;
      const candidateBtns = topBar
        ? Array.from(topBar.querySelectorAll('button')).filter((b) => !searchBox || !searchBox.contains(b))
        : [];
      let projBtn = null;
      let newBtn = null;
      for (const b of candidateBtns) {
        const aria = (b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
        const nativeSvgCls = b.querySelector('svg:not(.t3-cs-arc-svg)')?.getAttribute('class') || '';
        const isNew =
          /lucide-square-pen|lucide-pen-square|lucide-plus/i.test(nativeSvgCls) ||
          /^(新建|New\s*(thread|chat|session))/i.test(aria);
        const isProj =
          /lucide-folder|lucide-layout-grid/i.test(nativeSvgCls) ||
          /^(项目|Projects?\b)/i.test(aria);
        if (isNew && !newBtn) {
          newBtn = b;
        } else if (isProj && !projBtn) {
          projBtn = b;
        } else if (b.hasAttribute('data-t3-cs-arc-btn')) {
          clearArcButton(b);
        }
      }
      if (!projBtn) {
        projBtn = sb.querySelector('button[aria-label^="项目"], button[aria-label^="Project"]');
      }
      if (!newBtn) {
        newBtn = sb.querySelector('button[aria-label="新建会话"], button[aria-label="New thread"], button[aria-label="New chat"]');
      }
      // Also strip any mistakenly tagged button inside searchBox (e.g., search clear X button)
      if (searchBox) {
        searchBox.querySelectorAll('[data-t3-cs-arc-btn]').forEach((b) => clearArcButton(b));
      }
      if (projBtn && projBtn !== newBtn) {
        mountArcButtonSvg(projBtn, 'data-t3-cs-arc-btn', 'projects', makeArcAllProjectsSvg(), 'beforeend');
      }
      if (newBtn) {
        mountArcButtonSvg(newBtn, 'data-t3-cs-arc-btn', 'new', makeArcNewThreadSvg(), 'beforeend');
      }

      // 2. Project Folders & Draft Project Badge (including newly created projects with <img> favicons AND 无项目)
      const draftRow = sb.querySelector('[data-testid="sidebar-draft-row"]');
      if (draftRow) {
        const draftIcon =
          draftRow.querySelector('[data-slot="project-monogram"]') ||
          draftRow.querySelector('img:not(.t3-cs-arc-svg)');
        if (draftIcon) {
          const titleSpan = Array.from(draftIcon.parentElement?.children || []).find(
            (ch) =>
              ch !== draftIcon &&
              !ch.classList.contains('t3-cs-arc-inline-host') &&
              ch.tagName === 'SPAN' &&
              !ch.hasAttribute('aria-hidden') &&
              (ch.textContent || '').trim()
          );
          const draftTitle = (titleSpan?.textContent || 'workspace').trim();
          const palIdx = paletteForProjectTitle(draftTitle);
          mountArcIconOnNode(draftIcon, `draft-folder-${palIdx}`, makeArcFolderSvg(palIdx, false));
        }
      }
      const folders = sb.querySelectorAll('[data-testid="sidebar-project-folder"] > button[data-sidebar-row]');
      for (const btn of folders) {
        const iconHost =
          btn.querySelector(':scope > [data-slot="project-monogram"]') ||
          btn.querySelector(':scope > span[aria-hidden="true"]') ||
          btn.querySelector(':scope > span:has(img, svg)') ||
          btn.querySelector(':scope > img, :scope > svg:not(.t3-cs-arc-svg)');
        if (!iconHost) continue;
        const rowKey = btn.getAttribute('data-sidebar-row') || '';
        const isNoProj = rowKey.includes('no-project');
        const expanded = btn.getAttribute('aria-expanded') !== 'false';
        const titleEl = Array.from(btn.children).find(
          (ch) => ch !== iconHost && !ch.classList.contains('t3-cs-arc-inline-host') && ch.tagName === 'SPAN' && !ch.hasAttribute('aria-hidden') && (ch.textContent || '').trim()
        );
        const title = (titleEl?.textContent || rowKey).trim();
        const palIdx = paletteForProjectTitle(title);
        const sig = isNoProj ? 'inbox' : `folder-${palIdx}-${expanded ? '1' : '0'}`;
        mountArcIconOnNode(iconHost, sig, isNoProj ? makeArcInboxSvg() : makeArcFolderSvg(palIdx, expanded));
      }

      // 3. Thread Rows -> Liquid Gradient Chat Bubbles
      const rows = sb.querySelectorAll('[data-thread-item] > [data-sidebar-row]');
      for (const row of rows) {
        const isActive = row.getAttribute('aria-current') === 'page';
        const aria = row.getAttribute('aria-label') || '';
        const txt = row.textContent || '';
        const isRunning = /运行中|Running|Working/i.test(aria) || /运行中/.test(txt);
        const state = isRunning ? 'running' : isActive ? 'active' : 'idle';
        let bub = row.querySelector(':scope > .t3-cs-arc-bubble');
        if (!bub) {
          bub = document.createElement('span');
          bub.className = 't3-cs-arc-bubble';
          bub.setAttribute('aria-hidden', 'true');
          row.appendChild(bub);
        }
        if (bub.getAttribute('data-state') !== state) {
          bub.setAttribute('data-state', state);
          bub.innerHTML = makeArcBubbleSvg(state);
        }
      }

      // 3.5 Settled Shelf ("已收尾") Archive Box Icon
      const settledBtn = sb.querySelector('[data-testid="sidebar-settled-shelf-toggle"]');
      if (settledBtn) {
        const existingArc = settledBtn.querySelector(':scope > .t3-cs-arc-svg');
        if (!existingArc || existingArc.getAttribute('data-t3-cs-arc-kind') !== 'archive') {
          settledBtn.querySelectorAll(':scope > .t3-cs-arc-svg').forEach((n) => n.remove());
          settledBtn.insertAdjacentHTML('afterbegin', makeArcFooterSvg('archive'));
          const ins = settledBtn.querySelector(':scope > .t3-cs-arc-svg:first-of-type');
          if (ins) ins.setAttribute('data-t3-cs-arc-kind', 'archive');
        }
      }

      // 3.6 Bottom Sidebar Footer Dock (Settings / PR / Issues / Usage / Check Updates)
      const footer = sb.querySelector('[data-slot="sidebar-footer"]');
      if (footer) {
        const footBtns = footer.querySelectorAll('button');
        for (const fb of footBtns) {
          const aria = (fb.getAttribute('aria-label') || fb.getAttribute('title') || '').trim();
          const svgCls = fb.querySelector('svg:not(.t3-cs-arc-svg)')?.getAttribute('class') || '';
          let kind = '';
          if (/设置|Settings/i.test(aria) || /lucide-settings/.test(svgCls)) kind = 'settings';
          else if (/^PR$|Pull/i.test(aria) || /lucide-git-pull-request/.test(svgCls)) kind = 'pr';
          else if (/issue/i.test(aria) || /lucide-circle-dot/.test(svgCls)) kind = 'issue';
          else if (/用量|Usage/i.test(aria) || /lucide-chart-no-axes-column/.test(svgCls)) kind = 'usage';
          else if (/更新|Update|Refresh/i.test(aria) || /lucide-refresh-cw/.test(svgCls)) kind = 'update';
          if (!kind) continue;
          mountArcButtonSvg(fb, 'data-t3-cs-arc-foot-btn', kind, makeArcFooterSvg(kind), 'beforeend');
        }
      }
    }

    // 4. Projects Combobox / Dropdown Menu Icons (consistent Arc 3D folders for ALL projects incl. newly created favicons!)
    const menus = document.querySelectorAll('[data-slot="combobox-popup"], [data-slot="menu-popup"], [data-slot="popover-popup"], [role="menu"]');
    for (const menu of menus) {
      if (menu.hasAttribute('data-closed')) continue;
      if (menu.querySelector('[data-model-picker-effort="true"]')) continue; // Never touch Model Picker!
      const txtAll = menu.textContent || '';
      const isProjectMenu =
        /添加项目|所有项目|Add project|All projects/i.test(txtAll) ||
        Boolean(menu.querySelector('[data-slot="project-monogram"]'));
      if (!isProjectMenu) continue;

      const items = menu.querySelectorAll('[data-slot="combobox-item-content"], [role^="menuitem"], [data-slot="menu-item"]');
      for (const item of items) {
        // Extract clean visible label excluding SVG monogram text (e.g. "workspace" instead of "WEworkspace")
        const labelSpan = Array.from(item.children).find(
          (ch) =>
            (ch.tagName === 'SPAN' || ch.tagName === 'DIV') &&
            !ch.querySelector('[data-slot="project-monogram"], img, svg') &&
            (ch.textContent || '').trim()
        );
        const itemText = (labelSpan?.textContent || item.textContent || '').replace(/\s+/g, ' ').trim();
        if (!itemText) continue;

        if (/^(添加项目|Add project)$/i.test(itemText)) {
          const ico = item.querySelector('svg.lucide-folder-plus, svg:not(.t3-cs-arc-svg)');
          if (ico) mountArcIconOnNode(ico, 'menu-add-proj', makeArcFolderPlusSvg());
          continue;
        }
        if (/^(所有项目|All projects)$/i.test(itemText)) {
          const ico = item.querySelector('svg.lucide-folder, svg:not(.t3-cs-arc-svg)');
          if (ico) mountArcIconOnNode(ico, 'menu-all-proj', makeArcAllProjectsSvg());
          continue;
        }
        if (/^(无项目|No project)$/i.test(itemText)) {
          const ico = item.querySelector('svg.lucide-message-square-dashed');
          if (ico) mountArcIconOnNode(ico, 'menu-no-proj', makeArcInboxSvg());
          continue;
        }
        const mono = item.querySelector('[data-slot="project-monogram"]');
        if (mono) {
          const palIdx = paletteForProjectTitle(itemText);
          mountArcIconOnNode(mono, `menu-folder-${palIdx}`, makeArcFolderSvg(palIdx, false));
          continue;
        }
        const favImg = item.querySelector('img');
        if (favImg) {
          const palIdx = paletteForProjectTitle(itemText);
          mountArcIconOnNode(favImg, `menu-folder-img-${palIdx}`, makeArcFolderSvg(palIdx, false));
        }
      }
    }
  }

  // ── 8. Sync Scheduler & Observers ──────────────────────────────────────
  let syncTimer = null;
  let pollTimer = null;
  let canvasRo = null;
  let observedCanvasEl = null;
  let draftDetailsPanel = null;

  function syncDraftDetailsBranch() {
    const stage = document.querySelector('[data-chat-canvas="true"] > [data-workspace-area="composer"] [data-t3-cs-home-stage="1"]');
    const composer = stage?.closest('[data-workspace-area="composer"]');
    const panel = composer?.parentElement.querySelector(':scope > [data-thread-details-panel="inline"]');
    const attr = 'data-t3-cs-draft-branch-in-composer';
    if (draftDetailsPanel && draftDetailsPanel !== panel) draftDetailsPanel.removeAttribute(attr);
    draftDetailsPanel = panel;
    if (!panel) return;

    // Keep the fallback branch picker when the composer control is hidden or disabled.
    const controls = composer.querySelectorAll('[data-slot="composer-context-strip"] button[role="combobox"]:enabled:has(.lucide-git-branch)');
    const hasVisiblePicker = Array.from(controls).some((button) => {
      const bounds = button.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0 &&
        !button.closest('[inert]') && getComputedStyle(button).visibility === 'visible';
    });
    panel.toggleAttribute(attr, hasVisiblePicker);
  }

  function syncCanvasViewportFit() {
    const html = document.documentElement;
    if (!html) return;
    const canvas = document.querySelector('[data-chat-canvas="true"]') || document.querySelector('[data-workspace-area="conversation"]');
    if (canvas && canvas !== observedCanvasEl && typeof ResizeObserver === 'function') {
      if (canvasRo) canvasRo.disconnect();
      observedCanvasEl = canvas;
      canvasRo = new ResizeObserver(() => scheduleSync());
      canvasRo.observe(canvas);
    }
    const h = canvas ? canvas.clientHeight : window.innerHeight;
    const w = canvas ? canvas.clientWidth : window.innerWidth;
    const stageEl = document.querySelector('[data-t3-cs-home-stage="1"]') || document.querySelector('[data-slot="composer-host"]');
    const stageW = stageEl && stageEl.clientWidth > 0 ? stageEl.clientWidth : w;

    const cramped = Boolean(canvas && (h < 360 || w < 360));
    const slim = Boolean(canvas && !cramped && (h < 515 || stageW < 450));
    const compact = Boolean(canvas && !cramped && !slim && (h < 690 || stageW < 640));

    if (cramped) html.setAttribute('data-t3-cs-canvas-cramped', '1');
    else html.removeAttribute('data-t3-cs-canvas-cramped');
    if (slim) html.setAttribute('data-t3-cs-home-density', 'slim');
    else if (compact) html.setAttribute('data-t3-cs-home-density', 'compact');
    else html.removeAttribute('data-t3-cs-home-density');
  }

  function runSync() {
    if (destroyed) return;
    applyRootAttrs();
    syncCanvasViewportFit();
    syncRipple();
    if (rippleMount && typeof rippleMount.relayout === 'function') rippleMount.relayout();
    renderHomePanel(false);
    syncDraftDetailsBranch();
    syncCrab();
    syncModelPickerEffort();
    syncComposerBadges();
    syncSidebarArcIcons();
    ensureSettingsSection();
    const floatingEl = document.querySelector('.t3-cs-effort-floating');
    if (floatingEl) {
      const popupEl = floatingEl.closest('[data-slot="popover-popup"]');
      if (popupEl) positionFloatingEffort(floatingEl, popupEl, effortStealthAnchor);
    }
  }

  function scheduleSync() {
    if (destroyed || syncTimer) return;
    syncTimer = setTimeout(() => {
      syncTimer = null;
      runSync();
    }, 60);
  }

  const mo = new MutationObserver(() => {
    // Immediately upgrade newly opened Model Picker effort pane or clear stealth on close with zero flash
    if (!destroyed) {
      const hasUnwrapped = Boolean(document.querySelector('[data-model-picker-effort="true"] [role="radiogroup"]:not([data-t3-cs-effort-wrapped="1"])'));
      const isStealth = document.documentElement?.getAttribute('data-t3-cs-effort-stealth') === '1';
      if (hasUnwrapped || isStealth) {
        syncModelPickerEffort();
      }
      if (document.querySelector('[data-slot="combobox-popup"]:not([data-closed]), [data-slot="menu-popup"]:not([data-closed]), [role="menu"]')) {
        syncSidebarArcIcons();
      }
    }
    scheduleSync();
  });
  mo.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      'class', 'aria-checked', 'aria-expanded', 'aria-current', 'data-theme-id', 'data-popup-open', 'data-open', 'data-closed',
      'data-thread-details-panel', 'disabled', 'hidden', 'inert',
    ],
  });

  const onHashChange = () => scheduleSync();
  const onInput = (ev) => {
    if (ev.target && ev.target.closest && ev.target.closest('[contenteditable="true"]')) {
      lastTypingAt = Date.now();
      if (crabState.stage) crabState.stage.quietSince = lastTypingAt;
      syncCrab();
      queueSmoothCaret(true);
    }
  };
  const onSelChange = () => queueSmoothCaret(false);
  const onKeyUp = () => queueSmoothCaret(false);
  const onFocusIn = () => queueSmoothCaret(false);
  const onFocusOut = () => queueSmoothCaret(false);
  const onCompStart = () => {
    isComposing = true;
    syncSmoothCaret(false);
  };
  const onCompEnd = () => {
    isComposing = false;
    queueSmoothCaret(true);
  };
  const onGlobalKeyDown = (ev) => {
    if (ev.key === 'Escape' && document.documentElement?.getAttribute('data-t3-cs-effort-stealth') === '1') {
      // Let Base-UI receive Escape natively so React state closes cleanly; fallback clears if still open
      setTimeout(() => {
        if (!destroyed && document.documentElement?.getAttribute('data-t3-cs-effort-stealth') === '1') {
          dismissStealthEffortPopover();
        }
      }, 45);
    }
  };
  const onGlobalPointerDown = (ev) => {
    if (document.documentElement?.getAttribute('data-t3-cs-effort-stealth') !== '1') return;
    const t = ev.target;
    if (t && t.closest && (t.closest('.t3-cs-effort-floating') || t.closest('[data-chat-provider-model-picker="true"]'))) {
      return;
    }
    // Let Base-UI handle outside click natively; fallback clears stealth if popup closed
    setTimeout(() => {
      if (!destroyed && document.documentElement?.getAttribute('data-t3-cs-effort-stealth') === '1') {
        if (!document.querySelector('[data-slot="popover-popup"][data-open]')) {
          clearEffortStealth();
        }
      }
    }, 60);
  };

  let dprMedia = null;
  const watchDpr = () => {
    if (destroyed || typeof matchMedia !== 'function') return;
    if (dprMedia) {
      try {
        dprMedia.removeEventListener('change', onDprChange);
      } catch {}
    }
    dprMedia = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    try {
      dprMedia.addEventListener('change', onDprChange, { once: true });
    } catch {}
  };
  const onDprChange = () => {
    if (destroyed) return;
    watchDpr();
    if (rippleMount && typeof rippleMount.relayout === 'function') rippleMount.relayout();
    queueSmoothCaret(false);
    scheduleSync();
  };
  watchDpr();

  const onWindowResize = () => {
    scheduleSync();
    queueSmoothCaret(false);
  };

  window.addEventListener('hashchange', onHashChange);
  window.addEventListener('resize', onWindowResize);
  document.addEventListener('input', onInput, true);
  document.addEventListener('selectionchange', onSelChange);
  document.addEventListener('keyup', onKeyUp, true);
  document.addEventListener('keydown', onGlobalKeyDown, true);
  document.addEventListener('pointerdown', onGlobalPointerDown, true);
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);
  document.addEventListener('compositionstart', onCompStart, true);
  document.addEventListener('compositionend', onCompEnd, true);

  pollTimer = setInterval(() => {
    if (!destroyed) syncCrab();
  }, 1500);

  runSync();

  window.__t3ClaudeStyle = {
    version: VERSION,
    codeHash: CODE_HASH,
    refreshConfig(next) {
      if (Array.isArray(next?.usageRecords)) {
        usageRecords = next.usageRecords;
        lastPanelRenderKey = '';
      }
      if (next && typeof next === 'object' && !next.language && !next.palette) {
        cfg = { ...cfg, ...next };
      } else {
        cfg = loadSettings(next || cfg);
      }
      applyRootAttrs();
      runSync();
    },
    setSetting(key, value) {
      saveSetting(key, value);
    },
    getState() {
      return {
        palette: cfg.palette,
        homeLayout: cfg.homeLayout,
        mascot: cfg.mascot,
        effortSliderStyle: cfg.effortSliderStyle,
        usageSessions: usageRecords.length,
        inDraftHome: isDraftHomeView(),
        hasRipple: Boolean(rippleMount),
        hasHomePanel: Boolean(panelSeat && panelSeat.isConnected),
        hasCrab: Boolean(crabState.root && crabState.root.isConnected),
      };
    },
    destroy() {
      destroyed = true;
      if (syncTimer) clearTimeout(syncTimer);
      if (pollTimer) clearInterval(pollTimer);
      if (canvasRo) {
        canvasRo.disconnect();
        canvasRo = null;
        observedCanvasEl = null;
      }
      mo.disconnect();
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('resize', onWindowResize);
      if (dprMedia) {
        try {
          dprMedia.removeEventListener('change', onDprChange);
        } catch {}
      }
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('selectionchange', onSelChange);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('keydown', onGlobalKeyDown, true);
      document.removeEventListener('pointerdown', onGlobalPointerDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('compositionstart', onCompStart, true);
      document.removeEventListener('compositionend', onCompEnd, true);
      unmountRipple();
      unmountHomePanel();
      unmountCrab();
      for (const [el, h] of boundSplitListeners.entries()) {
        el.removeEventListener('click', h.onClick, true);
        el.removeEventListener('pointerdown', h.onPointerDown, true);
      }
      boundSplitListeners.clear();
      resetInlineEffortSliders();
      teardownSmoothCarets();
      document.querySelectorAll('.t3-cs-arc-svg, .t3-cs-arc-bubble, .t3-cs-arc-inline-host').forEach((n) => n.remove());
      document.querySelectorAll('[data-t3-cs-arc-host]').forEach((n) => {
        n.removeAttribute('data-t3-cs-arc-host');
        n.removeAttribute('data-t3-cs-arc-sig');
      });
      document.querySelectorAll('[data-t3-cs-arc-hidden]').forEach((n) => n.removeAttribute('data-t3-cs-arc-hidden'));
      document.querySelectorAll('[data-t3-cs-arc-btn]').forEach((n) => n.removeAttribute('data-t3-cs-arc-btn'));
      document.querySelectorAll('[data-t3-cs-arc-foot-btn]').forEach((n) => n.removeAttribute('data-t3-cs-arc-foot-btn'));
      document.querySelectorAll('[data-t3-cs-split]').forEach((n) => n.removeAttribute('data-t3-cs-split'));
      document.querySelectorAll('[data-t3-cs-effort-zone]').forEach((n) => n.removeAttribute('data-t3-cs-effort-zone'));
      document.querySelectorAll('[data-t3-cs-model-zone]').forEach((n) => n.removeAttribute('data-t3-cs-model-zone'));
      document.querySelectorAll('[data-t3-cs-effort]').forEach((n) => n.removeAttribute('data-t3-cs-effort'));
      document.documentElement?.removeAttribute('data-t3-cs-canvas-cramped');
      document.documentElement?.removeAttribute('data-t3-cs-home-density');
      draftDetailsPanel?.removeAttribute('data-t3-cs-draft-branch-in-composer');
      document.getElementById(SETTINGS_SEC_ID)?.remove();
    },
  };
});

(function () {
  'use strict';
  const Companion = window.Companion;
  const THEMES = (window.App && window.App.themeData && window.App.themeData.themes) || [];
  const MODES = ['light', 'dark', 'system'];
  const LABELS = { light: '浅色', dark: '深色', system: '跟随系统' };
  const state = { mode: 'light', themeId: 'coconut' };
  let mediaQuery = null;
  let els = {};

  function rgb(value) {
    const raw = String(value || '').replace('#', '');
    const hex = raw.length === 3 ? raw.split('').map(function (c) { return c + c; }).join('') : raw.padEnd(6, '0').slice(0, 6);
    const n = parseInt(hex, 16);
    if (!Number.isFinite(n)) return [0, 0, 0];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function toHex(channels) {
    return '#' + channels.map(function (v) {
      return Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0');
    }).join('');
  }

  function mix(a, b, w) {
    const A = rgb(a);
    const B = rgb(b);
    return toHex(A.map(function (v, i) { return v * (1 - w) + B[i] * w; }));
  }

  function rgba(color, alpha) {
    const c = rgb(color);
    return 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + alpha + ')';
  }

  function relLum(color) {
    const c = rgb(color).map(function (v) {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function contrastText(color) {
    const L = relLum(color);
    return 1.05 / (L + 0.05) >= (L + 0.05) / 0.056 ? '#ffffff' : '#14141a';
  }

  function currentTheme() {
    return THEMES.find(function (t) { return t.id === state.themeId; }) || THEMES[0];
  }

  function resolvedDark() {
    if (state.mode === 'dark') return true;
    if (state.mode === 'light') return false;
    return mediaQuery ? mediaQuery.matches : false;
  }

  function apply() {
    if (!THEMES.length) return;
    const dark = resolvedDark();
    const theme = currentTheme();
    const p = theme[dark ? 'dark' : 'light'];
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    root.dataset.themePref = state.mode;
    root.dataset.themeId = theme.id;

    const fg = p.foreground;
    const bg = p.background;
    const panel = p.panel;
    const border = p.border;
    const primary = p.primary;
    const status = dark
      ? { danger: '#ff8f7d', success: '#55d693', warn: '#ffc966' }
      : { danger: '#c0341f', success: '#0b7a4b', warn: '#94570a' };

    const vars = {
      '--bg': bg,
      '--bg-glow': 'radial-gradient(900px 420px at 88% -12%, ' + rgba(primary, dark ? 0.12 : 0.07) + ', transparent 65%)',
      '--panel': panel,
      '--control-active-bg': dark ? mix(panel, fg, 0.12) : bg,
      '--surface-2': mix(panel, fg, dark ? 0.07 : 0.05),
      '--surface-3': mix(panel, fg, dark ? 0.12 : 0.09),
      '--border': border,
      '--border-strong': mix(border, fg, dark ? 0.3 : 0.26),
      '--text': fg,
      '--text-2': mix(fg, bg, 0.22),
      '--muted': p.muted,
      '--accent': primary,
      '--accent-hover': mix(primary, fg, 0.18),
      '--accent-light': mix(primary, '#ffffff', 0.22),
      '--accent-soft': rgba(primary, dark ? 0.18 : 0.11),
      '--accent-text': contrastText(primary),
      '--accent-rgb': rgb(primary).join(', '),
      '--fg-rgb': rgb(fg).join(', '),
      '--code-bg': mix(panel, fg, dark ? 0.06 : 0.04),
      '--overlay': dark ? 'rgba(0, 0, 0, 0.64)' : 'rgba(18, 14, 12, 0.42)',
      '--scroll-thumb': rgba(fg, dark ? 0.22 : 0.2),
      '--shadow-panel': dark ? '0 1px 2px rgba(0, 0, 0, 0.18), 0 16px 36px -24px rgba(0, 0, 0, 0.65)' : '0 1px 2px rgba(30, 25, 25, 0.03), 0 12px 32px -22px rgba(30, 25, 25, 0.28)',
      '--shadow-pop': dark ? '0 2px 8px rgba(0, 0, 0, 0.35)' : '0 2px 6px rgba(30, 25, 25, 0.1)',
      '--danger': status.danger,
      '--danger-bg': rgba(status.danger, dark ? 0.14 : 0.1),
      '--danger-border': rgba(status.danger, dark ? 0.36 : 0.28),
      '--success': status.success,
      '--success-bg': rgba(status.success, dark ? 0.14 : 0.1),
      '--warn': status.warn,
      '--warn-bg': rgba(status.warn, dark ? 0.12 : 0.1),
      '--warn-border': rgba(status.warn, dark ? 0.34 : 0.3),
    };
    Object.keys(vars).forEach(function (key) {
      root.style.setProperty(key, vars[key]);
    });

    document.querySelectorAll('[data-theme-choice]').forEach(function (btn) {
      const active = btn.dataset.themeChoice === state.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    renderGrid();
  }

  function setMode(mode) {
    if (!MODES.includes(mode)) return;
    state.mode = mode;
    Companion.store.set('theme', mode);
    apply();
    Companion.toast('外观模式：' + LABELS[mode]);
  }

  function setThemeId(id) {
    const theme = THEMES.find(function (t) { return t.id === id; });
    if (!theme) return;
    state.themeId = id;
    Companion.store.set('themeId', id);
    apply();
    Companion.toast('主题已切换为「' + theme.name + '」', 'ok');
  }

  function buildCard(theme, dark) {
    const p = theme[dark ? 'dark' : 'light'];
    const active = theme.id === state.themeId;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tcard' + (active ? ' active' : '');
    btn.dataset.themeId = theme.id;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');

    const preview = document.createElement('span');
    preview.className = 'tcard-preview';
    preview.style.background = p.background;
    preview.style.borderColor = p.border;

    const side = document.createElement('span');
    side.className = 'tcard-side';
    side.style.background = p.panel;
    const s1 = document.createElement('i');
    s1.style.background = p.primary;
    s1.style.opacity = '0.85';
    const s2 = document.createElement('i');
    s2.style.background = p.muted;
    s2.style.opacity = '0.45';
    side.append(s1, s2);

    const main = document.createElement('span');
    main.className = 'tcard-main';
    const l1 = document.createElement('i');
    l1.className = 'bar-lg';
    l1.style.background = p.primary;
    const l2 = document.createElement('i');
    l2.className = 'bar-md';
    l2.style.background = p.foreground;
    l2.style.opacity = '0.82';
    const l3 = document.createElement('i');
    l3.className = 'bar-sm';
    l3.style.background = p.muted;
    l3.style.opacity = '0.55';
    main.append(l1, l2, l3);
    preview.append(side, main);

    if (active) {
      const check = document.createElement('span');
      check.className = 'tcard-check';
      check.textContent = '✓';
      preview.appendChild(check);
    }

    const meta = document.createElement('span');
    meta.className = 'tcard-meta';
    const name = document.createElement('strong');
    name.className = 'tcard-name';
    name.textContent = theme.name;
    if (active) {
      const tag = document.createElement('em');
      tag.className = 'tcard-active-tag';
      tag.textContent = '使用中';
      name.appendChild(tag);
    }
    const desc = document.createElement('span');
    desc.className = 'tcard-desc';
    desc.textContent = theme.description;
    meta.append(name, desc);

    btn.append(preview, meta);
    btn.addEventListener('click', function () {
      setThemeId(theme.id);
    });
    return btn;
  }

  function renderGrid() {
    if (!els.grid) return;
    const dark = resolvedDark();
    const query = (els.search.value || '').trim().toLowerCase();
    const tokens = query.split(/\s+/).filter(Boolean);
    const filtered = THEMES.filter(function (theme) {
      if (!tokens.length) return true;
      const hay = (theme.name + ' ' + theme.description + ' ' + theme.id).toLowerCase();
      return tokens.every(function (token) { return hay.includes(token); });
    });

    els.grid.textContent = '';
    if (els.badge) els.badge.textContent = String(THEMES.length);
    if (els.count) els.count.textContent = String(THEMES.length);
    if (els.foot) {
      const active = currentTheme();
      els.foot.textContent = '共 ' + THEMES.length + ' 套主题 · 每套含浅色与深色版本 · 当前：' + active.name + '（' + LABELS[state.mode] + '）';
    }
    if (!filtered.length) {
      const empty = Companion.node('div', 'empty-box');
      empty.appendChild(Companion.node('strong', null, '没有匹配的主题'));
      empty.appendChild(Companion.node('span', null, '试试搜索「Nord」「深色」或「paper」。'));
      els.grid.appendChild(empty);
      return;
    }
    filtered.forEach(function (theme) {
      els.grid.appendChild(buildCard(theme, dark));
    });
  }

  function init() {
    const savedMode = Companion.store.get('theme', 'light');
    state.mode = MODES.includes(savedMode) ? savedMode : 'light';
    const savedTheme = Companion.store.get('themeId', 'coconut');
    state.themeId = THEMES.some(function (t) { return t.id === savedTheme; }) ? savedTheme : 'coconut';

    els = {
      grid: Companion.el('themeGrid'),
      search: Companion.el('themeSearch'),
      clear: Companion.el('themeSearchClear'),
      badge: Companion.el('themeBadge'),
      count: Companion.el('themeCountBadge'),
      foot: Companion.el('themeFootNote'),
    };

    mediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    if (mediaQuery) {
      const onChange = function () {
        if (state.mode === 'system') apply();
      };
      if (mediaQuery.addEventListener) mediaQuery.addEventListener('change', onChange);
      else if (mediaQuery.addListener) mediaQuery.addListener(onChange);
    }

    document.querySelectorAll('[data-theme-choice]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setMode(btn.dataset.themeChoice);
      });
    });

    if (els.search) {
      let timer = null;
      els.search.addEventListener('input', function () {
        if (els.clear) els.clear.hidden = !els.search.value;
        clearTimeout(timer);
        timer = setTimeout(renderGrid, 80);
      });
    }
    if (els.clear) {
      els.clear.addEventListener('click', function () {
        els.search.value = '';
        els.clear.hidden = true;
        renderGrid();
        els.search.focus();
      });
    }

    apply();
  }

  Companion.themes = { init: init, current: currentTheme };
})();

// Theme engine and gallery: 37 palettes (openTypora's 36-theme collection
// plus the original openMibBrowser theme), each with light and dark variants.
(function () {
  const App = window.App;
  const { h, el } = App;
  const U = App.utils;

  const THEMES = (App.themeData && App.themeData.themes) || [];
  const MODES = ["system", "light", "dark"];
  const MODE_LABELS = { system: "跟随系统", light: "浅色", dark: "深色" };
  const DEFAULT_THEME = "coconut";

  const state = {
    mode: "light",
    themeId: DEFAULT_THEME,
  };

  let els = {};
  let mediaQuery = null;

  // ------------------------------------------------------------------ colors

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function rgb(value) {
    const raw = String(value || "").replace("#", "");
    const hexStr =
      raw.length === 3
        ? raw
            .split("")
            .map((ch) => ch + ch)
            .join("")
        : raw.padEnd(6, "0").slice(0, 6);
    const num = parseInt(hexStr, 16);
    if (!Number.isFinite(num)) return [0, 0, 0];
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function toHex(channels) {
    return (
      "#" +
      channels
        .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0"))
        .join("")
    );
  }

  function mix(a, b, weight) {
    const A = rgb(a);
    const B = rgb(b);
    return toHex(A.map((v, i) => v * (1 - weight) + B[i] * weight));
  }

  function rgba(color, alpha) {
    const [r, g, b] = rgb(color);
    return "rgba(" + r + ", " + g + ", " + b + ", " + alpha + ")";
  }

  function relLum(color) {
    const [r, g, b] = rgb(color).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrastText(color) {
    const L = relLum(color);
    const withWhite = 1.05 / (L + 0.05);
    const withDark = (L + 0.05) / 0.056;
    return withWhite >= withDark ? "#ffffff" : "#14141a";
  }

  // ------------------------------------------------------------------- state

  function currentTheme() {
    return THEMES.find((t) => t.id === state.themeId) || THEMES[0];
  }

  function systemDark() {
    return mediaQuery ? mediaQuery.matches : false;
  }

  function resolvedDark() {
    if (state.mode === "dark") return true;
    if (state.mode === "light") return false;
    return systemDark();
  }

  function readState() {
    const savedMode = App.store.get("theme", "light");
    state.mode = MODES.includes(savedMode) ? savedMode : "light";
    const savedTheme = App.store.get("themeId", DEFAULT_THEME);
    state.themeId = THEMES.some((t) => t.id === savedTheme) ? savedTheme : DEFAULT_THEME;
  }

  // ------------------------------------------------------------------- apply

  function apply() {
    if (!THEMES.length) return;
    const dark = resolvedDark();
    const theme = currentTheme();
    const p = theme[dark ? "dark" : "light"];
    const root = document.documentElement;

    root.dataset.theme = dark ? "dark" : "light";
    root.dataset.themePref = state.mode;
    root.dataset.themeId = theme.id;

    const fg = p.foreground;
    const bg = p.background;
    const panel = p.panel;
    const border = p.border;
    const primary = p.primary;

    const surface2 = mix(panel, fg, dark ? 0.07 : 0.05);
    const surface3 = mix(panel, fg, dark ? 0.12 : 0.09);
    const controlActive = dark ? mix(panel, fg, 0.12) : bg;
    const text2 = mix(fg, bg, 0.22);
    const borderStrong = mix(border, fg, dark ? 0.3 : 0.26);
    const accentHover = mix(primary, fg, 0.18);
    const accentLight = mix(primary, "#ffffff", 0.22);
    const codeBg = mix(panel, fg, dark ? 0.06 : 0.04);

    const status = dark
      ? { danger: "#ff8f7d", success: "#55d693", warn: "#ffc966" }
      : { danger: "#c0341f", success: "#0b7a4b", warn: "#94570a" };

    const primaryRgb = rgb(primary).join(", ");
    const vars = {
      "--bg": bg,
      "--bg-glow":
        "radial-gradient(900px 420px at 88% -12%, " +
        rgba(primary, dark ? 0.12 : 0.07) +
        ", transparent 65%)",
      "--panel": panel,
      "--control-active-bg": controlActive,
      "--surface-2": surface2,
      "--surface-3": surface3,
      "--border": border,
      "--border-strong": borderStrong,
      "--text": fg,
      "--text-2": text2,
      "--muted": p.muted,
      "--accent": primary,
      "--accent-hover": accentHover,
      "--accent-light": accentLight,
      "--accent-soft": rgba(primary, dark ? 0.18 : 0.11),
      "--accent-text": contrastText(primary),
      "--accent-rgb": primaryRgb,
      "--fg-rgb": rgb(fg).join(", "),
      "--panel-rgb": rgb(panel).join(", "),
      "--bg-rgb": rgb(bg).join(", "),
      "--tabs-bg": rgba(fg, dark ? 0.075 : 0.055),
      "--code-bg": codeBg,
      "--overlay": dark ? "rgba(0, 0, 0, 0.64)" : "rgba(18, 14, 12, 0.42)",
      "--scroll-thumb": rgba(fg, dark ? 0.22 : 0.2),
      "--shadow-panel": dark
        ? "0 1px 2px rgba(0, 0, 0, 0.18), 0 16px 36px -24px rgba(0, 0, 0, 0.65)"
        : "0 1px 2px rgba(30, 25, 25, 0.03), 0 12px 32px -22px rgba(30, 25, 25, 0.28)",
      "--shadow-pop": dark
        ? "0 2px 8px rgba(0, 0, 0, 0.35)"
        : "0 2px 6px rgba(30, 25, 25, 0.1)",
      "--shadow-modal": dark
        ? "0 32px 90px rgba(0, 0, 0, 0.62)"
        : "0 32px 80px rgba(20, 16, 12, 0.3)",
      "--danger": status.danger,
      "--danger-bg": rgba(status.danger, dark ? 0.14 : 0.1),
      "--danger-border": rgba(status.danger, dark ? 0.36 : 0.28),
      "--success": status.success,
      "--success-bg": rgba(status.success, dark ? 0.14 : 0.1),
      "--warn": status.warn,
      "--warn-bg": rgba(status.warn, dark ? 0.12 : 0.1),
      "--warn-border": rgba(status.warn, dark ? 0.34 : 0.3),
    };
    Object.entries(vars).forEach(([key, value]) => root.style.setProperty(key, value));

    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      const active = btn.dataset.themeChoice === state.mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    syncAbout(theme, p, dark);
    renderGrid();
  }

  function syncAbout(theme, palette, dark) {
    if (els.aboutName) els.aboutName.textContent = theme.name;
    if (els.aboutDesc) {
      els.aboutDesc.textContent = theme.description + " · " + (dark ? "深色" : "浅色");
    }
    if (els.aboutPreview) {
      els.aboutPreview.style.background = palette.background;
      els.aboutPreview.style.borderColor = palette.border;
      const side = els.aboutPreview.querySelector(".atp-side");
      const main = els.aboutPreview.querySelector(".atp-main");
      if (side) side.style.background = palette.panel;
      if (main) {
        const barA = main.querySelector("i:not(.sm)");
        const barB = main.querySelector("b");
        const barC = main.querySelector("i.sm");
        if (barA) barA.style.background = palette.primary;
        if (barB) barB.style.background = palette.foreground;
        if (barC) barC.style.background = palette.muted;
      }
    }
  }

  // ---------------------------------------------------------------- actions

  function setMode(mode) {
    if (!MODES.includes(mode)) return;
    state.mode = mode;
    App.store.set("theme", mode);
    apply();
    U.setStatus("外观模式：" + MODE_LABELS[mode], "info");
  }

  function setThemeId(id) {
    const theme = THEMES.find((t) => t.id === id);
    if (!theme) return;
    state.themeId = id;
    App.store.set("themeId", id);
    apply();
    U.setStatus("主题已切换为「" + theme.name + "」", "success");
  }

  // ------------------------------------------------------------- gallery UI

  function renderGrid() {
    if (!els.grid) return;
    const dark = resolvedDark();
    const query = (els.search && els.search.value ? els.search.value : "").trim().toLowerCase();
    const tokens = query.split(/\s+/).filter(Boolean);
    const filtered = THEMES.filter((theme) => {
      if (!tokens.length) return true;
      const hay = (theme.name + " " + theme.description + " " + theme.id).toLowerCase();
      return tokens.every((token) => hay.includes(token));
    });

    els.grid.textContent = "";
    if (els.count) els.count.textContent = String(THEMES.length);
    if (els.foot) {
      const active = currentTheme();
      els.foot.textContent =
        "共 " +
        THEMES.length +
        " 套主题 · 每套含浅色与深色版本 · 当前：" +
        active.name +
        "（" +
        MODE_LABELS[state.mode] +
        "）";
    }

    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "theme-empty";
      const strong = document.createElement("strong");
      strong.textContent = "没有匹配的主题";
      const span = document.createElement("span");
      span.textContent = "试试搜索「Nord」「深色」「粉色」或「paper」。";
      empty.append(strong, span);
      els.grid.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach((theme) => frag.appendChild(buildThemeCard(theme, dark)));
    els.grid.appendChild(frag);
  }

  function buildThemeCard(theme, dark) {
    const p = theme[dark ? "dark" : "light"];
    const active = theme.id === state.themeId;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tcard" + (active ? " active" : "");
    btn.dataset.themeId = theme.id;
    btn.setAttribute("aria-pressed", active ? "true" : "false");
    btn.title = theme.name + " — " + theme.description;

    const preview = document.createElement("span");
    preview.className = "tcard-preview";
    preview.style.background = p.background;
    preview.style.borderColor = p.border;

    const side = document.createElement("span");
    side.className = "tcard-side";
    side.style.background = p.panel;
    const sideBarA = document.createElement("i");
    sideBarA.style.background = p.primary;
    sideBarA.style.opacity = "0.85";
    const sideBarB = document.createElement("i");
    sideBarB.style.background = p.muted;
    sideBarB.style.opacity = "0.45";
    side.append(sideBarA, sideBarB);

    const main = document.createElement("span");
    main.className = "tcard-main";
    const lineA = document.createElement("i");
    lineA.className = "bar-lg";
    lineA.style.background = p.primary;
    const lineB = document.createElement("i");
    lineB.className = "bar-md";
    lineB.style.background = p.foreground;
    lineB.style.opacity = "0.82";
    const lineC = document.createElement("i");
    lineC.className = "bar-sm";
    lineC.style.background = p.muted;
    lineC.style.opacity = "0.55";
    main.append(lineA, lineB, lineC);

    preview.append(side, main);

    if (active) {
      const check = document.createElement("span");
      check.className = "tcard-check";
      check.innerHTML =
        '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg>';
      preview.appendChild(check);
    }

    const meta = document.createElement("span");
    meta.className = "tcard-meta";
    const name = document.createElement("strong");
    name.className = "tcard-name";
    name.textContent = theme.name;
    if (active) {
      const tag = document.createElement("em");
      tag.className = "tcard-active-tag";
      tag.textContent = "使用中";
      name.appendChild(tag);
    }
    const desc = document.createElement("span");
    desc.className = "tcard-desc";
    desc.textContent = theme.description;
    meta.append(name, desc);

    btn.append(preview, meta);
    btn.addEventListener("click", () => setThemeId(theme.id));
    return btn;
  }

  function openGallery() {
    if (App.ui && App.ui.openModal) App.ui.openModal("themeModal");
    else if (els.modal) els.modal.hidden = false;
    if (els.search) {
      els.search.value = "";
      if (els.clear) els.clear.hidden = true;
    }
    renderGrid();
    setTimeout(() => {
      const active = els.grid ? els.grid.querySelector(".tcard.active") : null;
      if (active) active.scrollIntoView({ block: "center" });
    }, 30);
  }

  function init() {
    if (!THEMES.length) return;

    els = {
      modal: el("themeModal"),
      grid: el("themeGrid"),
      search: el("themeSearch"),
      clear: el("themeSearchClear"),
      count: el("themeCountBadge"),
      foot: el("themeFootNote"),
      themeGalleryBtn: el("themeGalleryBtn"),
      openThemeGalleryBtn: el("openThemeGalleryBtn"),
      aboutName: el("aboutThemeName"),
      aboutDesc: el("aboutThemeDesc"),
      aboutPreview: el("aboutThemePreview"),
    };

    mediaQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    if (mediaQuery) {
      const onChange = () => {
        if (state.mode === "system") apply();
      };
      if (typeof mediaQuery.addEventListener === "function") {
        mediaQuery.addEventListener("change", onChange);
      } else if (typeof mediaQuery.addListener === "function") {
        mediaQuery.addListener(onChange);
      }
    }

    readState();

    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      btn.addEventListener("click", () => setMode(btn.dataset.themeChoice));
    });

    if (els.themeGalleryBtn) els.themeGalleryBtn.addEventListener("click", openGallery);
    if (els.openThemeGalleryBtn) {
      els.openThemeGalleryBtn.addEventListener("click", () => {
        const about = el("aboutModal");
        if (about && !about.hidden && App.ui && App.ui.closeModal) App.ui.closeModal("aboutModal");
        openGallery();
      });
    }

    if (els.search) {
      const debounced = U.debounce(renderGrid, 80);
      els.search.addEventListener("input", () => {
        if (els.clear) els.clear.hidden = !els.search.value;
        debounced();
      });
    }
    if (els.clear) {
      els.clear.addEventListener("click", () => {
        els.search.value = "";
        els.clear.hidden = true;
        renderGrid();
        els.search.focus();
      });
    }

    apply();
  }

  App.themes = {
    init,
    openGallery,
    setThemeId,
    setMode,
    current: () => {
      const theme = currentTheme();
      return { id: theme.id, name: theme.name, mode: state.mode, dark: resolvedDark() };
    },
  };
})();

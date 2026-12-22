// Appearance (theme selection), application info, and update checking.
(function () {
  const App = window.App;
  const { invoke } = App.api;
  const { h, el } = App;
  const U = App.utils;

  const REPO = "https://github.com/dby321/openMibBrowser";
  const RELEASES_PAGE = REPO + "/releases";
  const LATEST_API = "https://api.github.com/repos/dby321/openMibBrowser/releases/latest";
  const THEMES = ["light", "dark", "system"];
  const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

  const state = {
    info: null,
    themePref: "light",
    autoCheck: true,
    checking: false,
    updateCache: null,
  };

  let mediaQuery = null;
  let els = {};

  // ------------------------------------------------------------------ theme

  function readThemePref() {
    const saved = App.store.get("theme", "light");
    return THEMES.includes(saved) ? saved : "light";
  }

  function resolveTheme(pref) {
    if (pref === "system") {
      const prefersDark = mediaQuery ? mediaQuery.matches : false;
      return prefersDark ? "dark" : "light";
    }
    return pref === "dark" ? "dark" : "light";
  }

  function applyTheme(pref) {
    const choice = THEMES.includes(pref) ? pref : "light";
    state.themePref = choice;
    document.documentElement.dataset.theme = resolveTheme(choice);
    document.documentElement.dataset.themePref = choice;
    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      const active = btn.dataset.themeChoice === choice;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    App.store.set("theme", choice);
  }

  function setTheme(pref) {
    if (!THEMES.includes(pref)) return;
    applyTheme(pref);
    U.setStatus("Theme set to " + pref, "info");
  }

  // ------------------------------------------------------------- version cmp

  function parseVersion(value) {
    const s = String(value == null ? "" : value)
      .trim()
      .replace(/^v/i, "");
    const dash = s.indexOf("-");
    const core = dash >= 0 ? s.slice(0, dash) : s;
    const pre = dash >= 0 ? s.slice(dash + 1) : "";
    const nums = core.split(".").map((part) => {
      const m = /^\d+/.exec(part.trim());
      return m ? parseInt(m[0], 10) : 0;
    });
    while (nums.length < 3) nums.push(0);
    return { nums: nums.slice(0, 3), pre };
  }

  function compareVersions(a, b) {
    const pa = parseVersion(a);
    const pb = parseVersion(b);
    for (let i = 0; i < 3; i++) {
      if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] > pb.nums[i] ? 1 : -1;
    }
    if (pa.pre === pb.pre) return 0;
    if (!pa.pre) return 1;
    if (!pb.pre) return -1;
    return pa.pre > pb.pre ? 1 : -1;
  }

  // -------------------------------------------------------------- about/init

  function init() {
    els = {
      versionChip: el("versionChip"),
      aboutBtn: el("aboutBtn"),
      updateBtn: el("updateBtn"),
      updateDot: el("updateDot"),
      aboutVersion: el("aboutVersion"),
      aboutVersionBadge: el("aboutVersionBadge"),
      aboutPlatform: el("aboutPlatform"),
      aboutTauri: el("aboutTauri"),
      aboutLicense: el("aboutLicense"),
      openRepoBtn: el("openRepoBtn"),
      openReleasesBtn: el("openReleasesBtn"),
      autoUpdateToggle: el("autoUpdateToggle"),
      updateCurrentVersion: el("updateCurrentVersion"),
      checkUpdateBtn: el("checkUpdateBtn"),
      updateStatus: el("updateStatus"),
      updateResult: el("updateResult"),
      updatesSection: el("updatesSection"),
      aboutModal: el("aboutModal"),
    };

    mediaQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    if (mediaQuery) {
      const onChange = () => {
        if (state.themePref === "system") {
          document.documentElement.dataset.theme = resolveTheme("system");
        }
      };
      if (typeof mediaQuery.addEventListener === "function") mediaQuery.addEventListener("change", onChange);
      else if (typeof mediaQuery.addListener === "function") mediaQuery.addListener(onChange);
    }

    state.autoCheck = App.store.get("autoUpdate", true) !== false;
    if (els.autoUpdateToggle) els.autoUpdateToggle.checked = state.autoCheck;
    applyTheme(readThemePref());

    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      btn.addEventListener("click", () => setTheme(btn.dataset.themeChoice));
    });

    els.versionChip.addEventListener("click", () => openAbout("top"));
    els.aboutBtn.addEventListener("click", () => openAbout("top"));
    els.updateBtn.addEventListener("click", () => {
      openAbout("updates");
      checkForUpdates(true);
    });

    els.openRepoBtn.addEventListener("click", () => U.openExternal(REPO));
    els.openReleasesBtn.addEventListener("click", () => U.openExternal(RELEASES_PAGE));

    els.autoUpdateToggle.addEventListener("change", () => {
      state.autoCheck = !!els.autoUpdateToggle.checked;
      App.store.set("autoUpdate", state.autoCheck);
    });
    els.checkUpdateBtn.addEventListener("click", () => checkForUpdates(true));

    const cached = App.store.get("updateCache", null);
    if (cached && typeof cached === "object") {
      state.updateCache = cached;
      renderCachedQuiet(cached);
    }
  }

  function openAbout(section) {
    if (App.ui && App.ui.openModal) App.ui.openModal("aboutModal");
    else if (els.aboutModal) els.aboutModal.hidden = false;
    if (section === "updates" && els.updatesSection) {
      setTimeout(() => {
        els.updatesSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 30);
    }
  }

  async function loadAppInfo() {
    try {
      const info = await invoke("get_app_info");
      state.info = info || {};
    } catch (err) {
      state.info = state.info || {};
    }
    const info = state.info;
    const version = info.version || "";
    const versionText = version ? "v" + version : "v—";
    if (els.versionChip) {
      els.versionChip.textContent = versionText;
      els.versionChip.title = "openMibBrowser " + versionText + " · Version, theme & updates";
    }
    if (els.aboutVersion) els.aboutVersion.textContent = version || "—";
    if (els.aboutVersionBadge) els.aboutVersionBadge.textContent = versionText;
    if (els.updateCurrentVersion) els.updateCurrentVersion.textContent = version || "—";
    if (els.aboutPlatform) {
      els.aboutPlatform.textContent = info.platform ? info.platform + " · " + (info.arch || "") : "—";
    }
    if (els.aboutTauri) els.aboutTauri.textContent = info.tauriVersion ? "v" + info.tauriVersion : "—";
    if (els.aboutLicense) els.aboutLicense.textContent = info.license || "MIT";

    // Re-evaluate cached update information against the actual app version.
    const cached = state.updateCache;
    if (cached && cached.latest && version) {
      cached.currentVersion = version;
      cached.available = compareVersions(cached.latest.version || cached.latest.tag, version) > 0;
      state.updateCache = cached;
      renderCachedQuiet(cached);
    }
    return info;
  }

  // ------------------------------------------------------------------ updates

  function setUpdateDot(visible, tooltip) {
    if (!els.updateDot) return;
    els.updateDot.hidden = !visible;
    if (els.updateBtn) {
      els.updateBtn.title = visible
        ? "Update available" + (tooltip ? ": " + tooltip : "") + " — click to view"
        : "Check for updates";
    }
  }

  function renderCachedQuiet(cache) {
    if (!cache || !cache.latest) return;
    if (cache.available) {
      setUpdateDot(true, cache.latest.tag || cache.latest.version);
      if (els.updateStatus) {
        els.updateStatus.textContent =
          "Update available (" + (cache.latest.tag || cache.latest.version) + "). Last checked " + U.formatDateTime(cache.checkedAt) + ".";
      }
      if (els.updateResult) renderUpdateResult(cache);
    } else {
      setUpdateDot(false);
      if (els.updateStatus && !state.checking) {
        els.updateStatus.textContent = "Last checked " + U.formatDateTime(cache.checkedAt) + ".";
      }
      if (els.updateResult && !state.checking) renderUpdateResult(cache);
    }
  }

  async function maybeAutoCheck() {
    if (!state.autoCheck) return;
    if (!state.info || !state.info.version) return;
    const current = state.info.version;
    const cached = state.updateCache;
    if (cached && cached.currentVersion === current && cached.checkedAt) {
      if (Date.now() - cached.checkedAt < CHECK_INTERVAL_MS) {
        renderCachedQuiet(cached);
        return;
      }
    }
    await checkForUpdates(false);
  }

  function setCheckingUi(checking) {
    state.checking = checking;
    if (!els.checkUpdateBtn) return;
    els.checkUpdateBtn.disabled = checking;
    els.checkUpdateBtn.textContent = checking ? "Checking…" : "Check for updates";
  }

  async function checkForUpdates(manual) {
    if (state.checking) return;
    if (!state.info || !state.info.version) {
      if (manual) await loadAppInfo();
      if (!state.info || !state.info.version) {
        if (manual) {
          if (els.updateStatus) els.updateStatus.textContent = "Unable to read the application version.";
        }
        return;
      }
    }
    setCheckingUi(true);
    setUpdateDot(false);
    if (els.updateStatus) els.updateStatus.textContent = "Checking GitHub for the latest release…";
    if (els.updateResult && manual) {
      els.updateResult.hidden = true;
      els.updateResult.innerHTML = "";
      els.updateResult.className = "update-result";
    }

    const current = state.info.version;
    try {
      const res = await fetch(LATEST_API, {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store",
      });
      if (res.status === 404) {
        const cache = {
          checkedAt: Date.now(),
          currentVersion: current,
          available: false,
          latest: null,
          noReleases: true,
        };
        state.updateCache = cache;
        App.store.set("updateCache", cache);
        if (els.updateStatus) {
          els.updateStatus.textContent = "No published releases found yet. Last checked " + U.formatDateTime(cache.checkedAt) + ".";
        }
        if (els.updateResult) {
          els.updateResult.hidden = false;
          els.updateResult.className = "update-result";
          els.updateResult.innerHTML = "";
          els.updateResult.appendChild(
            h("div", null, "No published releases are available on GitHub yet.")
          );
          const row = h("div", { class: "btn-row" });
          row.appendChild(
            h(
              "button",
              { class: "ghost-sm", on: { click: () => U.openExternal(RELEASES_PAGE) } },
              "Open releases page"
            )
          );
          els.updateResult.appendChild(row);
        }
        return;
      }
      if (res.status === 403) {
        throw new Error("GitHub API rate limit reached (HTTP 403). Try again later.");
      }
      if (!res.ok) {
        throw new Error("GitHub API request failed (HTTP " + res.status + ").");
      }
      const data = await res.json();
      const tag = String(data.tag_name || data.name || "").trim();
      if (!tag) throw new Error("The latest release did not include a version tag.");
      const latest = {
        tag,
        version: tag.replace(/^v/i, ""),
        name: data.name || tag,
        htmlUrl: data.html_url || RELEASES_PAGE,
        body: data.body || "",
        publishedAt: data.published_at || "",
      };
      const available = compareVersions(latest.version, current) > 0;
      const cache = {
        checkedAt: Date.now(),
        currentVersion: current,
        available,
        latest,
      };
      state.updateCache = cache;
      App.store.set("updateCache", cache);
      if (els.updateStatus) {
        els.updateStatus.textContent = "Last checked " + U.formatDateTime(cache.checkedAt) + ".";
      }
      renderUpdateResult(cache);
      setUpdateDot(available, latest.tag);
      if (available) {
        U.setStatus("Update available: " + latest.tag + " (current v" + current + ")", "info");
      } else if (manual) {
        U.setStatus("openMibBrowser is up to date (v" + current + ")", "success");
      }
    } catch (err) {
      const message = String(err && err.message ? err.message : err);
      if (manual) {
        if (els.updateStatus) els.updateStatus.textContent = "Update check failed.";
        renderUpdateError(message);
        U.setStatus("Update check failed: " + message, "error");
      } else {
        if (els.updateStatus) {
          els.updateStatus.textContent = "Automatic update check failed: " + message;
        }
        if (els.updateResult && !els.updateResult.innerHTML) {
          els.updateResult.hidden = false;
          els.updateResult.className = "update-result error";
          els.updateResult.textContent = message;
        }
      }
    } finally {
      setCheckingUi(false);
    }
  }

  function renderUpdateResult(cache) {
    if (!els.updateResult) return;
    const latest = cache.latest;
    if (!latest) {
      els.updateResult.hidden = true;
      return;
    }
    els.updateResult.hidden = false;
    els.updateResult.className = "update-result" + (cache.available ? " available" : "");
    els.updateResult.innerHTML = "";

    if (cache.available) {
      els.updateResult.appendChild(
        h("h4", { text: "New version " + latest.tag + " is available" })
      );
      const meta = "Current version: v" + cache.currentVersion;
      if (latest.publishedAt) {
        els.updateResult.appendChild(
          h("div", { class: "muted small", text: meta + " · Published " + U.formatDateTime(Date.parse(latest.publishedAt)) })
        );
      } else {
        els.updateResult.appendChild(h("div", { class: "muted small", text: meta }));
      }
      const notes = (latest.body || "").trim();
      els.updateResult.appendChild(h("pre", { class: "release-notes", text: notes || "No release notes provided." }));
      const row = h("div", { class: "btn-row" });
      row.appendChild(
        h(
          "button",
          {
            class: "primary",
            title: "Open the release page to download the installer for your platform",
            on: { click: () => U.openExternal(latest.htmlUrl) },
          },
          "Download update"
        )
      );
      row.appendChild(
        h(
          "button",
          { on: { click: () => U.openExternal(latest.htmlUrl) } },
          "View on GitHub"
        )
      );
      els.updateResult.appendChild(row);
    } else {
      els.updateResult.appendChild(
        h("h4", { text: "You're up to date" })
      );
      els.updateResult.appendChild(
        h(
          "div",
          { class: "muted small" },
          "openMibBrowser v" + cache.currentVersion + " is the latest release (checked " + U.formatDateTime(cache.checkedAt) + ")."
        )
      );
      const row = h("div", { class: "btn-row" });
      row.appendChild(
        h(
          "button",
          { class: "ghost-sm", on: { click: () => U.openExternal(RELEASES_PAGE) } },
          "View all releases"
        )
      );
      els.updateResult.appendChild(row);
    }
  }

  function renderUpdateError(message) {
    if (!els.updateResult) return;
    els.updateResult.hidden = false;
    els.updateResult.className = "update-result error";
    els.updateResult.innerHTML = "";
    els.updateResult.appendChild(h("h4", { text: "Could not check for updates" }));
    els.updateResult.appendChild(h("div", { text: message }));
    const row = h("div", { class: "btn-row" });
    row.appendChild(
      h(
        "button",
        {
          class: "ghost-sm",
          on: { click: () => U.openExternal(RELEASES_PAGE) },
        },
        "Open releases page"
      )
    );
    els.updateResult.appendChild(row);
  }

  App.settings = {
    init,
    loadAppInfo,
    maybeAutoCheck,
    checkForUpdates,
    applyTheme,
    setTheme,
    compareVersions,
    getInfo: () => state.info,
  };
})();

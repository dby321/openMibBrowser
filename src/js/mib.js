// MIB Browser view: source loading, module list, OID tree, search and node details.
(function () {
  const App = window.App;
  const { invoke } = App.api;
  const { h, el } = App;
  const U = App.utils;

  const DEFAULT_OPEN = [
    "iso@1",
    "org@1.3",
    "dod@1.3.6",
    "internet@1.3.6.1",
    "mgmt@1.3.6.1.2",
    "mib-2@1.3.6.1.2.1",
  ];

  const RECENT_LIMIT = 8;
  const DROP_EXTENSIONS = new Set(["mib", "txt", "my", "asn1", "asn", "smi", "myi"]);

  const SAMPLE_MIB_TEXT = `SAMPLE-MIB DEFINITIONS ::= BEGIN

IMPORTS
    OBJECT-TYPE, MODULE-IDENTITY, Integer32, Counter32
        FROM SNMPv2-SMI
    DisplayString
        FROM SNMPv2-TC;

sampleMib MODULE-IDENTITY
    LAST-UPDATED "202601010000Z"
    ORGANIZATION "openMibBrowser"
    CONTACT-INFO "admin@example.com"
    DESCRIPTION
        "Built-in sample MIB for openMibBrowser quick start."
    ::= { mib-2 999 }

sampleRoot OBJECT IDENTIFIER ::= { sampleMib 1 }

deviceStatus OBJECT-TYPE
    SYNTAX      INTEGER { up(1), down(2), unknown(3) }
    MAX-ACCESS  read-only
    STATUS      current
    DESCRIPTION "Current operational status of the device."
    ::= { sampleRoot 1 }

deviceName OBJECT-TYPE
    SYNTAX      DisplayString (SIZE (0..255))
    MAX-ACCESS  read-write
    STATUS      current
    DESCRIPTION "A human readable name for the device."
    ::= { sampleRoot 2 }

deviceUptime OBJECT-TYPE
    SYNTAX      Counter32
    MAX-ACCESS  read-only
    STATUS      current
    DESCRIPTION "Time since the device was started, in hundredths of a second."
    ::= { sampleRoot 3 }

deviceTable OBJECT-TYPE
    SYNTAX      SEQUENCE OF DeviceEntry
    MAX-ACCESS  not-accessible
    STATUS      current
    DESCRIPTION "A table of devices."
    ::= { sampleRoot 4 }

deviceEntry OBJECT-TYPE
    SYNTAX      DeviceEntry
    MAX-ACCESS  not-accessible
    STATUS      current
    DESCRIPTION "An entry in the device table."
    INDEX { deviceIndex }
    ::= { deviceTable 1 }

deviceIndex OBJECT-TYPE
    SYNTAX      Integer32 (1..65535)
    MAX-ACCESS  not-accessible
    STATUS      current
    DESCRIPTION "A unique index for this device entry."
    ::= { deviceEntry 1 }

deviceAlias OBJECT-TYPE
    SYNTAX      DisplayString (SIZE (0..64))
    MAX-ACCESS  read-create
    STATUS      current
    DESCRIPTION "An alias assigned to the device."
    ::= { deviceEntry 2 }

END
`;

  const state = {
    summary: null,
    tree: [],
    modules: [],
    openKeys: new Set(DEFAULT_OPEN),
    searchMode: false,
    searchQuery: "",
    searchResults: [],
    selectedLookup: null,
    warningsDismissed: false,
    loading: false,
    recent: [],
  };

  let els = {};
  let pasteErrorEl = null;

  function treeKey(node) {
    return node.name + "@" + node.oid;
  }

  function lookupKey(node) {
    return node.oid || node.name;
  }

  function init() {
    els = {
      pickFilesBtn: el("pickFilesBtn"),
      pickFolderBtn: el("pickFolderBtn"),
      mibPath: el("mibPath"),
      loadPathBtn: el("loadPathBtn"),
      openPasteBtn: el("openPasteBtn"),
      clearMibsBtn: el("clearMibsBtn"),
      loadSampleBtn: el("loadSampleBtn"),
      recentPanel: el("recentPanel"),
      recentList: el("recentList"),
      clearRecentBtn: el("clearRecentBtn"),
      recentPaths: el("recentPaths"),
      dropOverlay: el("dropOverlay"),
      refreshMibsBtn: el("refreshMibsBtn"),
      modulesList: el("modulesList"),
      moduleCount: el("moduleCount"),
      warningsPanel: el("warningsPanel"),
      warningsList: el("warningsList"),
      warningCount: el("warningCount"),
      dismissWarningsBtn: el("dismissWarningsBtn"),
      tree: el("tree"),
      treeCount: el("treeCount"),
      expandAllBtn: el("expandAllBtn"),
      collapseAllBtn: el("collapseAllBtn"),
      searchBox: el("searchBox"),
      clearSearchBtn: el("clearSearchBtn"),
      details: el("details"),
      detailsActions: el("detailsActions"),
      pasteModal: el("pasteModal"),
      pasteName: el("pasteName"),
      pasteText: el("pasteText"),
      pasteParseBtn: el("pasteParseBtn"),
      mibStat: el("mibStat"),
    };

    els.pickFilesBtn.addEventListener("click", pickAndLoadFiles);
    els.pickFolderBtn.addEventListener("click", pickAndLoadFolder);
    els.loadPathBtn.addEventListener("click", loadFromPathInput);
    els.mibPath.addEventListener("keydown", (e) => {
      if (e.key === "Enter") loadFromPathInput();
    });
    els.openPasteBtn.addEventListener("click", openPasteDialog);
    els.clearMibsBtn.addEventListener("click", clearAllModules);
    els.loadSampleBtn.addEventListener("click", loadSampleMib);
    els.clearRecentBtn.addEventListener("click", clearRecent);
    els.refreshMibsBtn.addEventListener("click", () => refreshFromBackend(true));
    els.dismissWarningsBtn.addEventListener("click", () => {
      state.warningsDismissed = true;
      els.warningsPanel.hidden = true;
    });
    els.pasteParseBtn.addEventListener("click", parsePastedText);
    els.expandAllBtn.addEventListener("click", () => setAllOpen(true));
    els.collapseAllBtn.addEventListener("click", () => setAllOpen(false));

    const onSearch = U.debounce(() => runSearch(els.searchBox.value), 220);
    els.searchBox.addEventListener("input", () => {
      els.clearSearchBtn.hidden = !els.searchBox.value;
      if (!els.searchBox.value.trim()) {
        exitSearch();
        return;
      }
      onSearch();
    });
    els.searchBox.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        runSearch(els.searchBox.value);
      } else if (e.key === "Escape") {
        els.searchBox.value = "";
        els.clearSearchBtn.hidden = true;
        exitSearch();
        els.searchBox.blur();
      }
    });
    els.clearSearchBtn.addEventListener("click", () => {
      els.searchBox.value = "";
      els.clearSearchBtn.hidden = true;
      exitSearch();
      els.searchBox.focus();
    });

    els.tree.addEventListener("click", onTreeClick);
    els.tree.addEventListener("toggle", onTreeToggle, true);

    loadRecent();
    renderRecent();
    setupDragDrop();
    refreshFromBackend(false);
  }

  function ensurePasteError() {
    if (pasteErrorEl) return pasteErrorEl;
    pasteErrorEl = h("div", { class: "error-box", hidden: true });
    const body = els.pasteModal.querySelector(".modal-body");
    if (body) body.appendChild(pasteErrorEl);
    return pasteErrorEl;
  }

  function openPasteDialog() {
    const err = ensurePasteError();
    err.hidden = true;
    err.textContent = "";
    els.pasteModal.hidden = false;
    setTimeout(() => els.pasteText.focus(), 0);
  }

  function updateMibStat() {
    const summary = state.summary;
    if (!summary) {
      if (els.mibStat) els.mibStat.textContent = "0 nodes";
      return;
    }
    const mods = summary.modules ? summary.modules.length : 0;
    let text = summary.total + " node" + (summary.total === 1 ? "" : "s") + " · " + mods + " module" + (mods === 1 ? "" : "s");
    if (summary.unresolved > 0) text += " · " + summary.unresolved + " unresolved";
    if (els.mibStat) {
      els.mibStat.textContent = text;
      els.mibStat.title = text;
    }
  }

  function treeCountText() {
    if (state.searchMode) {
      return "(" + state.searchResults.length + " result" + (state.searchResults.length === 1 ? "" : "s") + ")";
    }
    const total = state.summary ? state.summary.total : 0;
    return total > 0 ? "(" + total + " node" + (total === 1 ? "" : "s") + ")" : "(built-in roots)";
  }

  async function refreshFromBackend(showNotice) {
    try {
      const summary = await invoke("get_mib_summary");
      state.summary = summary;
      state.modules = summary.modules || [];
      renderModules();
      updateMibStat();
      renderWarnings();
      await refreshTree();
      if (showNotice) U.setStatus("Refreshed MIB tree from backend", "success");
    } catch (err) {
      if (showNotice) U.setStatus(String(err), "error");
      else renderTree([]);
    }
  }

  async function refreshTree() {
    const tree = await invoke("get_tree");
    state.tree = tree || [];
    state.searchMode = false;
    state.searchQuery = "";
    state.searchResults = [];
    if (els.searchBox) els.searchBox.value = "";
    if (els.clearSearchBtn) els.clearSearchBtn.hidden = true;
    els.treeCount.textContent = treeCountText();
    renderTree(state.tree);
    resetDetails();
  }

  async function pickAndLoadFiles() {
    try {
      const paths = await invoke("pick_mib_files");
      if (!paths || !paths.length) return;
      await loadPaths(paths);
    } catch (err) {
      U.setStatus(String(err), "error");
    }
  }

  async function pickAndLoadFolder() {
    try {
      const dir = await invoke("pick_mib_directory");
      if (!dir) return;
      await loadPaths([dir]);
    } catch (err) {
      U.setStatus(String(err), "error");
    }
  }

  async function loadFromPathInput() {
    const raw = els.mibPath.value.trim();
    if (!raw) {
      U.setStatus("Enter a MIB file or folder path first.", "error");
      els.mibPath.focus();
      return;
    }
    const paths = raw
      .split(/[\r\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    await loadPaths(paths);
  }

  async function loadPaths(paths) {
    if (state.loading) {
      U.setStatus("A MIB load is already in progress.", "info");
      return false;
    }
    const clean = (Array.isArray(paths) ? paths : [paths])
      .map((p) => String(p == null ? "" : p).trim())
      .filter(Boolean);
    if (!clean.length) return false;
    state.loading = true;
    U.setStatus("Loading " + clean.length + " path" + (clean.length === 1 ? "" : "s") + "…", "info");
    try {
      const summary = await invoke("load_mib_paths", { paths: clean });
      await applySummary(summary, "Loaded");
      recordRecent(clean);
      U.setStatus(describeSummary(summary, "Loaded"), summary.warnings && summary.warnings.length ? "info" : "success");
      return true;
    } catch (err) {
      U.setStatus(String(err), "error");
      return false;
    } finally {
      state.loading = false;
    }
  }

  async function loadSampleMib() {
    if (state.loading) {
      U.setStatus("A MIB load is already in progress.", "info");
      return;
    }
    state.loading = true;
    U.setStatus("Loading built-in sample MIB…", "info");
    try {
      const summary = await invoke("load_mib_text", { text: SAMPLE_MIB_TEXT, name: "SAMPLE-MIB.txt" });
      await applySummary(summary, "Loaded");
      U.setStatus(describeSummary(summary, "Loaded sample MIB:"), summary.warnings && summary.warnings.length ? "info" : "success");
    } catch (err) {
      U.setStatus(String(err), "error");
    } finally {
      state.loading = false;
    }
  }

  function loadRecent() {
    const saved = App.store.get("mibRecent", []);
    state.recent = Array.isArray(saved)
      ? saved.filter((p) => typeof p === "string" && p.trim()).slice(0, RECENT_LIMIT)
      : [];
  }

  function recordRecent(paths) {
    const cleaned = (paths || [])
      .map((p) => String(p == null ? "" : p).trim())
      .filter(Boolean);
    if (!cleaned.length) return;
    const seen = new Set();
    const merged = [];
    for (const p of [...cleaned, ...state.recent]) {
      const key = p.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(p);
    }
    state.recent = merged.slice(0, RECENT_LIMIT);
    App.store.set("mibRecent", state.recent);
    renderRecent();
  }

  function recentIcon(itemPath) {
    const icon = h("span", { class: "recent-icon", "aria-hidden": "true" });
    const name = U.baseName(itemPath);
    if (/\.[a-z0-9]{1,6}$/i.test(name)) {
      icon.innerHTML =
        '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 1.8h5l3 3v9.4H4z"/><path d="M9 1.8v3h3"/></svg>';
    } else {
      icon.innerHTML =
        '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M1.8 4.2h4.4l1.4 1.6h6.6v7.4h-12.4z"/></svg>';
    }
    return icon;
  }

  function renderRecent() {
    const items = state.recent || [];
    if (els.recentPanel) els.recentPanel.hidden = items.length === 0;
    if (els.recentPaths) {
      els.recentPaths.innerHTML = "";
      for (const p of items) els.recentPaths.appendChild(h("option", { value: p }));
    }
    if (!els.recentList) return;
    els.recentList.innerHTML = "";
    if (!items.length) return;
    items.forEach((itemPath) => {
      const name = U.baseName(itemPath) || itemPath;
      const row = h(
        "div",
        {
          class: "recent-item",
          role: "button",
          tabindex: "0",
          title: "Reload " + itemPath,
          "data-path": itemPath,
        },
        recentIcon(itemPath),
        h(
          "span",
          { class: "recent-info" },
          h("span", { class: "recent-name", text: name }),
          h("span", { class: "recent-path", text: itemPath })
        ),
        h(
          "button",
          {
            class: "recent-remove",
            type: "button",
            title: "Remove from recent",
            "aria-label": "Remove " + name + " from recent",
            on: {
              click: (e) => {
                e.stopPropagation();
                removeRecent(itemPath);
              },
            },
          },
          "×"
        )
      );
      const open = () => {
        if (els.mibPath) els.mibPath.value = itemPath;
        loadPaths([itemPath]);
      };
      row.addEventListener("click", open);
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
      els.recentList.appendChild(row);
    });
  }

  function removeRecent(itemPath) {
    state.recent = state.recent.filter((p) => p.toLowerCase() !== itemPath.toLowerCase());
    App.store.set("mibRecent", state.recent);
    renderRecent();
  }

  function clearRecent() {
    if (!state.recent.length) return;
    state.recent = [];
    App.store.set("mibRecent", []);
    renderRecent();
    U.setStatus("Recent MIB paths cleared", "info");
  }

  function showDropOverlay(show) {
    if (els.dropOverlay) els.dropOverlay.hidden = !show;
  }

  function isMibDropFile(file) {
    const name = String((file && file.name) || "").toLowerCase();
    if (name.includes("mib")) return true;
    const dot = name.lastIndexOf(".");
    return dot >= 0 && DROP_EXTENSIONS.has(name.slice(dot + 1));
  }

  async function handleDroppedFiles(files) {
    const mibFiles = (files || []).filter(isMibDropFile);
    if (!mibFiles.length) {
      U.setStatus("No MIB files found in the dropped items.", "error");
      return;
    }
    if (state.loading) {
      U.setStatus("A MIB load is already in progress.", "info");
      return;
    }
    state.loading = true;
    U.setStatus("Reading " + mibFiles.length + " dropped file" + (mibFiles.length === 1 ? "" : "s") + "…", "info");
    let lastSummary = null;
    const errors = [];
    try {
      for (const file of mibFiles) {
        try {
          const text = await file.text();
          lastSummary = await invoke("load_mib_text", { text, name: file.name || "dropped-mib.txt" });
        } catch (err) {
          errors.push((file.name || "file") + ": " + String(err));
        }
      }
      if (lastSummary) await applySummary(lastSummary, "Loaded");
      if (errors.length) {
        U.setStatus("Dropped MIB load failed: " + errors.join("; "), "error");
      } else if (lastSummary) {
        U.setStatus(
          describeSummary(lastSummary, "Loaded dropped MIB:"),
          lastSummary.warnings && lastSummary.warnings.length ? "info" : "success"
        );
      }
    } finally {
      state.loading = false;
    }
  }

  async function setupDragDrop() {
    try {
      const tauri = window.__TAURI__ || {};
      const view =
        tauri.webviewWindow && typeof tauri.webviewWindow.getCurrentWebviewWindow === "function"
          ? tauri.webviewWindow.getCurrentWebviewWindow()
          : tauri.webview && typeof tauri.webview.getCurrentWebview === "function"
          ? tauri.webview.getCurrentWebview()
          : null;
      if (view && typeof view.onDragDropEvent === "function") {
        await view.onDragDropEvent((event) => {
          const payload = event && event.payload ? event.payload : event;
          if (!payload || !payload.type) return;
          if (payload.type === "enter" || payload.type === "over") {
            showDropOverlay(true);
          } else if (payload.type === "leave") {
            showDropOverlay(false);
          } else if (payload.type === "drop") {
            showDropOverlay(false);
            const paths = Array.isArray(payload.paths)
              ? payload.paths.filter((p) => typeof p === "string" && p.trim())
              : [];
            if (!paths.length) {
              U.setStatus("Nothing was dropped to load.", "info");
              return;
            }
            if (App.showView) App.showView("mib");
            loadPaths(paths);
          }
        });
      }
    } catch (err) {
      console.warn("Native drag & drop unavailable:", err);
    }

    let dragDepth = 0;
    const hasFiles = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files"));
    window.addEventListener("dragenter", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth += 1;
      showDropOverlay(true);
    });
    window.addEventListener("dragover", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    });
    window.addEventListener("dragleave", (e) => {
      if (!e.dataTransfer) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) showDropOverlay(false);
    });
    window.addEventListener("drop", (e) => {
      if (!e.dataTransfer) return;
      const files = Array.from(e.dataTransfer.files || []);
      if (!files.length) return;
      e.preventDefault();
      dragDepth = 0;
      showDropOverlay(false);
      if (App.showView) App.showView("mib");
      handleDroppedFiles(files);
    });
  }

  async function parsePastedText() {
    const text = els.pasteText.value;
    const name = els.pasteName.value.trim();
    const err = ensurePasteError();
    err.hidden = true;
    if (!text.trim()) {
      err.textContent = "Paste some ASN.1 MIB content first.";
      err.hidden = false;
      return;
    }
    els.pasteParseBtn.disabled = true;
    els.pasteParseBtn.textContent = "Parsing…";
    try {
      const summary = await invoke("load_mib_text", { text, name: name || null });
      await applySummary(summary, "Parsed");
      els.pasteModal.hidden = true;
      els.pasteText.value = "";
      U.setStatus(describeSummary(summary, "Parsed pasted MIB"), summary.warnings && summary.warnings.length ? "info" : "success");
    } catch (e) {
      err.textContent = String(e);
      err.hidden = false;
    } finally {
      els.pasteParseBtn.disabled = false;
      els.pasteParseBtn.textContent = "Parse MIB";
    }
  }

  function describeSummary(summary, verb) {
    const mods = summary.modules ? summary.modules.length : 0;
    const files = summary.files ? summary.files.length : 0;
    let msg = verb + " " + summary.total + " node" + (summary.total === 1 ? "" : "s");
    msg += " · " + mods + " module" + (mods === 1 ? "" : "s");
    if (summary.unresolved > 0) msg += " · " + summary.unresolved + " unresolved";
    if (summary.warnings && summary.warnings.length) msg += " · " + summary.warnings.length + " warning" + (summary.warnings.length === 1 ? "" : "s");
    return msg;
  }

  async function applySummary(summary, verb) {
    state.summary = summary;
    state.modules = summary.modules || [];
    state.warningsDismissed = false;
    renderModules();
    updateMibStat();
    renderWarnings();
    await refreshTree();
    els.treeCount.textContent = treeCountText();
  }

  async function clearAllModules() {
    const count = state.modules.length;
    if (!count) {
      U.setStatus("No MIB modules are loaded.", "info");
      return;
    }
    if (!window.confirm("Remove all " + count + " loaded MIB module" + (count === 1 ? "" : "s") + "?")) return;
    try {
      const summary = await invoke("clear_mibs");
      await applySummary(summary, "Cleared");
      U.setStatus("Cleared all MIB modules", "success");
    } catch (err) {
      U.setStatus(String(err), "error");
    }
  }

  async function removeModule(name) {
    try {
      const summary = await invoke("remove_module", { module: name });
      await applySummary(summary, "Removed");
      U.setStatus("Removed module " + name, "success");
    } catch (err) {
      U.setStatus(String(err), "error");
    }
  }

  function renderModules() {
    const list = els.modulesList;
    list.innerHTML = "";
    const modules = state.modules || [];
    els.moduleCount.textContent = modules.length ? "(" + modules.length + ")" : "";
    if (!modules.length) {
      list.appendChild(
        h("p", { class: "empty" }, "No MIB modules loaded. Built-in standard OID roots are available in the tree.")
      );
      return;
    }
    for (const mod of modules) {
      const source =
        mod.source && mod.source.startsWith("pasted:") ? "pasted text" : U.baseName(mod.source || "");
      let meta = mod.nodes + " node" + (mod.nodes === 1 ? "" : "s");
      if (mod.unresolved > 0) meta += " · " + mod.unresolved + " unresolved";
      if (source) meta += " · " + source;
      const tooltip = [];
      if (mod.source) tooltip.push("Source: " + mod.source);
      if (mod.imports && mod.imports.length) tooltip.push("Imports: " + mod.imports.join(", "));
      if (mod.warnings && mod.warnings.length) tooltip.push("Warnings:\n" + mod.warnings.join("\n"));

      const info = h(
        "div",
        { class: "module-info", title: tooltip.join("\n\n") },
        h("div", { class: "module-name" }, mod.name || "(unnamed)"),
        h("div", { class: "module-meta" }, meta)
      );
      const item = h(
        "div",
        { class: "module-item" },
        info,
        h(
          "button",
          {
            class: "module-remove",
            title: "Remove module " + mod.name,
            "aria-label": "Remove module " + mod.name,
            on: {
              click: (e) => {
                e.stopPropagation();
                removeModule(mod.name);
              },
            },
          },
          "×"
        )
      );
      list.appendChild(item);
    }
  }

  function renderWarnings() {
    const warnings = (state.summary && state.summary.warnings) || [];
    if (!warnings.length || state.warningsDismissed) {
      els.warningsPanel.hidden = true;
      return;
    }
    els.warningsPanel.hidden = false;
    els.warningCount.textContent = "(" + warnings.length + ")";
    els.warningsList.innerHTML = "";
    for (const w of warnings) {
      els.warningsList.appendChild(h("li", { text: w }));
    }
  }

  function renderTreeNode(node, depth) {
    const key = treeKey(node);
    const lookup = lookupKey(node);
    const hasChildren = node.children && node.children.length > 0;
    const open = state.openKeys.has(key);
    const details = h("details", {
      class: "tree-node" + (hasChildren ? "" : " leaf"),
      "data-lookup": lookup,
      "data-treekey": key,
    });
    details.open = open;

    const summary = h("summary", null);
    const label = h("span", {
      class: "node-label",
      "data-lookup": lookup,
      title: lookup,
      text: node.name,
    });
    summary.appendChild(label);
    if (node.kind) {
      summary.appendChild(h("span", { class: "node-kind kind-" + U.kindSlug(node.kind), text: node.kind }));
    }
    summary.appendChild(h("span", { class: "node-oid", text: node.oid }));
    details.appendChild(summary);

    if (hasChildren) {
      const children = h("div", { class: "tree-children" });
      for (const child of node.children) {
        children.appendChild(renderTreeNode(child, depth + 1));
      }
      details.appendChild(children);
    }
    return details;
  }

  function renderTree(nodes) {
    els.tree.innerHTML = "";
    if (!nodes || !nodes.length) {
      els.tree.appendChild(h("p", { class: "empty" }, "No MIB nodes found. Load a MIB file to populate the tree."));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const node of nodes) frag.appendChild(renderTreeNode(node, 0));
    els.tree.appendChild(frag);
    applySelection();
  }

  function onTreeClick(e) {
    const label = e.target.closest(".node-label");
    if (label && label.closest(".tree-node")) {
      e.preventDefault();
      e.stopPropagation();
      showDetails(label.dataset.lookup);
      return;
    }
    const row = e.target.closest(".search-result");
    if (row) {
      showDetails(row.dataset.lookup);
    }
  }

  function onTreeToggle(e) {
    const target = e.target;
    if (!target || !target.matches || !target.matches("details.tree-node")) return;
    const key = target.dataset.treekey;
    if (!key) return;
    if (target.open) state.openKeys.add(key);
    else state.openKeys.delete(key);
  }

  function setAllOpen(open) {
    const details = els.tree.querySelectorAll("details.tree-node");
    details.forEach((d) => {
      d.open = open;
      const key = d.dataset.treekey;
      if (!key) return;
      if (open) state.openKeys.add(key);
      else state.openKeys.delete(key);
    });
  }

  async function runSearch(raw) {
    const query = String(raw == null ? "" : raw).trim();
    if (!query) {
      exitSearch();
      return;
    }
    state.searchMode = true;
    state.searchQuery = query;
    try {
      const results = await invoke("search_nodes", { query });
      if (state.searchQuery !== query) return;
      state.searchResults = results || [];
      renderSearchResults();
      els.treeCount.textContent = treeCountText();
      U.setStatus('Search for "' + query + '" returned ' + state.searchResults.length + " result(s).", "info");
    } catch (err) {
      U.setStatus(String(err), "error");
    }
  }

  function renderSearchResults() {
    els.tree.innerHTML = "";
    if (!state.searchResults.length) {
      els.tree.appendChild(h("p", { class: "empty" }, "No matching nodes."));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const node of state.searchResults) {
      const lookup = lookupKey(node);
      const row = h(
        "div",
        { class: "search-result", "data-lookup": lookup },
        h("span", { class: "node-label", title: lookup, text: node.name }),
        h("span", { class: "node-oid", text: node.oid }),
        node.module ? h("span", { class: "node-module", text: node.module }) : null,
        h("span", { class: "node-kind kind-" + U.kindSlug(node.kind), text: node.kind || "node" })
      );
      frag.appendChild(row);
    }
    els.tree.appendChild(frag);
    applySelection();
  }

  function exitSearch() {
    if (!state.searchMode) return;
    state.searchMode = false;
    state.searchQuery = "";
    state.searchResults = [];
    els.treeCount.textContent = treeCountText();
    renderTree(state.tree);
  }

  function applySelection() {
    const lookup = state.selectedLookup;
    els.tree.querySelectorAll(".selected").forEach((n) => n.classList.remove("selected"));
    if (!lookup) return;
    els.tree.querySelectorAll(".tree-node, .search-result").forEach((n) => {
      if (n.dataset.lookup === lookup) n.classList.add("selected");
    });
  }

  function resetDetails() {
    state.selectedLookup = null;
    els.details.innerHTML = "";
    els.details.appendChild(
      h("p", { class: "empty" }, "Select a node in the tree or search results to see its details.")
    );
    applySelection();
  }

  async function showDetails(key) {
    if (!key) return;
    try {
      const node = await invoke("get_node_details", { key });
      if (!node) {
        state.selectedLookup = null;
        els.details.innerHTML = "";
        els.details.appendChild(h("p", { class: "empty" }, "Node not found: " + key));
        return;
      }
      state.selectedLookup = node.oid || node.name;
      renderDetails(node);
      applySelection();
    } catch (err) {
      U.setStatus(String(err), "error");
    }
  }

  function kvRow(label, value) {
    if (value == null || value === "") return null;
    return [h("dt", { text: label }), h("dd", { text: String(value) })];
  }

  function renderDetails(node) {
    const body = h("div", { class: "detail-body" });
    body.appendChild(h("div", { class: "detail-title", text: node.name }));

    const oidRow = h(
      "div",
      { class: "detail-oid-row" },
      h("span", { class: "mono", text: node.oid || "(unresolved)" }),
      node.oid
        ? h(
            "button",
            {
              class: "copy-mini",
              title: "Copy OID",
              on: { click: () => U.copyText(node.oid, "Copied OID " + node.oid) },
            },
            "Copy OID"
          )
        : null
    );
    body.appendChild(oidRow);

    const tags = h("div", { class: "detail-tags" });
    if (node.kind) tags.appendChild(h("span", { class: "chip accent", text: node.kind }));
    if (node.module) tags.appendChild(h("span", { class: "chip", text: node.module }));
    if (node.unresolved) tags.appendChild(h("span", { class: "chip danger", text: "UNRESOLVED" }));
    if (tags.childNodes.length) body.appendChild(tags);

    const actions = h("div", { class: "detail-actions" });
    const oidForQuery = node.oid || node.name;
    actions.appendChild(
      h(
        "button",
        {
          title: "Fill SNMP GET with this OID",
          on: { click: () => App.snmp && App.snmp.prefill && App.snmp.prefill("get", oidForQuery) },
        },
        "GET"
      )
    );
    actions.appendChild(
      h(
        "button",
        {
          title: "Fill SNMP GETNEXT with this OID",
          on: { click: () => App.snmp && App.snmp.prefill && App.snmp.prefill("getnext", oidForQuery) },
        },
        "GETNEXT"
      )
    );
    actions.appendChild(
      h(
        "button",
        {
          title: "Fill SNMP WALK with this OID",
          on: { click: () => App.snmp && App.snmp.prefill && App.snmp.prefill("walk", oidForQuery) },
        },
        "WALK"
      )
    );
    actions.appendChild(
      h(
        "button",
        { class: "ghost-sm", title: "Copy node name", on: { click: () => U.copyText(node.name, "Copied name") } },
        "Copy name"
      )
    );
    body.appendChild(actions);

    if (node.unresolved) {
      body.appendChild(
        h(
          "div",
          { class: "unresolved-note" },
          "This node could not be resolved to a numeric OID. Import the module that defines its parent, or check the parent reference."
        )
      );
    }

    const dl = h("dl", { class: "kv" });
    const rows = [
      kvRow("Kind", node.kind),
      kvRow("Module", node.module),
      kvRow("Parent", node.parent),
      kvRow("Sub-ID", node.subid),
      kvRow("Syntax", node.syntax),
      kvRow("Access", node.access),
      kvRow("Status", node.status),
      kvRow("Units", node.units),
      kvRow("Index", node.index),
      kvRow("Augments", node.augments),
      kvRow("Defval", node.defval),
      kvRow("Objects", node.objects),
      kvRow("Aliases", node.aliases && node.aliases.length ? node.aliases.join(", ") : ""),
    ];
    for (const pair of rows) {
      if (!pair) continue;
      dl.appendChild(pair[0]);
      dl.appendChild(pair[1]);
    }
    if (dl.childNodes.length) body.appendChild(dl);

    if (node.reference) {
      body.appendChild(
        h("div", { class: "detail-section" }, h("h3", { text: "Reference" }), h("div", { text: node.reference }))
      );
    }
    body.appendChild(
      h(
        "div",
        { class: "detail-section" },
        h("h3", { text: "Description" }),
        h("div", { text: node.description || "-", style: "white-space: pre-wrap; word-break: break-word;" })
      )
    );

    els.details.innerHTML = "";
    els.details.appendChild(body);
    els.details.scrollTop = 0;
  }

  function focusSearch() {
    if (!els.searchBox) return;
    els.searchBox.focus();
    els.searchBox.select();
  }

  App.mib = {
    init,
    focusSearch,
    refreshFromBackend,
    showDetails,
    loadPaths,
    loadSampleMib,
  };
})();

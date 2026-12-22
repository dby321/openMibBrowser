// SNMP Query view: target configuration, GET/GETNEXT/GETBULK/WALK/SET and result export.
(function () {
  const App = window.App;
  const { invoke } = App.api;
  const { h, el } = App;
  const U = App.utils;

  const PREF_KEYS = [
    "version",
    "host",
    "port",
    "community",
    "timeoutMs",
    "retries",
    "username",
    "securityLevel",
    "authProtocol",
    "privProtocol",
    "contextName",
    "contextEngineId",
  ];

  const VALUE_TYPES = [
    "string",
    "integer",
    "hex",
    "oid",
    "ipaddress",
    "counter32",
    "gauge32",
    "timeticks",
    "counter64",
    "opaque",
    "null",
  ];

  const OPS = ["get", "getnext", "getbulk", "walk", "set"];

  const state = {
    config: defaultConfig(),
    operation: "get",
    running: false,
    cancelling: false,
    lastResponse: null,
    lastOp: "get",
    setRows: [],
  };

  let els = {};
  let fieldMap = [];

  function defaultConfig() {
    return {
      version: "v2c",
      host: "127.0.0.1",
      port: 161,
      community: "public",
      timeoutMs: 3000,
      retries: 1,
      username: "",
      securityLevel: "noAuthNoPriv",
      authProtocol: "SHA1",
      authPassword: "",
      privProtocol: "AES128",
      privPassword: "",
      contextName: "",
      contextEngineId: "",
    };
  }

  function init() {
    els = {
      version: el("snmpVersion"),
      host: el("snmpHost"),
      port: el("snmpPort"),
      community: el("snmpCommunity"),
      communityField: el("communityField"),
      v3Fields: el("v3Fields"),
      username: el("snmpUsername"),
      secLevel: el("snmpSecLevel"),
      authFields: el("authFields"),
      authProto: el("snmpAuthProto"),
      authPass: el("snmpAuthPass"),
      privFields: el("privFields"),
      privProto: el("snmpPrivProto"),
      privPass: el("snmpPrivPass"),
      context: el("snmpContext"),
      contextEngine: el("snmpContextEngine"),
      timeout: el("snmpTimeout"),
      retries: el("snmpRetries"),
      v3Hint: el("snmpV3Hint"),
      opTabs: Array.from(document.querySelectorAll(".op-tab")),
      oidBlock: el("queryOidBlock"),
      walkBlock: el("queryWalkBlock"),
      bulkRow: el("queryBulkRow"),
      setBlock: el("querySetBlock"),
      oidsLabel: el("oidsLabel"),
      oids: el("snmpOids"),
      walkRoot: el("walkRoot"),
      nonRepeaters: el("bulkNonRepeaters"),
      maxRepetitions: el("bulkMaxRepetitions"),
      setRows: el("setRows"),
      addSetRowBtn: el("addSetRowBtn"),
      runBtn: el("snmpRunBtn"),
      cancelBtn: el("snmpCancelBtn"),
      runningHint: el("snmpRunningHint"),
      configSummary: el("snmpConfigSummary"),
      result: el("snmpResult"),
      resultCount: el("resultCount"),
      resultMeta: el("resultMeta"),
      exportJsonBtn: el("exportJsonBtn"),
      copyJsonBtn: el("copyJsonBtn"),
      exportCsvBtn: el("exportCsvBtn"),
      copyCsvBtn: el("copyCsvBtn"),
      connStat: el("connStat"),
    };

    fieldMap = [
      [els.version, "version"],
      [els.host, "host"],
      [els.port, "port"],
      [els.community, "community"],
      [els.username, "username"],
      [els.secLevel, "securityLevel"],
      [els.authProto, "authProtocol"],
      [els.authPass, "authPassword"],
      [els.privProto, "privProtocol"],
      [els.privPass, "privPassword"],
      [els.context, "contextName"],
      [els.contextEngine, "contextEngineId"],
      [els.timeout, "timeoutMs"],
      [els.retries, "retries"],
    ];

    loadPrefs();
    fillInputs();

    for (const [input, key] of fieldMap) {
      if (!input) continue;
      const evt = input.tagName === "SELECT" ? "change" : "input";
      input.addEventListener(evt, () => {
        let value = input.value;
        if (key === "port") value = parseInt(value, 10) || 0;
        if (key === "timeoutMs") value = parseInt(value, 10) || 0;
        if (key === "retries") value = parseInt(value, 10) || 0;
        state.config[key] = value;
        if (key === "version" || key === "securityLevel") updateVisibility();
        if (key === "authProtocol" || key === "privProtocol") updateVisibility();
        persistPrefs();
        updateConfigSummary();
      });
    }

    els.opTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        if (state.running) return;
        setOperation(tab.dataset.op);
      });
    });

    els.addSetRowBtn.addEventListener("click", () => {
      state.setRows.push({ oid: "", valueType: "string", value: "" });
      renderSetRows();
      const inputs = els.setRows.querySelectorAll(".set-oid");
      if (inputs.length) inputs[inputs.length - 1].focus();
    });

    els.runBtn.addEventListener("click", run);
    els.cancelBtn.addEventListener("click", cancelWalk);
    els.exportJsonBtn.addEventListener("click", exportJson);
    els.copyJsonBtn.addEventListener("click", copyJson);
    els.exportCsvBtn.addEventListener("click", exportCsv);
    els.copyCsvBtn.addEventListener("click", copyCsv);

    setOperation("get");
    updateVisibility();
    updateConfigSummary();
  }

  function loadPrefs() {
    const saved = App.store.get("snmpPrefs", {});
    if (saved && typeof saved === "object") {
      for (const key of PREF_KEYS) {
        if (saved[key] !== undefined && saved[key] !== null) state.config[key] = saved[key];
      }
    }
    if (!OPS.includes(String(state.config.version))) state.config.version = "v2c";
  }

  function persistPrefs() {
    const out = {};
    for (const key of PREF_KEYS) out[key] = state.config[key];
    App.store.set("snmpPrefs", out);
  }

  function fillInputs() {
    const c = state.config;
    els.version.value = c.version;
    els.host.value = c.host;
    els.port.value = c.port;
    els.community.value = c.community;
    els.username.value = c.username;
    els.secLevel.value = c.securityLevel;
    els.authProto.value = c.authProtocol;
    els.authPass.value = c.authPassword;
    els.privProto.value = c.privProtocol;
    els.privPass.value = c.privPassword;
    els.context.value = c.contextName;
    els.contextEngine.value = c.contextEngineId;
    els.timeout.value = c.timeoutMs;
    els.retries.value = c.retries;
  }

  function updateVisibility() {
    const c = state.config;
    const isV3 = c.version === "v3";
    els.communityField.hidden = isV3;
    els.v3Fields.hidden = !isV3;
    els.authFields.hidden = c.securityLevel === "noAuthNoPriv";
    els.privFields.hidden = c.securityLevel !== "authPriv";
    els.v3Hint.hidden = !(
      isV3 &&
      c.privProtocol === "AES256" &&
      (c.authProtocol === "MD5" || c.authProtocol === "SHA1")
    );
  }

  function updateConfigSummary() {
    const c = state.config;
    const versionLabel = c.version === "v1" ? "v1" : c.version === "v3" ? "v3" : "v2c";
    const endpoint = (c.host || "?").trim() + ":" + (c.port || 161);
    if (els.configSummary) els.configSummary.textContent = versionLabel + " · " + endpoint;
    if (els.connStat) els.connStat.textContent = versionLabel + " " + endpoint;
  }

  function setOperation(op) {
    if (!OPS.includes(op)) op = "get";
    state.operation = op;
    els.opTabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.op === op));
    const isWalk = op === "walk";
    const isSet = op === "set";
    const isBulk = op === "getbulk";
    els.oidBlock.hidden = isWalk || isSet;
    els.walkBlock.hidden = !isWalk;
    els.setBlock.hidden = !isSet;
    els.bulkRow.hidden = !isBulk;
    els.oidsLabel.textContent = isBulk
      ? "OIDs or node names (one per line; first N are non-repeaters)"
      : "OIDs or node names (one per line)";
    els.runBtn.textContent = state.running ? "Running…" : "Run " + op.toUpperCase();
    if (isSet && !state.setRows.length) {
      state.setRows.push({ oid: "", valueType: "string", value: "" });
    }
    if (isSet) renderSetRows();
  }

  function renderSetRows() {
    els.setRows.innerHTML = "";
    state.setRows.forEach((row, index) => {
      const oidInput = h("input", {
        type: "text",
        class: "set-oid",
        placeholder: "OID or node name",
        spellcheck: "false",
        value: row.oid,
      });
      oidInput.addEventListener("input", () => {
        state.setRows[index].oid = oidInput.value;
      });
      const typeSelect = h("select", { class: "set-type", title: "Value type" });
      for (const t of VALUE_TYPES) {
        const opt = h("option", { value: t, text: t });
        if (t === row.valueType) opt.selected = true;
        typeSelect.appendChild(opt);
      }
      typeSelect.addEventListener("change", () => {
        state.setRows[index].valueType = typeSelect.value;
        valueInput.disabled = typeSelect.value === "null";
        if (typeSelect.value !== "null") valueInput.focus();
      });
      const valueInput = h("input", {
        type: "text",
        class: "set-value",
        placeholder: row.valueType === "hex" ? "Hex bytes" : "Value",
        spellcheck: "false",
        value: row.value,
      });
      valueInput.disabled = row.valueType === "null";
      valueInput.addEventListener("input", () => {
        state.setRows[index].value = valueInput.value;
      });
      const remove = h(
        "button",
        {
          class: "set-remove",
          type: "button",
          title: "Remove row",
          "aria-label": "Remove SET row",
          on: {
            click: () => {
              state.setRows.splice(index, 1);
              if (!state.setRows.length) state.setRows.push({ oid: "", valueType: "string", value: "" });
              renderSetRows();
            },
          },
        },
        "×"
      );
      els.setRows.appendChild(h("div", { class: "set-row" }, oidInput, typeSelect, valueInput, remove));
    });
  }

  function parseOidLines(text) {
    return String(text || "")
      .split(/[\r\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function currentConfig() {
    const c = state.config;
    const port = parseInt(c.port, 10);
    const timeoutMs = parseInt(c.timeoutMs, 10);
    const retries = parseInt(c.retries, 10);
    return {
      version: c.version || "v2c",
      host: String(c.host || "").trim(),
      port: Number.isFinite(port) && port > 0 ? port : 161,
      community: c.community || "",
      timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 3000,
      retries: Number.isFinite(retries) && retries >= 0 ? retries : 0,
      username: c.username || "",
      securityLevel: c.securityLevel || "noAuthNoPriv",
      authProtocol: c.authProtocol || "SHA1",
      authPassword: c.authPassword || "",
      privProtocol: c.privProtocol || "AES128",
      privPassword: c.privPassword || "",
      contextName: c.contextName || "",
      contextEngineId: c.contextEngineId || "",
    };
  }

  function setRunning(running) {
    state.running = running;
    els.runBtn.disabled = running;
    els.runBtn.textContent = running ? "Running…" : "Run " + state.operation.toUpperCase();
    els.runningHint.hidden = !running;
    els.opTabs.forEach((tab) => (tab.disabled = running));
    const isWalk = state.operation === "walk";
    els.cancelBtn.hidden = !(running && isWalk);
    els.cancelBtn.disabled = false;
    els.cancelBtn.textContent = "Cancel walk";
  }

  async function cancelWalk() {
    if (state.cancelling) return;
    state.cancelling = true;
    els.cancelBtn.disabled = true;
    els.cancelBtn.textContent = "Cancelling…";
    try {
      await invoke("snmp_walk_cancel");
      U.setStatus("Cancelling walk…", "info");
    } catch (err) {
      U.setStatus(String(err), "error");
    } finally {
      state.cancelling = false;
    }
  }

  async function run() {
    if (state.running) return;
    const config = currentConfig();
    const op = state.operation;
    if (!config.host) {
      U.setStatus("Enter a target host first.", "error");
      els.host.focus();
      return;
    }
    if (config.port < 1 || config.port > 65535) {
      U.setStatus("Port must be between 1 and 65535.", "error");
      els.port.focus();
      return;
    }

    let call;
    try {
      if (op === "get" || op === "getnext" || op === "getbulk") {
        const oids = parseOidLines(els.oids.value);
        if (!oids.length) {
          U.setStatus("Enter at least one OID or node name.", "error");
          els.oids.focus();
          return;
        }
        if (op === "getbulk") {
          const nr = Math.max(0, parseInt(els.nonRepeaters.value, 10) || 0);
          const mr = Math.max(1, parseInt(els.maxRepetitions.value, 10) || 20);
          call = () =>
            invoke("snmp_get_bulk", {
              config,
              oids,
              nonRepeaters: nr,
              maxRepetitions: mr,
            });
        } else {
          call = () => invoke(op === "get" ? "snmp_get" : "snmp_get_next", { config, oids });
        }
      } else if (op === "walk") {
        const root = els.walkRoot.value.trim();
        if (!root) {
          U.setStatus("Enter a walk root OID or node name.", "error");
          els.walkRoot.focus();
          return;
        }
        call = () => invoke("snmp_walk", { config, root });
      } else if (op === "set") {
        const rows = state.setRows
          .map((r) => ({ oid: String(r.oid || "").trim(), valueType: r.valueType || "string", value: String(r.value || "") }))
          .filter((r) => r.oid || r.value);
        if (!rows.length) {
          U.setStatus("Add at least one SET row with an OID and value.", "error");
          return;
        }
        const missing = rows.find((r) => !r.oid);
        if (missing) {
          U.setStatus("Every SET row needs an OID or node name.", "error");
          return;
        }
        call = () => invoke("snmp_set", { config, varbinds: rows });
      } else {
        return;
      }
    } catch (err) {
      U.setStatus(String(err), "error");
      return;
    }

    setRunning(true);
    U.setStatus(op.toUpperCase() + " " + config.host + ":" + config.port + "…", "info");
    try {
      const res = await call();
      state.lastResponse = res;
      state.lastOp = op;
      renderResult(res, op);
      let msg = op.toUpperCase() + " returned " + res.varbinds.length + " varbind(s) in " + res.elapsedMs + " ms";
      if (res.notice) msg += " · " + res.notice;
      U.setStatus(msg, res.notice ? "info" : "success");
    } catch (err) {
      state.lastResponse = null;
      state.lastOp = op;
      renderError(String(err));
      U.setStatus(String(err), "error");
    } finally {
      setRunning(false);
    }
  }

  function metaText(res, op) {
    return (
      op.toUpperCase() +
      " · " +
      res.endpoint +
      " · " +
      res.version +
      " · " +
      res.elapsedMs +
      " ms"
    );
  }

  function renderError(message) {
    els.resultCount.textContent = "";
    els.resultMeta.textContent = "";
    els.exportJsonBtn.disabled = true;
    els.copyJsonBtn.disabled = true;
    els.exportCsvBtn.disabled = true;
    els.copyCsvBtn.disabled = true;
    els.result.innerHTML = "";
    els.result.appendChild(h("div", { class: "error-banner", text: message }));
  }

  function renderResult(res, op) {
    const varbinds = res.varbinds || [];
    els.resultCount.textContent = "(" + varbinds.length + ")";
    els.resultMeta.textContent = metaText(res, op);
    els.resultMeta.title = metaText(res, op);
    els.exportJsonBtn.disabled = !varbinds.length;
    els.copyJsonBtn.disabled = !varbinds.length;
    els.exportCsvBtn.disabled = !varbinds.length;
    els.copyCsvBtn.disabled = !varbinds.length;
    els.result.innerHTML = "";

    const banner = h(
      "div",
      { class: "result-banner" },
      h("span", { class: "pill", text: op.toUpperCase() }),
      h("span", { class: "pill", text: res.endpoint }),
      h("span", { class: "pill", text: res.version }),
      h("span", { class: "pill", text: res.elapsedMs + " ms" }),
      h("span", { text: varbinds.length + " varbind" + (varbinds.length === 1 ? "" : "s") })
    );
    els.result.appendChild(banner);
    if (res.notice) {
      els.result.appendChild(h("div", { class: "result-notice", text: res.notice }));
    }
    if (!varbinds.length) {
      els.result.appendChild(h("p", { class: "empty" }, "The agent returned no varbinds."));
      return;
    }

    const thead = h(
      "thead",
      null,
      h(
        "tr",
        null,
        h("th", { text: "#" }),
        h("th", { text: "OID" }),
        h("th", { text: "Name" }),
        h("th", { text: "Module" }),
        h("th", { text: "Type" }),
        h("th", { text: "Value" }),
        h("th", { text: "" })
      )
    );
    const tbody = h("tbody", null);
    varbinds.forEach((vb, i) => {
      const copyBtn = h(
        "button",
        {
          class: "copy-mini",
          title: "Copy value",
          on: { click: () => U.copyText(vb.value, "Copied value") },
        },
        "Copy"
      );
      const row = h(
        "tr",
        null,
        h("td", { class: "col-index", text: String(i + 1) }),
        h("td", { class: "col-oid", text: vb.oid }),
        h("td", { class: "col-name", text: vb.name || "-" }),
        h("td", { class: "col-type", text: vb.module || "-" }),
        h("td", { class: "col-type", text: vb.valueType || "-" }),
        h("td", { class: "value-cell", text: vb.value == null ? "" : String(vb.value) }),
        h("td", { class: "col-copy" }, copyBtn)
      );
      tbody.appendChild(row);
    });
    els.result.appendChild(h("table", { class: "data-table" }, thead, tbody));
  }

  function jsonContent(res) {
    const payload = {
      operation: state.lastOp,
      endpoint: res.endpoint,
      version: res.version,
      elapsedMs: res.elapsedMs,
      notice: res.notice,
      exportedAt: new Date().toISOString(),
      varbinds: res.varbinds || [],
    };
    return JSON.stringify(payload, null, 2);
  }

  async function exportJson() {
    const res = state.lastResponse;
    if (!res) return;
    const name = "snmp-" + state.lastOp + "-" + U.timestampForFile() + ".json";
    await U.saveFile(name, jsonContent(res));
  }

  async function copyJson() {
    const res = state.lastResponse;
    if (!res || !(res.varbinds || []).length) return;
    await U.copyText(jsonContent(res), "Copied JSON to clipboard");
  }

  function csvContent(res) {
    const header = ["index", "oid", "name", "module", "type", "value"];
    const lines = [header.join(",")];
    (res.varbinds || []).forEach((vb, i) => {
      lines.push(
        [
          i + 1,
          U.csvEscape(vb.oid),
          U.csvEscape(vb.name),
          U.csvEscape(vb.module),
          U.csvEscape(vb.valueType),
          U.csvEscape(vb.value),
        ].join(",")
      );
    });
    return lines.join("\r\n") + "\r\n";
  }

  async function exportCsv() {
    const res = state.lastResponse;
    if (!res) return;
    const name = "snmp-" + state.lastOp + "-" + U.timestampForFile() + ".csv";
    await U.saveFile(name, csvContent(res));
  }

  async function copyCsv() {
    const res = state.lastResponse;
    if (!res || !(res.varbinds || []).length) return;
    await U.copyText(csvContent(res), "Copied CSV to clipboard");
  }

  function prefill(op, oid) {
    if (!OPS.includes(op) || !oid) return;
    if (op === "walk") {
      els.walkRoot.value = oid;
    } else if (op === "set") {
      state.setRows = [{ oid, valueType: "string", value: "" }];
    } else {
      els.oids.value = oid;
    }
    setOperation(op);
    if (App.showView) App.showView("snmp");
    U.setStatus("Ready to run " + op.toUpperCase() + " on " + oid, "info");
    setTimeout(() => {
      if (state.running) return;
      if (op === "walk") els.walkRoot.focus();
      else if (op === "set") els.setRows.querySelector(".set-oid")?.focus();
      else els.oids.focus();
    }, 0);
  }

  App.snmp = { init, prefill, run, getConfig: () => currentConfig() };
})();

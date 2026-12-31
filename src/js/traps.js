// Trap Receiver view: listener configuration, live SNMP trap events and inspection.
(function () {
  const App = window.App;
  const { invoke } = App.api;
  const { h, el } = App;
  const U = App.utils;

  const PREF_KEYS = [
    "bindHost",
    "port",
    "v3Username",
    "v3SecurityLevel",
    "v3AuthProtocol",
    "v3PrivProtocol",
  ];

  const state = {
    config: defaultConfig(),
    status: { running: false, bind: "", port: 0, count: 0, error: null },
    events: [],
    selectedId: null,
    follow: true,
    flashId: null,
    filter: "",
    busy: false,
  };

  let els = {};

  function defaultConfig() {
    return {
      bindHost: "0.0.0.0",
      port: 162,
      community: "",
      v3Username: "",
      v3SecurityLevel: "noAuthNoPriv",
      v3AuthProtocol: "SHA1",
      v3AuthPassword: "",
      v3PrivProtocol: "AES128",
      v3PrivPassword: "",
    };
  }

  function init() {
    els = {
      bindHost: el("trapBindHost"),
      port: el("trapPort"),
      community: el("trapCommunity"),
      v3User: el("trapV3User"),
      v3Level: el("trapV3Level"),
      v3AuthFields: el("trapV3AuthFields"),
      v3AuthProto: el("trapV3AuthProto"),
      v3AuthPass: el("trapV3AuthPass"),
      v3PrivFields: el("trapV3PrivFields"),
      v3PrivProto: el("trapV3PrivProto"),
      v3PrivPass: el("trapV3PrivPass"),
      startBtn: el("trapStartBtn"),
      stopBtn: el("trapStopBtn"),
      statusDot: el("trapStatusDot"),
      statusTitle: el("trapStatusTitle"),
      statusDetail: el("trapStatusDetail"),
      error: el("trapError"),
      filter: el("trapFilter"),
      exportBtn: el("exportTrapsBtn"),
      exportCsvBtn: el("exportTrapsCsvBtn"),
      copyJsonBtn: el("copyTrapsJsonBtn"),
      copyCsvBtn: el("copyTrapsCsvBtn"),
      clearBtn: el("clearTrapsBtn"),
      list: el("trapList"),
      count: el("trapCount"),
      detail: el("trapDetail"),
      detailActions: el("trapDetailActions"),
      tabBadge: el("trapBadge"),
    };

    loadPrefs();
    fillInputs();
    updateV3Visibility();

    const fields = [
      [els.bindHost, "bindHost", "string"],
      [els.port, "port", "number"],
      [els.community, "community", "string"],
      [els.v3User, "v3Username", "string"],
      [els.v3Level, "v3SecurityLevel", "string"],
      [els.v3AuthProto, "v3AuthProtocol", "string"],
      [els.v3AuthPass, "v3AuthPassword", "string"],
      [els.v3PrivProto, "v3PrivProtocol", "string"],
      [els.v3PrivPass, "v3PrivPassword", "string"],
    ];
    for (const [input, key, type] of fields) {
      const evt = input.tagName === "SELECT" ? "change" : "input";
      input.addEventListener(evt, () => {
        state.config[key] = type === "number" ? parseInt(input.value, 10) || 0 : input.value;
        if (key === "v3SecurityLevel") updateV3Visibility();
        persistPrefs();
      });
    }

    els.startBtn.addEventListener("click", startListener);
    els.stopBtn.addEventListener("click", stopListener);
    els.clearBtn.addEventListener("click", clearEvents);
    els.exportBtn.addEventListener("click", exportEvents);
    els.exportCsvBtn.addEventListener("click", exportEventsCsv);
    els.copyJsonBtn.addEventListener("click", copyEventsJson);
    els.copyCsvBtn.addEventListener("click", copyEventsCsv);
    els.filter.addEventListener("input", () => {
      state.filter = els.filter.value.trim().toLowerCase();
      renderList();
    });

    App.api.listen("trap-received", onTrapReceived);
    App.api.listen("trap-status", (status) => {
      if (status && typeof status === "object") updateStatus(status);
    });

    bootstrapState();
  }

  function loadPrefs() {
    const saved = App.store.get("trapPrefs", {});
    if (saved && typeof saved === "object") {
      for (const key of PREF_KEYS) {
        if (saved[key] !== undefined && saved[key] !== null) state.config[key] = saved[key];
      }
    }
  }

  function persistPrefs() {
    const out = {};
    for (const key of PREF_KEYS) out[key] = state.config[key];
    App.store.set("trapPrefs", out);
  }

  function fillInputs() {
    const c = state.config;
    els.bindHost.value = c.bindHost;
    els.port.value = c.port;
    els.community.value = c.community;
    els.v3User.value = c.v3Username;
    els.v3Level.value = c.v3SecurityLevel;
    els.v3AuthProto.value = c.v3AuthProtocol;
    els.v3AuthPass.value = c.v3AuthPassword;
    els.v3PrivProto.value = c.v3PrivProtocol;
    els.v3PrivPass.value = c.v3PrivPassword;
  }

  function updateV3Visibility() {
    const level = els.v3Level.value;
    els.v3AuthFields.hidden = level === "noAuthNoPriv";
    els.v3PrivFields.hidden = level !== "authPriv";
  }

  function currentConfig() {
    const c = state.config;
    const port = parseInt(c.port, 10);
    return {
      bindHost: String(c.bindHost || "0.0.0.0").trim() || "0.0.0.0",
      port: Number.isFinite(port) && port > 0 ? port : 162,
      community: c.community || "",
      v3Username: c.v3Username || "",
      v3SecurityLevel: c.v3SecurityLevel || "noAuthNoPriv",
      v3AuthProtocol: c.v3AuthProtocol || "SHA1",
      v3AuthPassword: c.v3AuthPassword || "",
      v3PrivProtocol: c.v3PrivProtocol || "AES128",
      v3PrivPassword: c.v3PrivPassword || "",
    };
  }

  async function bootstrapState() {
    try {
      const [status, events] = await Promise.all([
        invoke("get_trap_status"),
        invoke("get_traps"),
      ]);
      updateStatus(status || {});
      state.events = Array.isArray(events) ? events : [];
      if (state.events.length) {
        state.follow = true;
        state.selectedId = state.events[state.events.length - 1].id;
      }
      renderAll();
    } catch (err) {
      // Keep the view usable even if initial state cannot be read.
      renderAll();
      U.setStatus(String(err), "error");
    }
  }

  function updateStatus(status) {
    state.status = Object.assign({ running: false, bind: "", port: 0, count: 0, error: null }, status || {});
    const running = !!state.status.running;
    els.statusDot.classList.toggle("running", running);
    els.statusTitle.textContent = running ? "Listening" : "Stopped";
    if (running) {
      const endpoint = (state.status.bind || state.config.bindHost || "0.0.0.0") + ":" + (state.status.port || state.config.port);
      els.statusDetail.textContent = endpoint + " · " + state.events.length + " trap" + (state.events.length === 1 ? "" : "s") + " received";
    } else {
      els.statusDetail.textContent = "Not listening";
    }
    els.startBtn.hidden = running;
    els.stopBtn.hidden = !running;
    if (running) {
      els.error.hidden = true;
      els.error.textContent = "";
    } else if (state.status.error) {
      els.error.hidden = false;
      els.error.textContent = state.status.error;
    }
  }

  async function startListener() {
    if (state.busy) return;
    const config = currentConfig();
    if (config.port < 1 || config.port > 65535) {
      els.error.hidden = false;
      els.error.textContent = "Port must be between 1 and 65535.";
      return;
    }
    state.busy = true;
    els.startBtn.disabled = true;
    els.startBtn.textContent = "Starting…";
    els.error.hidden = true;
    try {
      const status = await invoke("start_trap_listener", { config });
      updateStatus(status);
      U.setStatus("Trap listener started on " + (status.bind || config.bindHost) + ":" + (status.port || config.port), "success");
    } catch (err) {
      els.error.hidden = false;
      els.error.textContent = String(err);
      U.setStatus(String(err), "error");
      try {
        updateStatus(await invoke("get_trap_status"));
      } catch {
        updateStatus({ running: false });
      }
    } finally {
      state.busy = false;
      els.startBtn.disabled = false;
      els.startBtn.textContent = "Start listener";
    }
  }

  async function stopListener() {
    if (state.busy) return;
    state.busy = true;
    els.stopBtn.disabled = true;
    try {
      const status = await invoke("stop_trap_listener");
      updateStatus(status);
      U.setStatus("Trap listener stopped", "info");
    } catch (err) {
      els.error.hidden = false;
      els.error.textContent = String(err);
      U.setStatus(String(err), "error");
    } finally {
      state.busy = false;
      els.stopBtn.disabled = false;
    }
  }

  function onTrapReceived(event) {
    if (!event || typeof event !== "object") return;
    if (state.events.some((e) => e.id === event.id)) return;
    const wasEmpty = state.events.length === 0;
    state.events.push(event);
    if (state.events.length > 5000) state.events.splice(0, state.events.length - 5000);
    state.flashId = event.id;
    if (state.follow || wasEmpty || state.selectedId == null) {
      state.selectedId = event.id;
    }
    updateStatus(state.status);
    renderAll();
    setTimeout(() => {
      if (state.flashId === event.id) {
        state.flashId = null;
        const node = els.list.querySelector('[data-event-id="' + event.id + '"]');
        if (node) node.classList.remove("flash");
      }
    }, 1300);
    const label = event.trapName || event.category || event.trapOid || (event.warning ? "rejected/raw packet" : "trap");
    U.setStatus("Trap received: " + label + " from " + event.source, "success");
  }

  function eventMatches(ev, query) {
    if (!query) return true;
    const fields = [ev.trapName, ev.trapOid, ev.category, ev.source, ev.version, ev.community, ev.warning];
    if (fields.some((f) => f && String(f).toLowerCase().includes(query))) return true;
    return (ev.varbinds || []).some((vb) =>
      [vb.oid, vb.name, vb.value, vb.valueType].some((f) => f && String(f).toLowerCase().includes(query))
    );
  }

  function renderAll() {
    renderList();
    renderDetail();
    updateBadge();
    updateStatus(state.status);
  }

  function updateBadge() {
    const n = state.events.length;
    if (!els.tabBadge) return;
    els.tabBadge.hidden = n === 0;
    els.tabBadge.textContent = n > 99 ? "99+" : String(n);
  }

  function renderList() {
    const events = state.events;
    const filtered = events.filter((ev) => eventMatches(ev, state.filter));
    els.count.textContent = state.filter ? "(" + filtered.length + " of " + events.length + ")" : "(" + events.length + ")";
    els.exportBtn.disabled = !events.length;
    els.exportCsvBtn.disabled = !events.length;
    els.copyJsonBtn.disabled = !events.length;
    els.copyCsvBtn.disabled = !events.length;
    els.clearBtn.disabled = !events.length;
    els.list.innerHTML = "";
    if (!events.length) {
      els.list.appendChild(
        h("p", { class: "empty" }, "No traps received yet. Configure the listener and click \"Start listener\"; incoming SNMPv1/v2c/v3 traps will appear here.")
      );
      return;
    }
    if (!filtered.length) {
      els.list.appendChild(h("p", { class: "empty" }, "No traps match the filter."));
      return;
    }
    const frag = document.createDocumentFragment();
    for (let i = filtered.length - 1; i >= 0; i--) {
      const ev = filtered[i];
      const isSelected = ev.id === state.selectedId;
      const name = ev.trapName || ev.trapOid || "(unknown trap)";
      const item = h(
        "div",
        {
          class: "trap-item" + (isSelected ? " selected" : "") + (ev.id === state.flashId ? " flash" : ""),
          "data-event-id": String(ev.id),
          on: { click: () => selectEvent(ev.id) },
        },
        h(
          "div",
          { class: "trap-item-top" },
          h("span", { class: "trap-item-name", title: name, text: name }),
          ev.category ? h("span", { class: "chip accent", text: ev.category }) : null,
          h("span", { class: "chip version", text: ev.version || "v?" })
        ),
        h(
          "div",
          { class: "trap-item-meta" },
          h("span", { class: "mono", text: U.formatTime(ev.receivedAt) }),
          h("span", { text: "·" }),
          h("span", { text: ev.source || "-" }),
          h("span", { text: "·" }),
          h("span", {
            text:
              (ev.varbinds ? ev.varbinds.length : 0) +
              " varbind" +
              (ev.varbinds && ev.varbinds.length === 1 ? "" : "s"),
          }),
          ev.warning ? h("span", { class: "chip warn", text: "warning" }) : null
        ),
        h("div", { class: "trap-item-oid", title: ev.trapOid || "", text: ev.trapOid || "No trap OID" })
      );
      frag.appendChild(item);
    }
    els.list.appendChild(frag);
  }

  function selectEvent(id) {
    state.selectedId = id;
    const newest = state.events.length ? state.events[state.events.length - 1].id : null;
    state.follow = id === newest;
    renderList();
    renderDetail();
  }

  function selectedEvent() {
    if (state.selectedId == null) return null;
    return state.events.find((e) => e.id === state.selectedId) || null;
  }

  function renderDetail() {
    els.detailActions.innerHTML = "";
    const ev = selectedEvent();
    if (!ev) {
      els.detail.innerHTML = "";
      els.detail.appendChild(h("p", { class: "empty" }, "Select a trap to inspect its details and varbinds."));
      return;
    }

    els.detailActions.appendChild(
      h(
        "button",
        {
          class: "ghost-sm",
          title: "Copy trap as JSON",
          on: { click: () => U.copyText(JSON.stringify(ev, null, 2), "Copied trap JSON") },
        },
        "Copy JSON"
      )
    );
    els.detailActions.appendChild(
      h(
        "button",
        {
          class: "ghost-sm",
          title: "Copy this trap as CSV",
          on: { click: () => U.copyText(eventsToCsv([ev]), "Copied trap CSV") },
        },
        "Copy CSV"
      )
    );
    if (ev.trapOid) {
      els.detailActions.appendChild(
        h(
          "button",
          {
            class: "ghost-sm",
            title: "Copy trap OID",
            on: { click: () => U.copyText(ev.trapOid, "Copied OID " + ev.trapOid) },
          },
          "Copy OID"
        )
      );
    }

    const body = h("div", { class: "trap-detail-body" });
    body.appendChild(h("div", { class: "trap-detail-title", text: ev.trapName || ev.trapOid || "(unknown trap)" }));

    const tags = h("div", { class: "detail-tags" });
    if (ev.category) tags.appendChild(h("span", { class: "chip accent", text: ev.category }));
    if (ev.version) tags.appendChild(h("span", { class: "chip version", text: ev.version }));
    tags.appendChild(h("span", { class: "chip", text: "Trap #" + ev.id }));
    body.appendChild(tags);

    if (ev.warning) {
      body.appendChild(h("div", { class: "unresolved-note", text: ev.warning }));
    }

    const dl = h("dl", { class: "kv" });
    const rows = [
      ["Received", U.formatDateTime(ev.receivedAt)],
      ["Source", ev.source || "-"],
      ["Version", ev.version || "-"],
      ["Community", ev.community || "-"],
      ["Category", ev.category || "-"],
      ["Uptime", ev.uptime || "-"],
      ["Trap OID", ev.trapOid || "-"],
      ["Trap name", ev.trapName || "-"],
    ];
    for (const [label, value] of rows) {
      dl.appendChild(h("dt", { text: label }));
      dl.appendChild(
        h("dd", {
          class: label === "Trap OID" || label === "Source" || label === "Trap name" ? "mono" : "",
          text: value,
        })
      );
    }
    body.appendChild(dl);

    const varbinds = ev.varbinds || [];
    const section = h("div", { class: "detail-section" });
    section.appendChild(h("h3", { text: "VarBinds (" + varbinds.length + ")" }));
    if (!varbinds.length) {
      section.appendChild(h("p", { class: "muted small" }, "This trap contains no varbinds."));
    } else {
      const thead = h(
        "thead",
        null,
        h("tr", null, h("th", { text: "#" }), h("th", { text: "OID" }), h("th", { text: "Name" }), h("th", { text: "Type" }), h("th", { text: "Value" }), h("th", { text: "" }))
      );
      const tbody = h("tbody", null);
      varbinds.forEach((vb, i) => {
        tbody.appendChild(
          h(
            "tr",
            null,
            h("td", { class: "col-index", text: String(i + 1) }),
            h("td", { class: "col-oid", text: vb.oid }),
            h("td", { class: "col-name", title: vb.module ? "Module: " + vb.module : "", text: vb.name || "-" }),
            h("td", { class: "col-type", text: vb.valueType || "-" }),
            h("td", { class: "value-cell", text: vb.value == null ? "" : String(vb.value) }),
            h(
              "td",
              { class: "col-copy" },
              h(
                "button",
                {
                  class: "copy-mini",
                  title: "Copy value",
                  on: { click: () => U.copyText(vb.value, "Copied value") },
                },
                "Copy"
              )
            )
          )
        );
      });
      section.appendChild(h("table", { class: "data-table" }, thead, tbody));
    }
    body.appendChild(section);

    if (ev.rawHex) {
      const rawSection = h("div", { class: "detail-section" });
      rawSection.appendChild(
        h(
          "div",
          { class: "detail-section-head" },
          h("h3", { text: "Raw packet (hex)" }),
          h(
            "button",
            {
              class: "copy-mini",
              title: "Copy raw packet hex",
              on: { click: () => U.copyText(ev.rawHex, "Copied raw hex") },
            },
            "Copy"
          )
        )
      );
      rawSection.appendChild(h("pre", { class: "trap-raw", text: ev.rawHex }));
      body.appendChild(rawSection);
    }

    els.detail.innerHTML = "";
    els.detail.appendChild(body);
    els.detail.scrollTop = 0;
  }

  async function clearEvents() {
    if (!state.events.length) return;
    if (!window.confirm("Clear all " + state.events.length + " received trap(s)?")) return;
    try {
      await invoke("clear_traps");
      state.events = [];
      state.selectedId = null;
      state.follow = true;
      state.flashId = null;
      renderAll();
      U.setStatus("Cleared received traps", "success");
    } catch (err) {
      U.setStatus(String(err), "error");
    }
  }

  function trapsPayload(events) {
    return {
      exportedAt: new Date().toISOString(),
      count: events.length,
      events,
    };
  }

  const CSV_COLUMNS = [
    "id",
    "receivedAt",
    "source",
    "version",
    "community",
    "trapOid",
    "trapName",
    "category",
    "uptime",
    "warning",
    "varbindCount",
    "varbinds",
    "rawHex",
  ];

  function eventCsvRow(ev) {
    const varbinds = (ev.varbinds || []).map((vb) => ({
      oid: vb.oid || "",
      name: vb.name || "",
      type: vb.valueType || "",
      value: vb.value == null ? "" : String(vb.value),
    }));
    const receivedAt = ev.receivedAt ? new Date(ev.receivedAt).toISOString() : "";
    return [
      ev.id,
      receivedAt,
      ev.source || "",
      ev.version || "",
      ev.community || "",
      ev.trapOid || "",
      ev.trapName || "",
      ev.category || "",
      ev.uptime || "",
      ev.warning || "",
      varbinds.length,
      JSON.stringify(varbinds),
      ev.rawHex || "",
    ]
      .map((v) => U.csvEscape(v))
      .join(",");
  }

  function eventsToCsv(events) {
    const lines = [CSV_COLUMNS.join(",")];
    for (const ev of events) lines.push(eventCsvRow(ev));
    return lines.join("\r\n");
  }

  async function exportEvents() {
    if (!state.events.length) return;
    const name = "snmp-traps-" + U.timestampForFile() + ".json";
    await U.saveFile(name, JSON.stringify(trapsPayload(state.events), null, 2));
  }

  async function exportEventsCsv() {
    if (!state.events.length) return;
    const name = "snmp-traps-" + U.timestampForFile() + ".csv";
    await U.saveFile(name, eventsToCsv(state.events));
  }

  async function copyEventsJson() {
    if (!state.events.length) return;
    await U.copyText(
      JSON.stringify(trapsPayload(state.events), null, 2),
      "Copied " + state.events.length + " trap(s) as JSON"
    );
  }

  async function copyEventsCsv() {
    if (!state.events.length) return;
    await U.copyText(
      eventsToCsv(state.events),
      "Copied " + state.events.length + " trap(s) as CSV"
    );
  }

  function onShow() {
    // Refresh from backend when switching to the view, in case events arrived while hidden.
    invoke("get_traps")
      .then((events) => {
        if (!Array.isArray(events)) return;
        state.events = events;
        renderAll();
      })
      .catch(() => {});
    invoke("get_trap_status")
      .then((status) => {
        if (status) updateStatus(status);
      })
      .catch(() => {});
  }

  App.traps = { init, onShow };
})();

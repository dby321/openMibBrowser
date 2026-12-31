// Plugin center: openTypora-style registry, marketplace and built-in SNMP tools.
(function () {
  const App = window.App;
  const { h, el } = App;
  const U = App.utils;

  const ICONS = {
    puzzle:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M19.4 7.85c-.05.32.06.65.29.88l1.57 1.57c.47.47.7 1.09.7 1.7s-.23 1.23-.7 1.7l-1.61 1.61a.98.98 0 0 1-.84.28c-.47-.07-.8-.48-.97-.93a2.5 2.5 0 1 0-3.21 3.21c.45.17.86.5.93.97a.98.98 0 0 1-.28.84l-1.61 1.61a2.4 2.4 0 0 1-1.7.7 2.4 2.4 0 0 1-1.71-.7l-1.57-1.57a1.03 1.03 0 0 0-.88-.29c-.49.07-.84.5-1.02.97a2.5 2.5 0 1 1-3.23-3.24c.46-.18.89-.53.96-1.02a1.03 1.03 0 0 0-.29-.88L2 11.99a2.4 2.4 0 0 1-.7-1.7c0-.62.24-1.24.7-1.7L3.53 7.1c.24-.24.58-.35.92-.3.51.08.87.53 1.07 1.01a2.5 2.5 0 1 0 3.26-3.26c-.48-.2-.93-.56-1.01-1.07-.05-.34.06-.68.3-.92L9.6 1.03A2.4 2.4 0 0 1 11.3.32c.62 0 1.23.24 1.7.7l1.57 1.57c.23.23.56.34.88.29.49-.07.84-.5 1.02-.97a2.5 2.5 0 1 1 3.24 3.24c-.47.18-.9.53-.97 1.02Z"/></svg>',
    palette:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a10 10 0 1 0 0 20 2 2 0 0 0 2-2c0-.6-.2-1-.4-1.4-.3-.4-.6-.9-.6-1.6a3 3 0 0 1 3-3h2a4 4 0 0 0 4-4c0-4.4-4.5-8-10-8Z"/><circle cx="8.5" cy="7.5" r=".9" fill="currentColor" stroke="none"/><circle cx="13.5" cy="6.5" r=".9" fill="currentColor" stroke="none"/><circle cx="17.5" cy="10.5" r=".9" fill="currentColor" stroke="none"/><circle cx="6.5" cy="12.5" r=".9" fill="currentColor" stroke="none"/></svg>',
    quiz:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-.9.7-1.5 1.2-1.5 2.5"/><circle cx="12" cy="17.2" r=".8" fill="currentColor" stroke="none"/></svg>',
    key:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="3.5"/><path d="m10 13 8.5-8.5M14.5 8.5l2 2M17.5 5.5l2 2"/></svg>',
    network:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.2"/><circle cx="5" cy="18.5" r="2.2"/><circle cx="19" cy="18.5" r="2.2"/><path d="M12 7.2v4.3m0 0-5.7 5.1M12 11.5l5.7 5.1"/><circle cx="12" cy="11.5" r="1.2" fill="currentColor" stroke="none"/></svg>',
    checklist:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.2 6 1.4 1.4L7 5M3.2 12l1.4 1.4L7 11M3.2 18l1.4 1.4L7 17"/></svg>',
    code:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 4l-3 16"/></svg>',
    search:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m15.8 15.8 4.7 4.7"/></svg>',
    back:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 5.5-6.5 6.5 6.5 6.5"/></svg>',
    copy:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="8.5" y="8.5" width="11" height="11" rx="2.2"/><path d="M5 15.5V5.8A1.8 1.8 0 0 1 6.8 4h9.7"/></svg>',
    refresh:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6.1"/><path d="M20 4v7h-7"/></svg>',
    check:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.2 4.2L19 6.8"/></svg>',
  };

  function iconMarkup(name) {
    return ICONS[name] || ICONS.puzzle;
  }

  function iconBox(name, className) {
    const span = document.createElement("span");
    span.className = className || "p-icon";
    span.innerHTML = iconMarkup(name);
    return span;
  }

  // ------------------------------------------------------------- definitions

  function defineChecklist() {
    return [
      { id: "c1", text: "确认设备已禁用默认 community（public / private）", done: false },
      { id: "c2", text: "SNMPv3 使用 authPriv（SHA-256/512 + AES-128/256）并配置独立强口令", done: false },
      { id: "c3", text: "监控账号仅授予只读 VACM 视图，写操作使用独立账号", done: false },
      { id: "c4", text: "仅允许 NMS 管理网段访问 UDP 161/162（ACL / 防火墙 / 管理 VLAN）", done: false },
      { id: "c5", text: "关闭不必要的 SET 能力；确需 SET 时验证 RowStatus 与回滚", done: false },
      { id: "c6", text: "核查 sysDescr / sysLocation 不泄露敏感信息", done: false },
      { id: "c7", text: "关注 snmpInBadCommunityNames、usmStatsWrongDigests 等异常计数", done: false },
      { id: "c8", text: "关键事件使用 Inform（v3 authPriv）并配置 Trap 限速与去重", done: false },
    ];
  }

  // --------------------------------------------------------------- passphrase

  function randomInt(max) {
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      const buf = new Uint32Array(1);
      const limit = Math.floor(4294967296 / max) * max;
      let value;
      do {
        window.crypto.getRandomValues(buf);
        value = buf[0];
      } while (value >= limit);
      return value % max;
    }
    return Math.floor(Math.random() * max);
  }

  function shuffleChars(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function makePassphrase(length, useSymbols) {
    const groups = [
      "abcdefghijkmnopqrstuvwxyz",
      "ABCDEFGHJKLMNPQRSTUVWXYZ",
      "23456789",
    ];
    if (useSymbols) groups.push("!@#$%^&*-_=+?:.");
    const all = groups.join("");
    const chars = [];
    groups.forEach((group) => chars.push(group[randomInt(group.length)]));
    while (chars.length < length) {
      chars.push(all[randomInt(all.length)]);
    }
    return shuffleChars(chars).slice(0, length).join("");
  }

  function renderPassphraseStage(container, notify) {
    const wrap = document.createElement("div");
    wrap.className = "plug-wrap";

    const hero = document.createElement("div");
    hero.className = "plug-hero";
    hero.appendChild(iconBox("key", "plug-hero-icon"));
    const heroCopy = document.createElement("div");
    heroCopy.appendChild(h("h3", null, "SNMPv3 口令生成"));
    heroCopy.appendChild(
      h(
        "p",
        null,
        "使用系统安全随机源为 authPriv 生成两条不同的高强度口令：认证口令用于 HMAC，加密口令用于 DES/AES。建议至少 8 字节，生产环境推荐 16 字节以上。"
      )
    );
    hero.appendChild(heroCopy);
    wrap.appendChild(hero);

    const controls = document.createElement("div");
    controls.className = "plug-controls";
    const lenLabel = document.createElement("label");
    lenLabel.className = "plug-range";
    const lenText = h("span", { class: "field-label" }, "口令长度：20");
    const range = document.createElement("input");
    range.type = "range";
    range.min = "12";
    range.max = "32";
    range.value = "20";
    lenLabel.append(lenText, range);
    const symLabel = document.createElement("label");
    symLabel.className = "check-inline";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = true;
    symLabel.append(checkbox, " 包含符号");
    controls.append(lenLabel, symLabel);
    wrap.appendChild(controls);

    const cards = document.createElement("div");
    cards.className = "pass-cards";
    const authCard = buildPassCard("认证口令 Auth", "用于 Auth protocol / HMAC");
    const privCard = buildPassCard("加密口令 Priv", "用于 Priv protocol / AES");
    cards.append(authCard.card, privCard.card);
    wrap.appendChild(cards);

    function buildPassCard(label, hint) {
      const card = document.createElement("div");
      card.className = "pass-card";
      const head = document.createElement("div");
      head.className = "pass-card-head";
      const title = document.createElement("div");
      title.appendChild(h("strong", null, label));
      title.appendChild(h("small", null, hint));
      const copyBtn = h("button", { type: "button", class: "ghost-sm pass-copy" }, "复制");
      head.append(title, copyBtn);
      const value = h("code", { class: "pass-value" }, "—");
      card.append(head, value);
      return { card, value, copyBtn };
    }

    function regenerate() {
      const length = parseInt(range.value, 10) || 20;
      const useSymbols = checkbox.checked;
      let auth = makePassphrase(length, useSymbols);
      let priv = makePassphrase(length, useSymbols);
      let guard = 0;
      while (priv === auth && guard < 5) {
        priv = makePassphrase(length, useSymbols);
        guard += 1;
      }
      authCard.value.textContent = auth;
      privCard.value.textContent = priv;
    }

    const actions = document.createElement("div");
    actions.className = "plug-actions";
    const regenBtn = h("button", { type: "button", class: "primary" }, "重新生成");
    regenBtn.appendChild(iconBox("refresh", "p-inline-icon"));
    actions.appendChild(regenBtn);
    const refBtn = h("button", { type: "button", class: "ghost-sm" }, "查看密钥本地化知识点 →");
    actions.appendChild(refBtn);
    wrap.appendChild(actions);

    range.addEventListener("input", () => {
      lenText.textContent = "口令长度：" + range.value;
      regenerate();
    });
    checkbox.addEventListener("change", regenerate);
    regenBtn.addEventListener("click", regenerate);
    authCard.copyBtn.addEventListener("click", () => U.copyText(authCard.value.textContent, "已复制认证口令"));
    privCard.copyBtn.addEventListener("click", () => U.copyText(privCard.value.textContent, "已复制加密口令"));
    refBtn.addEventListener("click", () => {
      closeAndFocus("v3-usm-crypto");
    });

    const note = h("div", { class: "k-note info" });
    note.appendChild(h("strong", null, "提示"));
    note.appendChild(
      h(
        "span",
        null,
        "认证口令与加密口令分开保存，不要复用；AES-256 需搭配 SHA-256 或 SHA-512 认证，详见 SNMPv3 密钥本地化条目。"
      )
    );
    wrap.appendChild(note);

    regenerate();
    container.appendChild(wrap);
  }

  // ------------------------------------------------------------------- subnet

  function ipToInt(parts) {
    return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  }

  function intToIp(num) {
    return [num >>> 24, (num >>> 16) & 255, (num >>> 8) & 255, num & 255].join(".");
  }

  function parseIp(value) {
    const parts = String(value).trim().split(".");
    if (parts.length !== 4) return null;
    const nums = [];
    for (let i = 0; i < 4; i++) {
      const part = parts[i].trim();
      if (!/^[0-9]{1,3}$/.test(part)) return null;
      const n = parseInt(part, 10);
      if (n < 0 || n > 255) return null;
      nums.push(n);
    }
    return nums;
  }

  function maskToPrefix(value) {
    const parts = parseIp(value);
    if (!parts) return null;
    let prefix = 0;
    let seenZero = false;
    for (let i = 0; i < 4; i++) {
      const n = parts[i];
      for (let bit = 7; bit >= 0; bit--) {
        const on = (n & (1 << bit)) !== 0;
        if (on) {
          if (seenZero) return null;
          prefix += 1;
        } else {
          seenZero = true;
        }
      }
    }
    return prefix;
  }

  function parseTarget(text) {
    const raw = String(text || "").trim();
    if (!raw) return { error: "请输入 IPv4 地址，例如 192.168.1.10/24" };
    const slash = raw.indexOf("/");
    let ipPart;
    let prefixPart;
    if (slash >= 0) {
      ipPart = raw.slice(0, slash).trim();
      prefixPart = raw.slice(slash + 1).trim();
    } else {
      const pieces = raw.split(/\s+/).filter(Boolean);
      ipPart = pieces[0] || "";
      prefixPart = pieces.length > 1 ? pieces[1] : "24";
    }
    const ip = parseIp(ipPart);
    if (!ip) return { error: "IPv4 地址格式不正确，应为 a.b.c.d" };
    let prefix;
    if (prefixPart.indexOf(".") >= 0) {
      prefix = maskToPrefix(prefixPart);
      if (prefix === null) return { error: "子网掩码不合法（需为连续 1 后接连续 0）" };
    } else {
      if (!/^[0-9]{1,2}$/.test(prefixPart)) return { error: "前缀长度应为 0–32" };
      prefix = parseInt(prefixPart, 10);
      if (prefix < 0 || prefix > 32) return { error: "前缀长度应为 0–32" };
    }
    const ipNum = ipToInt(ip);
    const mask = prefix === 0 ? 0 : (4294967295 << (32 - prefix)) >>> 0;
    const wildcard = (~mask) >>> 0;
    const network = (ipNum & mask) >>> 0;
    const broadcast = (network | wildcard) >>> 0;
    let hostCount;
    let first;
    let last;
    if (prefix === 32) {
      hostCount = 1;
      first = network;
      last = network;
    } else if (prefix === 31) {
      hostCount = 2;
      first = network;
      last = broadcast;
    } else {
      hostCount = Math.pow(2, 32 - prefix) - 2;
      first = (network + 1) >>> 0;
      last = (broadcast - 1) >>> 0;
    }
    return {
      ip: ipPart,
      ipNum,
      prefix,
      mask: intToIp(mask),
      wildcard: intToIp(wildcard),
      network: intToIp(network),
      broadcast: intToIp(broadcast),
      first: intToIp(first),
      last: intToIp(last),
      hostCount,
      scope: describeScope(ipNum),
    };
  }

  function inPrefix(ipNum, netStr, prefix) {
    const netIp = ipToInt(parseIp(netStr));
    const mask = prefix === 0 ? 0 : (4294967295 << (32 - prefix)) >>> 0;
    return ((ipNum & mask) >>> 0) === ((netIp & mask) >>> 0);
  }

  function describeScope(ipNum) {
    if (inPrefix(ipNum, "10.0.0.0", 8)) return "私有地址（RFC 1918）";
    if (inPrefix(ipNum, "172.16.0.0", 12)) return "私有地址（RFC 1918）";
    if (inPrefix(ipNum, "192.168.0.0", 16)) return "私有地址（RFC 1918）";
    if (inPrefix(ipNum, "127.0.0.0", 8)) return "环回地址";
    if (inPrefix(ipNum, "169.254.0.0", 16)) return "链路本地地址";
    if (inPrefix(ipNum, "100.64.0.0", 10)) return "共享地址空间（CGNAT）";
    if (inPrefix(ipNum, "224.0.0.0", 4)) return "组播地址";
    if (inPrefix(ipNum, "240.0.0.0", 4)) return "保留地址";
    return "公网地址";
  }

  function renderSubnetStage(container) {
    const wrap = document.createElement("div");
    wrap.className = "plug-wrap";

    const hero = document.createElement("div");
    hero.className = "plug-hero";
    hero.appendChild(iconBox("network", "plug-hero-icon"));
    const heroCopy = document.createElement("div");
    heroCopy.appendChild(h("h3", null, "IPv4 子网计算"));
    heroCopy.appendChild(
      h(
        "p",
        null,
        "输入 IPv4 地址和前缀长度（或点分子网掩码），计算网络地址、广播地址、可用主机范围与通配符掩码，适合规划 SNMP ACL / 管理网段。"
      )
    );
    hero.appendChild(heroCopy);
    wrap.appendChild(hero);

    const fieldRow = document.createElement("div");
    fieldRow.className = "plug-field-row";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "plug-input";
    input.spellcheck = false;
    input.value = "192.168.1.10/24";
    input.placeholder = "例如 192.168.1.10/24 或 10.0.0.8 255.255.255.0";
    input.setAttribute("aria-label", "IPv4 地址与前缀");
    const copyAllBtn = h("button", { type: "button", class: "ghost-sm" }, "复制结果");
    fieldRow.append(input, copyAllBtn);
    wrap.appendChild(fieldRow);

    const errorBox = h("div", { class: "plug-error", hidden: true });
    wrap.appendChild(errorBox);

    const resultWrap = document.createElement("div");
    resultWrap.className = "plug-result-grid";
    wrap.appendChild(resultWrap);

    const hint = h("p", { class: "hint" }, "点击任意结果值即可复制；支持前缀 0–32，/31 与 /32 按点对点与单主机处理。");
    wrap.appendChild(hint);

    let lastSummary = "";

    function render() {
      const res = parseTarget(input.value);
      if (res.error) {
        errorBox.hidden = false;
        errorBox.textContent = res.error;
        resultWrap.hidden = true;
        resultWrap.textContent = "";
        lastSummary = "";
        return;
      }
      errorBox.hidden = true;
      resultWrap.hidden = false;
      const rows = [
        ["输入地址", res.ip],
        ["CIDR", res.ip + "/" + res.prefix],
        ["子网掩码", res.mask],
        ["通配符掩码（反掩码）", res.wildcard],
        ["网络地址", res.network],
        ["广播地址", res.broadcast],
        ["可用主机范围", res.first + " — " + res.last],
        ["可用主机数", String(res.hostCount)],
        ["地址类型", res.scope],
      ];
      resultWrap.textContent = "";
      rows.forEach((pair) => {
        const cell = document.createElement("div");
        cell.className = "plug-result-cell";
        cell.appendChild(h("span", { class: "plug-label" }, pair[0]));
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "plug-value";
        btn.title = "点击复制";
        btn.textContent = pair[1];
        btn.addEventListener("click", () => U.copyText(pair[1], "已复制：" + pair[0]));
        cell.appendChild(btn);
        resultWrap.appendChild(cell);
      });
      lastSummary = rows.map((r) => r[0] + ": " + r[1]).join(" | ");
    }

    input.addEventListener("input", render);
    copyAllBtn.addEventListener("click", () => {
      if (lastSummary) U.copyText(lastSummary, "已复制子网计算结果");
    });

    render();
    container.appendChild(wrap);
  }

  // ---------------------------------------------------------------- checklist

  function loadChecklist() {
    const saved = App.store.get("pluginChecklist", null);
    if (Array.isArray(saved) && saved.every((x) => x && typeof x.text === "string")) {
      return saved.map((x) => ({ id: x.id || "c" + Math.random().toString(36).slice(2), text: x.text, done: !!x.done }));
    }
    return defineChecklist();
  }

  function saveChecklist(items) {
    App.store.set("pluginChecklist", items);
  }

  function renderChecklistStage(container) {
    let items = loadChecklist();

    const wrap = document.createElement("div");
    wrap.className = "plug-wrap";

    const hero = document.createElement("div");
    hero.className = "plug-hero";
    hero.appendChild(iconBox("checklist", "plug-hero-icon"));
    const heroCopy = document.createElement("div");
    heroCopy.appendChild(h("h3", null, "SNMP 巡检清单"));
    heroCopy.appendChild(
      h("p", null, "把常用 SNMP 安全基线与巡检项变成待办，勾选状态和自定义条目保存在本机，随时回来继续。")
    );
    hero.appendChild(heroCopy);
    wrap.appendChild(hero);

    const progressHead = document.createElement("div");
    progressHead.className = "check-progress-head";
    const progressText = h("strong", null, "已完成 0 / 0");
    const resetBtn = h("button", { type: "button", class: "ghost-sm" }, "恢复默认清单");
    progressHead.append(progressText, resetBtn);
    const progressBar = document.createElement("div");
    progressBar.className = "quiz-progress check-progress";
    const progressFill = h("i");
    progressBar.appendChild(progressFill);
    wrap.append(progressHead, progressBar);

    const list = document.createElement("div");
    list.className = "check-list";
    wrap.appendChild(list);

    const addRow = document.createElement("div");
    addRow.className = "plug-field-row check-add-row";
    const addInput = document.createElement("input");
    addInput.type = "text";
    addInput.className = "plug-input";
    addInput.placeholder = "添加自定义巡检项…";
    addInput.setAttribute("aria-label", "添加自定义巡检项");
    const addBtn = h("button", { type: "button", class: "primary" }, "添加");
    addRow.append(addInput, addBtn);
    wrap.appendChild(addRow);

    const hint = h("p", { class: "hint" }, "清单保存在本机浏览器存储中；更换设备或清理数据会丢失。");
    wrap.appendChild(hint);

    function refresh() {
      const done = items.filter((x) => x.done).length;
      progressText.textContent = "已完成 " + done + " / " + items.length;
      progressFill.style.width = (items.length ? Math.round((done / items.length) * 100) : 0) + "%";
      list.textContent = "";
      if (!items.length) {
        const empty = h("div", { class: "plug-empty" }, "清单为空，添加一条巡检项或恢复默认清单。");
        list.appendChild(empty);
        return;
      }
      items.forEach((item) => {
        const row = document.createElement("div");
        row.className = "check-item" + (item.done ? " done" : "");
        const label = document.createElement("label");
        label.className = "check-item-label";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = item.done;
        checkbox.addEventListener("change", () => {
          item.done = checkbox.checked;
          saveChecklist(items);
          refresh();
        });
        const span = document.createElement("span");
        span.textContent = item.text;
        label.append(checkbox, span);
        const del = h("button", { type: "button", class: "icon-btn sm check-del", title: "删除该项", "aria-label": "删除该项" }, "×");
        del.addEventListener("click", () => {
          items = items.filter((x) => x.id !== item.id);
          saveChecklist(items);
          refresh();
        });
        row.append(label, del);
        list.appendChild(row);
      });
    }

    function addItem() {
      const text = addInput.value.trim();
      if (!text) return;
      items.unshift({ id: "u" + Date.now() + Math.floor(Math.random() * 1000), text, done: false });
      saveChecklist(items);
      addInput.value = "";
      refresh();
      addInput.focus();
    }

    addBtn.addEventListener("click", addItem);
    addInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        addItem();
      }
    });
    resetBtn.addEventListener("click", () => {
      if (!window.confirm || window.confirm("恢复默认巡检清单？自定义项将被移除。")) {
        items = defineChecklist();
        saveChecklist(items);
        refresh();
      }
    });

    refresh();
    container.appendChild(wrap);
  }

  // ---------------------------------------------------------------- quiz launcher

  function renderQuizStage(container) {
    const stats = App.quiz && App.quiz.getStats ? App.quiz.getStats() : {};
    const total = App.quiz && App.quiz.getCount ? App.quiz.getCount() : (App.quizData ? App.quizData.questions.length : 0);
    const wrap = document.createElement("div");
    wrap.className = "plug-wrap";

    const hero = document.createElement("div");
    hero.className = "plug-hero";
    hero.appendChild(iconBox("quiz", "plug-hero-icon"));
    const heroCopy = document.createElement("div");
    heroCopy.appendChild(h("h3", null, "SNMP 知识小测验"));
    heroCopy.appendChild(
      h(
        "p",
        null,
        "从 SNMP Guide 的 " + total + " 个知识点中随机抽题，支持按范围与题量组卷；答完即时显示解析，并可跳转回对应知识点。"
      )
    );
    hero.appendChild(heroCopy);
    wrap.appendChild(hero);

    const panel = document.createElement("div");
    panel.className = "plug-panel";
    const grid = document.createElement("div");
    grid.className = "plug-info-grid";
    const info = [
      ["题库数量", total + " 题"],
      ["分类覆盖", "基础与报文、OID·MIB·BER、SNMPv3 安全、Trap 与速查"],
      ["累计测验", (stats.attempts || 0) + " 次"],
      ["历史最佳", typeof stats.bestPct === "number" ? stats.bestPct + "%（" + stats.bestCorrect + "/" + stats.bestTotal + "）" : "尚无记录"],
    ];
    info.forEach((pair) => {
      const cell = document.createElement("div");
      cell.className = "plug-info-cell";
      cell.appendChild(h("span", { class: "plug-label" }, pair[0]));
      cell.appendChild(h("strong", null, pair[1]));
      grid.appendChild(cell);
    });
    panel.appendChild(grid);
    const start = h("button", { type: "button", class: "primary quick-start" }, "打开小测验");
    start.addEventListener("click", () => {
      if (App.ui && App.ui.closeModal) App.ui.closeModal("pluginModal");
      setTimeout(() => {
        if (App.quiz) App.quiz.open();
      }, 40);
    });
    panel.appendChild(start);
    wrap.appendChild(panel);

    const note = h("div", { class: "k-note info" });
    note.appendChild(h("strong", null, "提示"));
    note.appendChild(h("span", null, "也可以直接从 SNMP Guide 侧边栏的「知识小测验」进入；测验进度只在当前会话内保留。"));
    wrap.appendChild(note);

    container.appendChild(wrap);
  }

  // ------------------------------------------------------------- registry

  const PLUGINS = [
    {
      id: "quiz",
      name: "SNMP 知识测验",
      version: "1.0.0",
      author: "openMibBrowser 官方",
      category: "学习",
      tags: ["quiz", "测验", "题库", "SNMP"],
      description: "按知识点范围随机组卷，即时解析、成绩统计与错题回顾，并可跳回 SNMP Guide 对应条目。",
      icon: "quiz",
      permissions: ["localStorage"],
      render: renderQuizStage,
    },
    {
      id: "passphrase",
      name: "SNMPv3 口令生成",
      version: "1.0.0",
      author: "openMibBrowser 官方",
      category: "安全",
      tags: ["SNMPv3", "口令", "password", "authPriv", "随机"],
      description: "使用系统安全随机源生成两条不同的认证/加密口令，支持长度与符号选项、一键复制。",
      icon: "key",
      permissions: ["none"],
      render: renderPassphraseStage,
    },
    {
      id: "subnet",
      name: "IPv4 子网计算",
      version: "1.0.0",
      author: "openMibBrowser 官方",
      category: "网络",
      tags: ["子网", "CIDR", "掩码", "ACL", "IPv4"],
      description: "输入 IPv4 地址与前缀/掩码，计算网络地址、广播地址、主机范围、通配符掩码与地址类型。",
      icon: "network",
      permissions: ["none"],
      render: renderSubnetStage,
    },
    {
      id: "checklist",
      name: "SNMP 巡检清单",
      version: "1.0.0",
      author: "openMibBrowser 官方",
      category: "效率",
      tags: ["todo", "巡检", "清单", "加固", "VACM"],
      description: "内置 SNMP 安全与巡检待办，支持勾选进度、自定义条目与本机持久化保存。",
      icon: "checklist",
      permissions: ["localStorage"],
      render: renderChecklistStage,
    },
    {
      id: "trap-codegen",
      name: "Trap 多语言编码",
      version: "1.0.0",
      author: "openMibBrowser 官方",
      category: "开发",
      tags: ["Trap", "BER", "Python", "Java", "Go", "C#", "Node.js", "PHP", "模拟器"],
      description: "生成 Java / Python / Go / C# / Node.js / PHP 的 SNMP Trap 接收端（NMS）与发送端（对端模拟）编码逻辑，参数可调，支持复制与下载。",
      icon: "code",
      permissions: ["none"],
      render: (container, notify) => App.codegen.renderTrap(container, notify),
    },
    {
      id: "subtree-codegen",
      name: "SUBTREE 多语言编码",
      version: "1.0.0",
      author: "openMibBrowser 官方",
      category: "开发",
      tags: ["SUBTREE", "GetBulk", "GetNext", "BER", "OID", "Agent", "模拟器"],
      description: "生成主流后端语言的 SUBTREE 遍历客户端（GetBulk / GetNext）与 Agent 子树响应模拟器，包含 OID 字典序比较、endOfMibView 与 BER 编解码。",
      icon: "code",
      permissions: ["none"],
      render: (container, notify) => App.codegen.renderSubtree(container, notify),
    },
  ];

  const state = {
    enabled: {},
    activeId: null,
    query: "",
    category: "全部",
  };

  let els = {};

  function loadEnabled() {
    const saved = App.store.get("pluginsEnabled", {});
    state.enabled = saved && typeof saved === "object" ? saved : {};
  }

  function saveEnabled() {
    App.store.set("pluginsEnabled", state.enabled);
  }

  function isEnabled(id) {
    return state.enabled[id] === true;
  }

  function installedCount() {
    return PLUGINS.filter((p) => isEnabled(p.id)).length;
  }

  function closeAndFocus(entryId) {
    if (App.ui && App.ui.closeModal) App.ui.closeModal("pluginModal");
    setTimeout(() => {
      if (App.knowledge && App.knowledge.focusEntry) App.knowledge.focusEntry(entryId);
    }, 40);
  }

  // -------------------------------------------------------------- marketplace

  function updateHeader() {
    const active = state.activeId ? PLUGINS.find((p) => p.id === state.activeId) : null;
    if (els.back) els.back.hidden = !active;
    if (els.title) els.title.textContent = active ? active.name : "插件中心";
    if (els.sub) {
      els.sub.textContent = active
        ? "v" + active.version + " · " + active.author + " · " + active.category
        : "通过插件扩展 openMibBrowser · 已安装 " + installedCount() + " / " + PLUGINS.length;
    }
    if (els.headIcon) els.headIcon.innerHTML = iconMarkup(active ? active.icon : "puzzle");
  }

  function renderMarket() {
    const tokens = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = PLUGINS.filter((p) => {
      if (state.category !== "全部" && p.category !== state.category) return false;
      if (!tokens.length) return true;
      const hay = [p.name, p.description, p.category, p.author].concat(p.tags).join(" ").toLowerCase();
      return tokens.every((term) => hay.indexOf(term) >= 0);
    });

    updateHeader();
    els.market.hidden = false;
    els.stage.hidden = true;
    els.stage.textContent = "";

    const categorySelect = els.category;
    if (categorySelect) {
      const cats = ["全部"].concat(Array.from(new Set(PLUGINS.map((p) => p.category))));
      categorySelect.textContent = "";
      cats.forEach((cat) => {
        const opt = document.createElement("option");
        opt.value = cat;
        opt.textContent = cat;
        categorySelect.appendChild(opt);
      });
      categorySelect.value = cats.includes(state.category) ? state.category : "全部";
    }

    els.list.textContent = "";
    if (!filtered.length) {
      const empty = h("div", { class: "plug-empty market-empty" }, "没有找到匹配的插件，试试搜索「测验」「口令」「子网」「编码」或「清单」。");
      els.list.appendChild(empty);
      return;
    }

    const grid = document.createElement("div");
    grid.className = "plugin-grid";
    filtered.forEach((plugin) => {
      const enabled = isEnabled(plugin.id);
      const card = document.createElement("article");
      card.className = "pcard" + (enabled ? " installed" : "");

      const head = document.createElement("div");
      head.className = "pcard-head";
      const iconWrap = iconBox(plugin.icon, "pcard-icon");
      const titleWrap = document.createElement("div");
      titleWrap.className = "pcard-title";
      const nameLine = document.createElement("div");
      nameLine.className = "pcard-name-line";
      nameLine.appendChild(h("h3", null, plugin.name));
      nameLine.appendChild(h("span", { class: "pcard-version" }, "v" + plugin.version));
      titleWrap.appendChild(nameLine);
      titleWrap.appendChild(h("p", { class: "pcard-meta" }, plugin.category + " · " + plugin.author));
      head.append(iconWrap, titleWrap);
      if (enabled) {
        head.appendChild(h("span", { class: "pcard-installed" }, "已安装"));
      }
      card.appendChild(head);

      card.appendChild(h("p", { class: "pcard-desc" }, plugin.description));

      const tags = document.createElement("div");
      tags.className = "pcard-tags";
      plugin.tags.slice(0, 4).forEach((tag) => tags.appendChild(h("span", { class: "pcard-tag" }, "#" + tag)));
      card.appendChild(tags);

      const actions = document.createElement("div");
      actions.className = "pcard-actions";
      if (enabled) {
        const disable = h("button", { type: "button", class: "ghost-sm danger-ghost" }, "停用");
        disable.setAttribute("data-plugin-action", "disable");
        disable.setAttribute("data-plugin-id", plugin.id);
        const openBtn = h("button", { type: "button", class: "primary" }, "打开");
        openBtn.setAttribute("data-plugin-action", "open");
        openBtn.setAttribute("data-plugin-id", plugin.id);
        actions.append(disable, openBtn);
      } else {
        const enable = h("button", { type: "button", class: "primary" }, "安装并启用");
        enable.setAttribute("data-plugin-action", "enable");
        enable.setAttribute("data-plugin-id", plugin.id);
        actions.appendChild(enable);
      }
      card.appendChild(actions);
      grid.appendChild(card);
    });
    els.list.appendChild(grid);
  }

  function renderStage(plugin) {
    updateHeader();
    els.market.hidden = true;
    els.stage.hidden = false;
    els.stage.textContent = "";
    els.stage.scrollTop = 0;
    try {
      plugin.render(els.stage, U.setStatus);
    } catch (err) {
      els.stage.appendChild(h("div", { class: "plug-error" }, "插件加载失败：" + String(err)));
    }
  }

  function openPluginStage(plugin) {
    state.activeId = plugin.id;
    renderStage(plugin);
  }

  function backToMarket() {
    state.activeId = null;
    renderMarket();
  }

  function openMarket() {
    state.activeId = null;
    state.query = "";
    state.category = "全部";
    if (els.search) els.search.value = "";
    if (App.ui && App.ui.openModal) App.ui.openModal("pluginModal");
    else if (els.modal) els.modal.hidden = false;
    renderMarket();
  }

  function init() {
    loadEnabled();
    els = {
      modal: el("pluginModal"),
      market: el("pluginMarket"),
      stage: el("pluginStage"),
      list: el("pluginList"),
      search: el("pluginSearch"),
      category: el("pluginCategory"),
      back: el("pluginBackBtn"),
      headIcon: el("pluginHeadIcon"),
      title: el("pluginModalTitle"),
      sub: el("pluginModalSub"),
      headerBtn: el("pluginBtn"),
    };

    if (els.headerBtn) els.headerBtn.addEventListener("click", openMarket);
    if (els.back) els.back.addEventListener("click", backToMarket);

    if (els.search) {
      els.search.addEventListener("input", () => {
        state.query = els.search.value;
        renderMarket();
      });
    }
    if (els.category) {
      els.category.addEventListener("change", () => {
        state.category = els.category.value;
        renderMarket();
      });
    }

    if (els.list) {
      els.list.addEventListener("click", (event) => {
        const btn = event.target.closest("[data-plugin-action]");
        if (!btn) return;
        const action = btn.getAttribute("data-plugin-action");
        const id = btn.getAttribute("data-plugin-id");
        const plugin = PLUGINS.find((p) => p.id === id);
        if (!plugin) return;
        if (action === "enable") {
          state.enabled[id] = true;
          saveEnabled();
          U.setStatus("已安装并启用插件「" + plugin.name + "」", "success");
          renderMarket();
          return;
        }
        if (action === "disable") {
          delete state.enabled[id];
          saveEnabled();
          U.setStatus("已停用插件「" + plugin.name + "」", "info");
          renderMarket();
          return;
        }
        if (action === "open") {
          openPluginStage(plugin);
        }
      });
    }
  }

  App.plugins = {
    init,
    open: openMarket,
    openPlugin: (id) => {
      const plugin = PLUGINS.find((p) => p.id === id);
      if (!plugin) return;
      if (!isEnabled(id)) {
        state.enabled[id] = true;
        saveEnabled();
      }
      openMarket();
      openPluginStage(plugin);
    },
    list: PLUGINS,
  };
})();

(function () {
  'use strict';
  const Companion = window.Companion;
  const TOOLS = ['passphrase', 'subnet', 'checklist'];
  const state = { tool: 'passphrase' };
  let els = {};

  function node(tag, className, text) {
    return Companion.node(tag, className, text);
  }

  function icon(name) {
    const paths = {
      key: '<path d="M7.5 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z"/><path d="m10 13 8.5-8.5M14.5 8.5l2 2M17.5 5.5l2 2"/>',
      network: '<circle cx="12" cy="5" r="2.2"/><circle cx="5" cy="18.5" r="2.2"/><circle cx="19" cy="18.5" r="2.2"/><path d="M12 7.2v4.3m0 0-5.7 5.1M12 11.5l5.7 5.1"/>',
      checklist: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.2 6 1.4 1.4L7 5M3.2 18l1.4 1.4L7 17"/>',
      refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.1"/><path d="M20 4v7h-7"/>',
    };
    const span = document.createElement('span');
    span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (paths[name] || paths.key) + '</svg>';
    return span;
  }

  function hero(iconName, title, text) {
    const wrap = node('div', 'plug-hero');
    const box = icon(iconName);
    box.className = 'plug-hero-icon';
    const copy = node('div');
    copy.appendChild(node('h3', null, title));
    copy.appendChild(node('p', null, text));
    wrap.append(box, copy);
    return wrap;
  }

  // --------------------------------------------------------------- passphrase

  function randomInt(max) {
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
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

  function makePassphrase(length, useSymbols) {
    const groups = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789'];
    if (useSymbols) groups.push('!@#$%^&*-_=+?:.');
    const all = groups.join('');
    const chars = [];
    groups.forEach(function (group) { chars.push(group[randomInt(group.length)]); });
    while (chars.length < length) chars.push(all[randomInt(all.length)]);
    for (let i = chars.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      const tmp = chars[i];
      chars[i] = chars[j];
      chars[j] = tmp;
    }
    return chars.slice(0, length).join('');
  }

  function renderPassphrase(root) {
    const wrap = node('div', 'plug-wrap');
    wrap.appendChild(hero('key', 'SNMPv3 口令生成', '使用系统安全随机源为 authPriv 生成两条不同的高强度口令：认证口令用于 HMAC，加密口令用于 DES/AES。建议至少 8 字节，生产环境推荐 16 字节以上。'));

    const controls = node('div', 'plug-controls');
    const lenLabel = node('label', 'plug-range');
    const lenText = node('span', 'field-label', '口令长度：20');
    const range = document.createElement('input');
    range.type = 'range';
    range.min = '12';
    range.max = '32';
    range.value = '20';
    lenLabel.append(lenText, range);
    const symLabel = node('label', 'check-inline');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = true;
    symLabel.append(checkbox, ' 包含符号');
    controls.append(lenLabel, symLabel);
    wrap.appendChild(controls);

    const cards = node('div', 'pass-cards');
    function buildCard(label, hint) {
      const card = node('div', 'pass-card');
      const head = node('div', 'pass-card-head');
      const copy = node('div');
      copy.appendChild(node('strong', null, label));
      copy.appendChild(node('small', null, hint));
      const btn = node('button', 'ghost-sm pass-copy', '复制');
      btn.type = 'button';
      head.append(copy, btn);
      const value = node('code', 'pass-value', '—');
      card.append(head, value);
      return { card: card, value: value, btn: btn };
    }
    const authCard = buildCard('认证口令 Auth', '用于 Auth protocol / HMAC');
    const privCard = buildCard('加密口令 Priv', '用于 Priv protocol / AES');
    cards.append(authCard.card, privCard.card);
    wrap.appendChild(cards);

    function regenerate() {
      const length = parseInt(range.value, 10) || 20;
      const symbols = checkbox.checked;
      let auth = makePassphrase(length, symbols);
      let priv = makePassphrase(length, symbols);
      let guard = 0;
      while (priv === auth && guard < 5) {
        priv = makePassphrase(length, symbols);
        guard += 1;
      }
      authCard.value.textContent = auth;
      privCard.value.textContent = priv;
    }

    const actions = node('div', 'plug-actions');
    const regen = node('button', 'primary', '重新生成');
    regen.type = 'button';
    regen.appendChild(icon('refresh'));
    actions.appendChild(regen);
    const refBtn = node('button', 'ghost-sm', '查看密钥本地化知识点 →');
    refBtn.type = 'button';
    actions.appendChild(refBtn);
    wrap.appendChild(actions);

    range.addEventListener('input', function () {
      lenText.textContent = '口令长度：' + range.value;
      regenerate();
    });
    checkbox.addEventListener('change', regenerate);
    regen.addEventListener('click', regenerate);
    authCard.btn.addEventListener('click', function () { Companion.copyText(authCard.value.textContent, '已复制认证口令'); });
    privCard.btn.addEventListener('click', function () { Companion.copyText(privCard.value.textContent, '已复制加密口令'); });
    refBtn.addEventListener('click', function () { Companion.guide.focusEntry('v3-usm-crypto'); });

    const note = node('div', 'k-note info');
    note.appendChild(node('strong', null, '提示'));
    note.appendChild(node('span', null, '认证口令与加密口令分开保存，不要复用；AES-256 需搭配 SHA-256 或 SHA-512 认证，详见 SNMPv3 密钥本地化条目。'));
    wrap.appendChild(note);

    regenerate();
    root.appendChild(wrap);
  }

  // -------------------------------------------------------------------- subnet

  function ipToInt(parts) {
    return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  }

  function intToIp(num) {
    return [num >>> 24, (num >>> 16) & 255, (num >>> 8) & 255, num & 255].join('.');
  }

  function parseIp(value) {
    const parts = String(value).trim().split('.');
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
      for (let bit = 7; bit >= 0; bit--) {
        const on = (parts[i] & (1 << bit)) !== 0;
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

  function describeScope(ipNum) {
    function inPrefix(netStr, prefix) {
      const netIp = ipToInt(parseIp(netStr));
      const mask = prefix === 0 ? 0 : (4294967295 << (32 - prefix)) >>> 0;
      return ((ipNum & mask) >>> 0) === ((netIp & mask) >>> 0);
    }
    if (inPrefix('10.0.0.0', 8)) return '私有地址（RFC 1918）';
    if (inPrefix('172.16.0.0', 12)) return '私有地址（RFC 1918）';
    if (inPrefix('192.168.0.0', 16)) return '私有地址（RFC 1918）';
    if (inPrefix('127.0.0.0', 8)) return '环回地址';
    if (inPrefix('169.254.0.0', 16)) return '链路本地地址';
    if (inPrefix('100.64.0.0', 10)) return '共享地址空间（CGNAT）';
    if (inPrefix('224.0.0.0', 4)) return '组播地址';
    if (inPrefix('240.0.0.0', 4)) return '保留地址';
    return '公网地址';
  }

  function parseTarget(text) {
    const raw = String(text || '').trim();
    if (!raw) return { error: '请输入 IPv4 地址，例如 192.168.1.10/24' };
    const slash = raw.indexOf('/');
    let ipPart;
    let prefixPart;
    if (slash >= 0) {
      ipPart = raw.slice(0, slash).trim();
      prefixPart = raw.slice(slash + 1).trim();
    } else {
      const pieces = raw.split(/\s+/).filter(Boolean);
      ipPart = pieces[0] || '';
      prefixPart = pieces.length > 1 ? pieces[1] : '24';
    }
    const ip = parseIp(ipPart);
    if (!ip) return { error: 'IPv4 地址格式不正确，应为 a.b.c.d' };
    let prefix;
    if (prefixPart.indexOf('.') >= 0) {
      prefix = maskToPrefix(prefixPart);
      if (prefix === null) return { error: '子网掩码不合法（需为连续 1 后接连续 0）' };
    } else {
      if (!/^[0-9]{1,2}$/.test(prefixPart)) return { error: '前缀长度应为 0–32' };
      prefix = parseInt(prefixPart, 10);
      if (prefix < 0 || prefix > 32) return { error: '前缀长度应为 0–32' };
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
      prefix: prefix,
      mask: intToIp(mask),
      wildcard: intToIp(wildcard),
      network: intToIp(network),
      broadcast: intToIp(broadcast),
      first: intToIp(first),
      last: intToIp(last),
      hostCount: hostCount,
      scope: describeScope(ipNum),
    };
  }

  function renderSubnet(root) {
    const wrap = node('div', 'plug-wrap');
    wrap.appendChild(hero('network', 'IPv4 子网计算', '输入 IPv4 地址和前缀长度（或点分子网掩码），计算网络地址、广播地址、可用主机范围与通配符掩码，适合规划 SNMP ACL / 管理网段。'));

    const row = node('div', 'plug-field-row');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'plug-input';
    input.spellcheck = false;
    input.value = '192.168.1.10/24';
    input.placeholder = '例如 192.168.1.10/24 或 10.0.0.8 255.255.255.0';
    input.setAttribute('aria-label', 'IPv4 地址与前缀');
    const copyAll = node('button', 'ghost-sm', '复制结果');
    copyAll.type = 'button';
    row.append(input, copyAll);
    wrap.appendChild(row);

    const errorBox = node('div', 'plug-error');
    errorBox.hidden = true;
    wrap.appendChild(errorBox);
    const grid = node('div', 'plug-result-grid');
    wrap.appendChild(grid);
    wrap.appendChild(node('p', 'hint', '点击任意结果值即可复制；支持前缀 0–32，/31 与 /32 按点对点与单主机处理。'));

    let summary = '';
    function render() {
      const res = parseTarget(input.value);
      if (res.error) {
        errorBox.hidden = false;
        errorBox.textContent = res.error;
        grid.hidden = true;
        grid.textContent = '';
        summary = '';
        return;
      }
      errorBox.hidden = true;
      grid.hidden = false;
      const rows = [
        ['输入地址', res.ip],
        ['CIDR', res.ip + '/' + res.prefix],
        ['子网掩码', res.mask],
        ['通配符掩码（反掩码）', res.wildcard],
        ['网络地址', res.network],
        ['广播地址', res.broadcast],
        ['可用主机范围', res.first + ' — ' + res.last],
        ['可用主机数', String(res.hostCount)],
        ['地址类型', res.scope],
      ];
      grid.textContent = '';
      rows.forEach(function (pair) {
        const cell = node('div', 'plug-result-cell');
        cell.appendChild(node('span', 'plug-label', pair[0]));
        const btn = node('button', 'plug-value', pair[1]);
        btn.type = 'button';
        btn.title = '点击复制';
        btn.addEventListener('click', function () { Companion.copyText(pair[1], '已复制：' + pair[0]); });
        cell.appendChild(btn);
        grid.appendChild(cell);
      });
      summary = rows.map(function (r) { return r[0] + ': ' + r[1]; }).join(' | ');
    }
    input.addEventListener('input', render);
    copyAll.addEventListener('click', function () {
      if (summary) Companion.copyText(summary, '已复制子网计算结果');
    });
    render();
    root.appendChild(wrap);
  }

  // ----------------------------------------------------------------- checklist

  function defineChecklist() {
    return [
      { id: 'c1', text: '确认设备已禁用默认 community（public / private）', done: false },
      { id: 'c2', text: 'SNMPv3 使用 authPriv（SHA-256/512 + AES-128/256）并配置独立强口令', done: false },
      { id: 'c3', text: '监控账号仅授予只读 VACM 视图，写操作使用独立账号', done: false },
      { id: 'c4', text: '仅允许 NMS 管理网段访问 UDP 161/162（ACL / 防火墙 / 管理 VLAN）', done: false },
      { id: 'c5', text: '关闭不必要的 SET 能力；确需 SET 时验证 RowStatus 与回滚', done: false },
      { id: 'c6', text: '核查 sysDescr / sysLocation 不泄露敏感信息', done: false },
      { id: 'c7', text: '关注 snmpInBadCommunityNames、usmStatsWrongDigests 等异常计数', done: false },
      { id: 'c8', text: '关键事件使用 Inform（v3 authPriv）并配置 Trap 限速与去重', done: false },
    ];
  }

  function loadChecklist() {
    const saved = Companion.store.get('pluginChecklist', null);
    if (Array.isArray(saved) && saved.every(function (x) { return x && typeof x.text === 'string'; })) {
      return saved.map(function (x) {
        return { id: x.id || 'c' + Math.random().toString(36).slice(2), text: x.text, done: !!x.done };
      });
    }
    return defineChecklist();
  }

  function renderChecklist(root) {
    let items = loadChecklist();
    const wrap = node('div', 'plug-wrap');
    wrap.appendChild(hero('checklist', 'SNMP 巡检清单', '把常用 SNMP 安全基线与巡检项变成待办，勾选状态和自定义条目保存在本机。'));

    const head = node('div', 'check-progress-head');
    const progressText = node('strong', null, '已完成 0 / 0');
    const resetBtn = node('button', 'ghost-sm', '恢复默认清单');
    resetBtn.type = 'button';
    head.append(progressText, resetBtn);
    const bar = node('div', 'quiz-progress check-progress');
    const fill = node('i');
    bar.appendChild(fill);
    wrap.append(head, bar);

    const list = node('div', 'check-list');
    wrap.appendChild(list);

    const addRow = node('div', 'plug-field-row check-add-row');
    const addInput = document.createElement('input');
    addInput.type = 'text';
    addInput.className = 'plug-input';
    addInput.placeholder = '添加自定义巡检项…';
    addInput.setAttribute('aria-label', '添加自定义巡检项');
    const addBtn = node('button', 'primary', '添加');
    addBtn.type = 'button';
    addRow.append(addInput, addBtn);
    wrap.appendChild(addRow);
    wrap.appendChild(node('p', 'hint', '清单保存在本机浏览器存储中；更换设备或清理数据会丢失。'));

    function save() {
      Companion.store.set('pluginChecklist', items);
    }

    function refresh() {
      const done = items.filter(function (x) { return x.done; }).length;
      progressText.textContent = '已完成 ' + done + ' / ' + items.length;
      fill.style.width = (items.length ? Math.round((done / items.length) * 100) : 0) + '%';
      list.textContent = '';
      if (!items.length) {
        list.appendChild(node('div', 'plug-empty', '清单为空，添加一条巡检项或恢复默认清单。'));
        return;
      }
      items.forEach(function (item) {
        const row = node('div', 'check-item' + (item.done ? ' done' : ''));
        const label = node('label', 'check-item-label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = item.done;
        checkbox.addEventListener('change', function () {
          item.done = checkbox.checked;
          save();
          refresh();
        });
        label.append(checkbox, node('span', null, item.text));
        const del = node('button', 'icon-btn sm check-del', '×');
        del.type = 'button';
        del.title = '删除该项';
        del.setAttribute('aria-label', '删除该项');
        del.addEventListener('click', function () {
          items = items.filter(function (x) { return x.id !== item.id; });
          save();
          refresh();
        });
        row.append(label, del);
        list.appendChild(row);
      });
    }

    function addItem() {
      const text = addInput.value.trim();
      if (!text) return;
      items.unshift({ id: 'u' + Date.now() + Math.floor(Math.random() * 1000), text: text, done: false });
      save();
      addInput.value = '';
      refresh();
      addInput.focus();
    }
    addBtn.addEventListener('click', addItem);
    addInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        addItem();
      }
    });
    resetBtn.addEventListener('click', function () {
      if (!window.confirm || window.confirm('恢复默认巡检清单？自定义项将被移除。')) {
        items = defineChecklist();
        save();
        refresh();
      }
    });
    refresh();
    root.appendChild(wrap);
  }

  function renderTool() {
    const root = Companion.el('toolRoot');
    if (!root) return;
    root.textContent = '';
    if (state.tool === 'subnet') renderSubnet(root);
    else if (state.tool === 'checklist') renderChecklist(root);
    else renderPassphrase(root);
  }

  function init() {
    els.root = Companion.el('toolRoot');
    const saved = Companion.store.get('companionTool', 'passphrase');
    state.tool = TOOLS.includes(saved) ? saved : 'passphrase';
    document.querySelectorAll('.tool-tab[data-tool]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.tool = btn.dataset.tool;
        Companion.store.set('companionTool', state.tool);
        document.querySelectorAll('.tool-tab[data-tool]').forEach(function (b) {
          b.classList.toggle('active', b.dataset.tool === state.tool);
        });
        renderTool();
      });
    });
    document.querySelectorAll('.tool-tab[data-tool]').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tool === state.tool);
    });
    renderTool();
  }

  Companion.tools = { init: init };
})();

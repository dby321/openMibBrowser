(function () {
  'use strict';
  const Companion = window.Companion;
  const data = (window.App && window.App.knowledgeData) || { categories: [], entries: [] };
  const CATS = data.categories;
  const ENTRIES = data.entries;
  const CAT_BY_ID = {};
  CATS.forEach(function (c) { CAT_BY_ID[c.id] = c; });

  const state = { query: '', cat: 'all', prevCat: null };
  const searchText = new Map();
  let els = {};

  function inline(text) {
    return Companion.esc(text)
      .replace(/`([^`\n]+)`/g, function (match, code) {
        if (/^\d+(?:\.\d+)+$/.test(code)) {
          return '<code class="code-inline oid" title="点击复制 OID">' + code + '</code>';
        }
        return '<code class="code-inline">' + code + '</code>';
      })
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }

  function htmlEl(tag, className, html) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function renderSection(sec) {
    switch (sec.type) {
      case 'p':
        return htmlEl('p', 'k-p', inline(sec.text));
      case 'bullets':
      case 'checks': {
        const ul = document.createElement('ul');
        ul.className = 'k-list' + (sec.type === 'checks' ? ' k-checks' : '');
        sec.items.forEach(function (item) { ul.appendChild(htmlEl('li', null, inline(item))); });
        return ul;
      }
      case 'steps': {
        const ol = document.createElement('ol');
        ol.className = 'k-steps';
        sec.items.forEach(function (item) { ol.appendChild(htmlEl('li', null, inline(item))); });
        return ol;
      }
      case 'kv': {
        const dl = document.createElement('dl');
        dl.className = 'k-kv';
        sec.items.forEach(function (pair) {
          dl.appendChild(htmlEl('dt', null, inline(pair[0])));
          dl.appendChild(htmlEl('dd', null, inline(pair[1])));
        });
        return dl;
      }
      case 'table': {
        const wrap = document.createElement('div');
        wrap.className = 'k-table-wrap';
        const table = document.createElement('table');
        table.className = 'k-table';
        const thead = document.createElement('thead');
        const headRow = document.createElement('tr');
        sec.head.forEach(function (cell) { headRow.appendChild(htmlEl('th', null, inline(cell))); });
        thead.appendChild(headRow);
        table.appendChild(thead);
        const tbody = document.createElement('tbody');
        sec.rows.forEach(function (row) {
          const tr = document.createElement('tr');
          row.forEach(function (cell) { tr.appendChild(htmlEl('td', null, inline(cell))); });
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        return wrap;
      }
      case 'code': {
        const block = document.createElement('div');
        block.className = 'k-code';
        const head = document.createElement('div');
        head.className = 'k-code-head';
        head.appendChild(Companion.node('span', 'k-code-label', sec.label || 'Code'));
        const copyBtn = Companion.node('button', 'ghost-sm k-copy-btn', '复制');
        copyBtn.type = 'button';
        copyBtn.title = '复制内容';
        head.appendChild(copyBtn);
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = sec.text;
        pre.appendChild(code);
        block.append(head, pre);
        return block;
      }
      case 'diagram': {
        const pre = document.createElement('pre');
        pre.className = 'k-diagram';
        pre.textContent = sec.text;
        return pre;
      }
      case 'note': {
        const box = document.createElement('div');
        box.className = 'k-note ' + (sec.tone || 'info');
        box.appendChild(Companion.node('strong', null, sec.title || '提示'));
        box.appendChild(htmlEl('span', null, inline(sec.text)));
        return box;
      }
      default:
        return document.createDocumentFragment();
    }
  }

  function collectStrings(value, out) {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(function (v) { collectStrings(v, out); });
    else if (value && typeof value === 'object') {
      Object.keys(value).forEach(function (key) {
        if (key === 'type' || key === 'tone' || key === 'label') return;
        collectStrings(value[key], out);
      });
    }
  }

  function buildSearchText(entry) {
    const cat = CAT_BY_ID[entry.cat];
    const parts = [entry.title, entry.subtitle, (entry.tags || []).join(' '), entry.id];
    if (cat) parts.push(cat.name, cat.en, cat.desc);
    collectStrings(entry.sections, parts);
    return parts.join('\n').toLowerCase();
  }

  function tokensFor(query) {
    return String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  }

  function matches(entry, tokens) {
    if (!tokens.length) return true;
    const hay = searchText.get(entry.id) || '';
    return tokens.every(function (token) { return hay.includes(token); });
  }

  function renderCard(entry, autoOpen) {
    const details = document.createElement('details');
    details.className = 'k-card';
    details.dataset.id = entry.id;
    details.open = autoOpen;

    const summary = document.createElement('summary');
    summary.className = 'k-card-head';
    const titles = document.createElement('div');
    titles.className = 'k-card-titles';
    titles.appendChild(Companion.node('span', 'k-cat-pill', (CAT_BY_ID[entry.cat] || {}).name || entry.cat));
    titles.appendChild(Companion.node('h3', 'k-card-title', entry.title));
    titles.appendChild(Companion.node('p', 'k-card-sub', entry.subtitle));
    const chev = document.createElement('span');
    chev.className = 'k-card-chevron';
    chev.textContent = '⌄';
    chev.setAttribute('aria-hidden', 'true');
    summary.append(titles, chev);

    const body = document.createElement('div');
    body.className = 'k-card-body';
    entry.sections.forEach(function (sec) { body.appendChild(renderSection(sec)); });

    if (entry.tags && entry.tags.length) {
      const tags = document.createElement('div');
      tags.className = 'k-tags';
      entry.tags.forEach(function (tag) {
        const btn = Companion.node('button', 'k-tag', '#' + tag);
        btn.type = 'button';
        btn.dataset.tag = tag;
        btn.title = '按标签搜索：' + tag;
        tags.appendChild(btn);
      });
      body.appendChild(tags);
    }
    details.append(summary, body);
    return details;
  }

  function buildCatButton(id, name, en, count, active) {
    const btn = Companion.node('button', 'k-cat' + (active ? ' active' : '') + (count === 0 ? ' is-empty' : ''));
    btn.type = 'button';
    btn.dataset.cat = id;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    const main = document.createElement('span');
    main.className = 'k-cat-main';
    main.appendChild(Companion.node('span', 'k-cat-name', name));
    if (en) main.appendChild(Companion.node('span', 'k-cat-en', en));
    btn.append(main, Companion.node('span', 'k-cat-count', String(count)));
    return btn;
  }

  function renderCategories(matched) {
    els.cats.textContent = '';
    els.cats.appendChild(buildCatButton('all', '全部', 'All entries', matched.length, state.cat === 'all'));
    CATS.forEach(function (cat) {
      const count = matched.filter(function (entry) { return entry.cat === cat.id; }).length;
      els.cats.appendChild(buildCatButton(cat.id, cat.name, cat.en, count, state.cat === cat.id));
    });
  }

  function renderEmpty() {
    els.list.textContent = '';
    const box = document.createElement('div');
    box.className = 'k-empty';
    const title = document.createElement('strong');
    const hint = document.createElement('span');
    if (state.query) {
      title.textContent = '没有找到匹配「' + state.query + '」的知识点';
      hint.textContent = '试试更短的关键词，例如 v3、AES、BER、tooBig、Trap，或者直接输入 OID（如 1.3.6.1.2.1.1）。';
      const clearBtn = Companion.node('button', 'primary', '清空搜索');
      clearBtn.type = 'button';
      clearBtn.addEventListener('click', function () {
        applyQuery('');
        if (els.search) els.search.value = '';
        if (els.clear) els.clear.hidden = true;
        focusSearch();
      });
      box.append(title, hint, clearBtn);
    } else {
      title.textContent = '这个分类下暂时没有内容';
      hint.textContent = '切换到「全部」查看所有知识点。';
      const allBtn = Companion.node('button', 'primary', '查看全部知识点');
      allBtn.type = 'button';
      allBtn.addEventListener('click', function () {
        state.cat = 'all';
        state.query = '';
        state.prevCat = null;
        Companion.store.set('guideCat', 'all');
        if (els.search) els.search.value = '';
        render();
      });
      box.append(title, hint, allBtn);
    }
    els.list.appendChild(box);
  }

  function render() {
    const tokens = tokensFor(state.query);
    const hasQuery = tokens.length > 0;
    const matched = ENTRIES.filter(function (entry) { return matches(entry, tokens); });
    const visible = matched.filter(function (entry) { return state.cat === 'all' || entry.cat === state.cat; });
    renderCategories(matched);

    const cat = CAT_BY_ID[state.cat];
    if (hasQuery) {
      els.heading.textContent = state.cat === 'all' || !cat ? '搜索结果' : cat.name + ' · 搜索结果';
      els.summary.textContent = '匹配 ' + visible.length + ' / ' + ENTRIES.length + ' 个知识点';
    } else {
      els.heading.textContent = cat ? cat.name : '全部知识点';
      els.summary.textContent = cat
        ? cat.desc + ' · 共 ' + visible.length + ' 条'
        : '共 ' + ENTRIES.length + ' 个知识点 · 离线可用';
    }

    els.list.textContent = '';
    if (!visible.length) {
      renderEmpty();
      return;
    }
    const autoOpen = hasQuery || state.cat !== 'all';
    const frag = document.createDocumentFragment();
    visible.forEach(function (entry) { frag.appendChild(renderCard(entry, autoOpen)); });
    els.list.appendChild(frag);
  }

  function focusSearch() {
    if (!els.search) return;
    els.search.focus();
    try { els.search.select(); } catch (err) { /* ignore */ }
  }

  function applyQuery(rawValue) {
    const query = String(rawValue || '').trim();
    if (els.clear) els.clear.hidden = !query;
    const hadQuery = Boolean(state.query);
    if (query && !hadQuery) {
      if (state.cat !== 'all') {
        state.prevCat = state.cat;
        state.cat = 'all';
      }
    } else if (!query && hadQuery && state.prevCat) {
      state.cat = state.prevCat;
      state.prevCat = null;
    }
    state.query = query;
    render();
  }

  function focusEntry(id) {
    const entry = ENTRIES.find(function (e) { return e.id === id; });
    if (!entry) return;
    Companion.switchTab('guide');
    state.query = '';
    state.cat = 'all';
    state.prevCat = null;
    Companion.store.set('guideCat', 'all');
    if (els.search) els.search.value = '';
    if (els.clear) els.clear.hidden = true;
    render();
    setTimeout(function () {
      const card = els.list ? els.list.querySelector('details.k-card[data-id="' + id + '"]') : null;
      if (!card) return;
      card.open = true;
      if (card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      card.classList.remove('k-card-target');
      void card.offsetWidth;
      card.classList.add('k-card-target');
      setTimeout(function () { card.classList.remove('k-card-target'); }, 1800);
    }, 0);
  }

  function init() {
    els = {
      search: Companion.el('kSearch'),
      clear: Companion.el('kSearchClear'),
      cats: Companion.el('kCategories'),
      list: Companion.el('kList'),
      heading: Companion.el('kHeading'),
      summary: Companion.el('kSummary'),
      total: Companion.el('kEntryTotal'),
      expandAll: Companion.el('kExpandAll'),
      collapseAll: Companion.el('kCollapseAll'),
      quizCta: Companion.el('guideQuizCta'),
    };

    ENTRIES.forEach(function (entry) { searchText.set(entry.id, buildSearchText(entry)); });
    if (els.total) els.total.textContent = String(ENTRIES.length);

    const saved = Companion.store.get('guideCat', 'all');
    state.cat = saved === 'all' || CAT_BY_ID[saved] ? saved : 'all';

    let timer = null;
    if (els.search) {
      els.search.addEventListener('input', function () {
        if (els.clear) els.clear.hidden = !els.search.value;
        clearTimeout(timer);
        timer = setTimeout(function () { applyQuery(els.search.value); }, 90);
      });
    }
    if (els.clear) {
      els.clear.addEventListener('click', function () {
        els.search.value = '';
        els.clear.hidden = true;
        applyQuery('');
        focusSearch();
      });
    }
    if (els.cats) {
      els.cats.addEventListener('click', function (event) {
        const btn = event.target.closest('[data-cat]');
        if (!btn) return;
        state.cat = btn.dataset.cat;
        state.prevCat = null;
        Companion.store.set('guideCat', state.cat);
        render();
      });
    }
    if (els.expandAll) {
      els.expandAll.addEventListener('click', function () {
        els.list.querySelectorAll('details.k-card').forEach(function (card) { card.open = true; });
      });
    }
    if (els.collapseAll) {
      els.collapseAll.addEventListener('click', function () {
        els.list.querySelectorAll('details.k-card').forEach(function (card) { card.open = false; });
      });
    }
    if (els.quizCta) {
      els.quizCta.addEventListener('click', function () { Companion.switchTab('quiz'); });
    }
    if (els.list) {
      els.list.addEventListener('click', function (event) {
        const copyBtn = event.target.closest('.k-copy-btn');
        if (copyBtn) {
          const block = copyBtn.closest('.k-code');
          const pre = block ? block.querySelector('pre') : null;
          if (pre) Companion.copyText(pre.textContent, '已复制到剪贴板');
          return;
        }
        const oid = event.target.closest('.oid');
        if (oid) {
          Companion.copyText(oid.textContent, '已复制 OID');
          return;
        }
        const tag = event.target.closest('.k-tag');
        if (tag) {
          const value = tag.dataset.tag || '';
          if (els.search) els.search.value = value;
          if (els.clear) els.clear.hidden = false;
          state.prevCat = state.cat !== 'all' ? state.cat : null;
          state.cat = 'all';
          state.query = value.trim();
          render();
          focusSearch();
        }
      });
    }
    render();
  }

  Companion.guide = { init: init, focusEntry: focusEntry };
})();

// SNMP Guide view: categorized, full-text searchable offline protocol reference.
(function () {
  const App = window.App;
  const { h, el } = App;
  const U = App.utils;

  const data = App.knowledgeData || { categories: [], entries: [] };
  const CATS = data.categories;
  const ENTRIES = data.entries;
  const CAT_BY_ID = Object.fromEntries(CATS.map((c) => [c.id, c]));

  const state = {
    query: "",
    cat: "all",
    prevCat: null,
  };

  let els = {};
  let searchText = new Map();
  let composing = false;

  function esc(value) {
    return String(value).replace(/[&<>"']/g, (ch) => {
      switch (ch) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        default:
          return "&#39;";
      }
    });
  }

  function inline(text) {
    return esc(text)
      .replace(/`([^`\n]+)`/g, (match, code) => {
        if (/^\d+(?:\.\d+)+$/.test(code)) {
          return '<code class="k-code-inline k-oid" title="点击复制 OID">' + code + "</code>";
        }
        return '<code class="k-code-inline">' + code + "</code>";
      })
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }

  function htmlEl(tag, className, html) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (html != null) node.innerHTML = html;
    return node;
  }

  function renderSection(sec) {
    switch (sec.type) {
      case "p":
        return htmlEl("p", "k-p", inline(sec.text));
      case "bullets":
      case "checks": {
        const ul = document.createElement("ul");
        ul.className = "k-list" + (sec.type === "checks" ? " k-checks" : "");
        sec.items.forEach((item) => ul.appendChild(htmlEl("li", null, inline(item))));
        return ul;
      }
      case "steps": {
        const ol = document.createElement("ol");
        ol.className = "k-steps";
        sec.items.forEach((item) => ol.appendChild(htmlEl("li", null, inline(item))));
        return ol;
      }
      case "kv": {
        const dl = document.createElement("dl");
        dl.className = "k-kv";
        sec.items.forEach(([term, desc]) => {
          dl.appendChild(htmlEl("dt", null, inline(term)));
          dl.appendChild(htmlEl("dd", null, inline(desc)));
        });
        return dl;
      }
      case "table": {
        const wrap = document.createElement("div");
        wrap.className = "k-table-wrap";
        const table = document.createElement("table");
        table.className = "k-table";
        const thead = document.createElement("thead");
        const headRow = document.createElement("tr");
        sec.head.forEach((cell) => headRow.appendChild(htmlEl("th", null, inline(cell))));
        thead.appendChild(headRow);
        table.appendChild(thead);
        const tbody = document.createElement("tbody");
        sec.rows.forEach((row) => {
          const tr = document.createElement("tr");
          row.forEach((cell) => tr.appendChild(htmlEl("td", null, inline(cell))));
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        return wrap;
      }
      case "code": {
        const block = document.createElement("div");
        block.className = "k-code";
        const head = document.createElement("div");
        head.className = "k-code-head";
        head.appendChild(h("span", { class: "k-code-label" }, sec.label || "Code"));
        head.appendChild(
          h("button", { type: "button", class: "ghost-sm k-copy-btn", title: "复制内容" }, "复制")
        );
        const pre = document.createElement("pre");
        const codeEl = document.createElement("code");
        codeEl.textContent = sec.text;
        pre.appendChild(codeEl);
        block.appendChild(head);
        block.appendChild(pre);
        return block;
      }
      case "diagram": {
        const pre = document.createElement("pre");
        pre.className = "k-diagram";
        pre.textContent = sec.text;
        return pre;
      }
      case "note": {
        const box = document.createElement("div");
        box.className = "k-note " + (sec.tone || "info");
        const strong = document.createElement("strong");
        strong.textContent = sec.title || "提示";
        const body = htmlEl("span", null, inline(sec.text));
        box.appendChild(strong);
        box.appendChild(body);
        return box;
      }
      default:
        return document.createDocumentFragment();
    }
  }

  function collectStrings(value, out) {
    if (typeof value === "string") {
      out.push(value);
    } else if (Array.isArray(value)) {
      value.forEach((item) => collectStrings(item, out));
    } else if (value && typeof value === "object") {
      Object.entries(value).forEach(([key, item]) => {
        if (key === "type" || key === "tone" || key === "label") return;
        collectStrings(item, out);
      });
    }
  }

  function buildSearchText(entry) {
    const cat = CAT_BY_ID[entry.cat];
    const parts = [entry.title, entry.subtitle, (entry.tags || []).join(" "), entry.id];
    if (cat) parts.push(cat.name, cat.en, cat.desc);
    collectStrings(entry.sections, parts);
    return parts.join("\n").toLowerCase();
  }

  function tokensFor(query) {
    return String(query || "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
  }

  function matches(entry, tokens) {
    if (!tokens.length) return true;
    const haystack = searchText.get(entry.id) || "";
    return tokens.every((token) => haystack.includes(token));
  }

  function chevron() {
    const span = document.createElement("span");
    span.className = "k-card-chevron";
    span.setAttribute("aria-hidden", "true");
    span.innerHTML =
      '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>';
    return span;
  }

  function renderCard(entry, autoOpen) {
    const details = document.createElement("details");
    details.className = "k-card";
    details.dataset.id = entry.id;
    details.open = autoOpen;

    const summary = h(
      "summary",
      { class: "k-card-head" },
      h(
        "div",
        { class: "k-card-titles" },
        h("span", { class: "k-cat-pill" }, (CAT_BY_ID[entry.cat] || {}).name || entry.cat),
        h("h3", { class: "k-card-title" }, entry.title),
        h("p", { class: "k-card-sub" }, entry.subtitle)
      ),
      chevron()
    );

    const body = h("div", { class: "k-card-body" });
    entry.sections.forEach((sec) => body.appendChild(renderSection(sec)));

    if (entry.tags && entry.tags.length) {
      const tags = h("div", { class: "k-tags" });
      entry.tags.forEach((tag) => {
        tags.appendChild(
          h(
            "button",
            {
              type: "button",
              class: "k-tag",
              dataset: { tag },
              title: "按标签搜索：" + tag,
            },
            "#" + tag
          )
        );
      });
      body.appendChild(tags);
    }

    details.appendChild(summary);
    details.appendChild(body);
    return details;
  }

  function buildCatButton(id, name, en, count, active) {
    const btn = h(
      "button",
      {
        type: "button",
        class: "k-cat" + (active ? " active" : "") + (count === 0 ? " is-empty" : ""),
        dataset: { cat: id },
        "aria-pressed": active ? "true" : "false",
        title: name + " · " + count + " 个知识点",
      },
      h(
        "span",
        { class: "k-cat-main" },
        h("span", { class: "k-cat-name" }, name),
        en ? h("span", { class: "k-cat-en" }, en) : null
      ),
      h("span", { class: "k-cat-count" }, String(count))
    );
    return btn;
  }

  function renderCategories(matched) {
    els.cats.textContent = "";
    const allActive = state.cat === "all";
    els.cats.appendChild(
      buildCatButton("all", "全部", "All entries", matched.length, allActive)
    );
    CATS.forEach((cat) => {
      const count = matched.filter((entry) => entry.cat === cat.id).length;
      els.cats.appendChild(
        buildCatButton(cat.id, cat.name, cat.en, count, state.cat === cat.id)
      );
    });
  }

  function resetFilters() {
    state.query = "";
    state.cat = "all";
    state.prevCat = null;
    if (els.search) els.search.value = "";
    if (els.clear) els.clear.hidden = true;
    App.store.set("guideCat", "all");
  }

  function renderEmpty() {
    els.list.textContent = "";
    const box = document.createElement("div");
    box.className = "k-empty";
    const title = document.createElement("strong");
    const hint = document.createElement("span");
    if (state.query) {
      title.textContent = "没有找到匹配「" + state.query + "」的知识点";
      hint.textContent = "试试更短的关键词，例如 v3、AES、BER、tooBig、Trap，或者直接输入 OID（如 1.3.6.1.2.1.1）。";
      const clearBtn = h("button", { type: "button", class: "primary" }, "清空搜索");
      clearBtn.addEventListener("click", () => {
        state.query = "";
        if (state.prevCat) {
          state.cat = state.prevCat;
          state.prevCat = null;
        }
        els.search.value = "";
        els.clear.hidden = true;
        render();
        focusSearch();
      });
      box.appendChild(title);
      box.appendChild(hint);
      box.appendChild(clearBtn);
    } else {
      title.textContent = "这个分类下暂时没有内容";
      hint.textContent = "切换到「全部」查看所有知识点。";
      const allBtn = h("button", { type: "button", class: "primary" }, "查看全部知识点");
      allBtn.addEventListener("click", () => {
        resetFilters();
        render();
      });
      box.appendChild(title);
      box.appendChild(hint);
      box.appendChild(allBtn);
    }
    els.list.appendChild(box);
  }

  function render() {
    const tokens = tokensFor(state.query);
    const hasQuery = tokens.length > 0;
    const matched = ENTRIES.filter((entry) => matches(entry, tokens));
    const visible = matched.filter((entry) => state.cat === "all" || entry.cat === state.cat);

    renderCategories(matched);

    const cat = CAT_BY_ID[state.cat];
    if (hasQuery) {
      els.heading.textContent =
        state.cat === "all" || !cat ? "搜索结果" : cat.name + " · 搜索结果";
      els.summary.textContent = "匹配 " + visible.length + " / " + ENTRIES.length + " 个知识点";
    } else {
      els.heading.textContent = cat ? cat.name : "全部知识点";
      els.summary.textContent = cat
        ? cat.desc + " · 共 " + visible.length + " 条"
        : "共 " + ENTRIES.length + " 个知识点 · 离线可用";
    }

    els.list.textContent = "";
    if (!visible.length) {
      renderEmpty();
      return;
    }

    const autoOpen = hasQuery || state.cat !== "all";
    const frag = document.createDocumentFragment();
    visible.forEach((entry) => frag.appendChild(renderCard(entry, autoOpen)));
    els.list.appendChild(frag);
  }

  function focusSearch() {
    if (!els.search) return;
    els.search.focus();
    try {
      els.search.select();
    } catch {
      /* ignore */
    }
  }

  function applyQuery(rawValue) {
    const query = String(rawValue || "").trim();
    els.clear.hidden = !query;
    const hadQuery = Boolean(state.query);

    if (query && !hadQuery) {
      if (state.cat !== "all") {
        state.prevCat = state.cat;
        state.cat = "all";
      }
    } else if (!query && hadQuery) {
      if (state.prevCat) {
        state.cat = state.prevCat;
        state.prevCat = null;
      }
    }
    state.query = query;
    render();
  }

  function focusEntry(id) {
    const entry = ENTRIES.find((e) => e.id === id);
    if (!entry) return;
    if (typeof App.showView === "function") App.showView("knowledge");
    state.query = "";
    state.cat = "all";
    state.prevCat = null;
    App.store.set("guideCat", "all");
    if (els.search) els.search.value = "";
    if (els.clear) els.clear.hidden = true;
    render();
    setTimeout(() => {
      const card = els.list ? els.list.querySelector('details.k-card[data-id="' + id + '"]') : null;
      if (!card) return;
      card.open = true;
      card.scrollIntoView({ behavior: "smooth", block: "start" });
      card.classList.remove("k-card-target");
      void card.offsetWidth;
      card.classList.add("k-card-target");
      setTimeout(() => card.classList.remove("k-card-target"), 1800);
    }, 0);
  }

  function init() {
    els = {
      search: el("kSearch"),
      clear: el("kSearchClear"),
      cats: el("kCategories"),
      list: el("kList"),
      heading: el("kHeading"),
      summary: el("kSummary"),
      total: el("kEntryTotal"),
      expandAll: el("kExpandAll"),
      collapseAll: el("kCollapseAll"),
    };

    ENTRIES.forEach((entry) => {
      searchText.set(entry.id, buildSearchText(entry));
    });
    if (els.total) els.total.textContent = String(ENTRIES.length);

    const saved = App.store.get("guideCat", "all");
    state.cat = saved === "all" || CAT_BY_ID[saved] ? saved : "all";

    const runQuery = U.debounce(() => {
      if (!composing) applyQuery(els.search.value);
    }, 90);

    els.search.addEventListener("input", () => {
      els.clear.hidden = !els.search.value;
      if (!composing) runQuery();
    });
    els.search.addEventListener("compositionstart", () => {
      composing = true;
    });
    els.search.addEventListener("compositionend", () => {
      composing = false;
      applyQuery(els.search.value);
    });

    els.clear.addEventListener("click", () => {
      els.search.value = "";
      els.clear.hidden = true;
      state.query = "";
      if (state.prevCat) {
        state.cat = state.prevCat;
        state.prevCat = null;
      }
      render();
      focusSearch();
    });

    els.cats.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-cat]");
      if (!btn) return;
      state.cat = btn.dataset.cat;
      state.prevCat = null;
      App.store.set("guideCat", state.cat);
      if (state.query) {
        // Keep the text in the search box and narrow results within the category.
        els.clear.hidden = false;
      }
      render();
      els.list.scrollTop = 0;
    });

    els.expandAll.addEventListener("click", () => {
      els.list.querySelectorAll("details.k-card").forEach((card) => {
        card.open = true;
      });
    });
    els.collapseAll.addEventListener("click", () => {
      els.list.querySelectorAll("details.k-card").forEach((card) => {
        card.open = false;
      });
    });

    els.list.addEventListener("click", (event) => {
      const copyBtn = event.target.closest(".k-copy-btn");
      if (copyBtn) {
        const block = copyBtn.closest(".k-code");
        const pre = block ? block.querySelector("pre") : null;
        if (pre) U.copyText(pre.textContent, "已复制到剪贴板");
        return;
      }
      const oid = event.target.closest(".k-oid");
      if (oid) {
        U.copyText(oid.textContent, "已复制 OID");
        return;
      }
      const tag = event.target.closest(".k-tag");
      if (tag) {
        const value = tag.dataset.tag || "";
        els.search.value = value;
        els.clear.hidden = false;
        state.prevCat = state.cat !== "all" ? state.cat : null;
        state.cat = "all";
        state.query = value.trim();
        render();
        els.list.scrollTop = 0;
        focusSearch();
      }
    });

    render();
  }

  App.knowledge = { init, focusSearch, focusEntry };
})();

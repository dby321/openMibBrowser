// Shared runtime helpers: Tauri IPC bridge, DOM helpers, storage, formatting.
(function () {
  const App = (window.App = window.App || {});

  function getInvoke() {
    if (window.__TAURI__ && window.__TAURI__.invoke) return window.__TAURI__.invoke;
    if (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) {
      return window.__TAURI__.core.invoke;
    }
    if (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke) {
      return window.__TAURI_INTERNALS__.invoke;
    }
    return () =>
      Promise.reject(
        new Error("Tauri IPC is not available. Run this app with 'npm run tauri dev' or install the desktop build.")
      );
  }

  const rawInvoke = getInvoke();

  async function invoke(cmd, args) {
    return rawInvoke(cmd, args || {});
  }

  async function listen(eventName, handler) {
    try {
      const api = window.__TAURI__ && window.__TAURI__.event;
      if (api && typeof api.listen === "function") {
        return await api.listen(eventName, (event) => {
          const payload = event && typeof event === "object" && "payload" in event ? event.payload : event;
          handler(payload);
        });
      }
    } catch (err) {
      console.warn("event listen failed:", eventName, err);
    }
    return () => {};
  }

  const el = (id) => document.getElementById(id);

  function h(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        if (value == null || value === false) continue;
        if (key === "class") node.className = value;
        else if (key === "text") node.textContent = value;
        else if (key === "dataset") Object.assign(node.dataset, value);
        else if (key === "on") {
          for (const [ev, fn] of Object.entries(value)) node.addEventListener(ev, fn);
        } else if (key === "style") node.style.cssText = value;
        else if (value === true) node.setAttribute(key, "");
        else node.setAttribute(key, value);
      }
    }
    for (const child of children.flat()) {
      if (child == null || child === false) continue;
      node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem("openmib." + key);
        if (raw == null) return fallback;
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem("openmib." + key, JSON.stringify(value));
      } catch {
        /* storage may be unavailable; preferences just won't persist */
      }
    },
    remove(key) {
      try {
        localStorage.removeItem("openmib." + key);
      } catch {
        /* ignore */
      }
    },
  };

  function debounce(fn, wait) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait);
    };
  }

  function setStatus(message, kind = "info") {
    const text = el("statusText");
    const dot = el("statusDot");
    if (!text || !dot) return;
    const msg = String(message == null ? "" : message);
    text.textContent = msg || "Ready";
    text.title = msg;
    text.className = "status-text" + (kind === "error" ? " error" : kind === "success" ? " success" : "");
    dot.className = "status-dot" + (kind === "error" ? " error" : kind === "success" ? " success" : kind === "info" ? " info" : "");
  }

  async function copyText(text, label) {
    const value = String(text == null ? "" : text);
    if (!value) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      setStatus(label || "Copied to clipboard", "success");
    } catch (err) {
      setStatus("Copy failed: " + String(err), "error");
    }
  }

  async function saveFile(defaultName, content) {
    try {
      const res = await invoke("export_text_file", { defaultName, content });
      if (res && res.saved) {
        setStatus("Saved to " + res.path, "success");
      }
      return res;
    } catch (err) {
      setStatus(String(err), "error");
      return null;
    }
  }

  async function openExternal(url) {
    if (!url) return;
    try {
      await invoke("open_external", { url });
    } catch (err) {
      setStatus(String(err), "error");
    }
  }

  function pad(n, width = 2) {
    return String(n).padStart(width, "0");
  }

  function formatDateTime(ms) {
    if (!ms) return "-";
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return "-";
    return (
      d.getFullYear() +
      "-" +
      pad(d.getMonth() + 1) +
      "-" +
      pad(d.getDate()) +
      " " +
      pad(d.getHours()) +
      ":" +
      pad(d.getMinutes()) +
      ":" +
      pad(d.getSeconds()) +
      "." +
      pad(d.getMilliseconds(), 3)
    );
  }

  function formatTime(ms) {
    if (!ms) return "-";
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return "-";
    return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()) + "." + pad(d.getMilliseconds(), 3);
  }

  function timestampForFile() {
    const d = new Date();
    return (
      d.getFullYear() +
      pad(d.getMonth() + 1) +
      pad(d.getDate()) +
      "-" +
      pad(d.getHours()) +
      pad(d.getMinutes()) +
      pad(d.getSeconds())
    );
  }

  function csvEscape(value) {
    const s = String(value == null ? "" : value);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function kindSlug(kind) {
    return String(kind || "node")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function baseName(path) {
    if (!path) return "";
    const parts = String(path).split(/[\\/]/);
    return parts[parts.length - 1] || path;
  }

  App.api = { invoke, listen };
  App.el = el;
  App.h = h;
  App.store = store;
  App.utils = {
    debounce,
    setStatus,
    copyText,
    saveFile,
    openExternal,
    formatDateTime,
    formatTime,
    timestampForFile,
    csvEscape,
    kindSlug,
    baseName,
  };
})();

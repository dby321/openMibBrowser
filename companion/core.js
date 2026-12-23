(function () {
  'use strict';
  const Companion = (window.Companion = window.Companion || {});
  const PREFIX = 'openmib.';
  const TABS = ['guide', 'quiz', 'tools', 'themes'];

  Companion.store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(PREFIX + key);
        if (raw == null) return fallback;
        return JSON.parse(raw);
      } catch (err) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(PREFIX + key, JSON.stringify(value));
      } catch (err) {
        /* storage unavailable */
      }
    },
  };

  Companion.el = function (id) {
    return document.getElementById(id);
  };

  Companion.node = function (tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  };

  Companion.esc = function (value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      return '&#39;';
    });
  };

  let toastTimer = null;
  Companion.toast = function (message, kind) {
    const box = Companion.el('toast');
    if (!box) return;
    box.textContent = message;
    box.className = 'toast' + (kind ? ' ' + kind : '');
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      box.hidden = true;
    }, 1800);
  };

  Companion.copyText = async function (text, label) {
    const value = String(text == null ? '' : text);
    if (!value) return;
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
        copied = true;
      }
    } catch (err) {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch (err) {
        copied = false;
      }
    }
    if (copied) Companion.toast(label || '已复制到剪贴板', 'ok');
    else Companion.toast('复制失败，请手动选择内容复制', 'error');
  };

  Companion.hooks = {};
  Companion.register = function (name, hook) {
    Companion.hooks[name] = hook;
  };

  Companion.switchTab = function (name) {
    if (!TABS.includes(name)) name = 'guide';
    document.querySelectorAll('.tab[data-tab]').forEach(function (btn) {
      const active = btn.dataset.tab === name;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('.panel').forEach(function (panel) {
      panel.classList.toggle('active', panel.id === 'panel-' + name);
    });
    Companion.store.set('companionTab', name);
    try {
      window.scrollTo(0, 0);
    } catch (err) {
      /* ignore */
    }
    if (Companion.hooks[name]) {
      try {
        Companion.hooks[name]();
      } catch (err) {
        /* keep navigation usable */
      }
    }
  };

  Companion.initTabs = function () {
    document.querySelectorAll('.tab[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        Companion.switchTab(btn.dataset.tab);
      });
    });
    let saved = Companion.store.get('companionTab', 'guide');
    if (!TABS.includes(saved)) saved = 'guide';
    Companion.switchTab(saved);
  };
})();

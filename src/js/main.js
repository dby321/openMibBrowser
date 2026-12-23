// Application bootstrap: workspace tabs, modal dialogs, keyboard shortcuts and status wiring.
(function () {
  const App = window.App;
  const { el } = App;
  const U = App.utils;

  const VIEWS = ["mib", "snmp", "traps", "knowledge"];
  let lastFocused = null;

  function openModal(id) {
    const modal = el(id);
    if (!modal) return;
    lastFocused = document.activeElement;
    modal.hidden = false;
    const dialog = modal.querySelector(".modal");
    if (dialog && id !== "pasteModal") {
      dialog.setAttribute("tabindex", "-1");
      setTimeout(() => {
        try {
          dialog.focus({ preventScroll: true });
        } catch {
          /* ignore */
        }
      }, 20);
    }
  }

  function closeModal(id) {
    const modal = el(id);
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    if (lastFocused && typeof lastFocused.focus === "function") {
      setTimeout(() => {
        try {
          lastFocused.focus();
        } catch {
          /* ignore */
        }
      }, 0);
    }
  }

  function visibleModal() {
    const modals = Array.from(document.querySelectorAll(".modal-backdrop")).filter((m) => !m.hidden);
    return modals.length ? modals[modals.length - 1] : null;
  }

  function setupModals() {
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("mousedown", (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });
  }

  function showView(name) {
    if (!VIEWS.includes(name)) name = "mib";
    document.querySelectorAll(".tab").forEach((tab) => {
      const active = tab.dataset.view === name;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    });
    VIEWS.forEach((view) => {
      const section = el("view-" + view);
      if (section) section.classList.toggle("active", view === name);
    });
    App.store.set("lastView", name);
    if (name === "traps" && App.traps && App.traps.onShow) App.traps.onShow();
  }

  function setupTabs() {
    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => showView(tab.dataset.view));
    });
    const saved = App.store.get("lastView", "mib");
    showView(VIEWS.includes(saved) ? saved : "mib");
  }

  function setupShortcuts() {
    window.addEventListener("keydown", (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === "Escape") {
        const modal = visibleModal();
        if (modal) {
          e.preventDefault();
          closeModal(modal.id);
        }
        return;
      }
      // Enter directly runs the active SNMP operation (GET/GETNEXT/GETBULK/WALK/SET)
      // without needing to click the Run button. Shift+Enter inserts a newline in the OID box.
      if (
        e.key === "Enter" &&
        !mod &&
        !e.altKey &&
        !e.isComposing &&
        e.keyCode !== 229 &&
        !visibleModal()
      ) {
        const activeView = document.querySelector(".view.active");
        if (activeView && activeView.id === "view-snmp") {
          const tag = e.target && e.target.tagName;
          const isTextarea = tag === "TEXTAREA";
          if (tag !== "BUTTON" && tag !== "A" && tag !== "SELECT" && !(isTextarea && e.shiftKey)) {
            e.preventDefault();
            App.snmp.run();
            return;
          }
        }
      }

      if (!mod) return;
      const key = e.key.toLowerCase();
      const activeView = document.querySelector(".view.active");
      const activeId = activeView ? activeView.id : "";

      if (key === "f" && activeId === "view-mib") {
        e.preventDefault();
        App.mib.focusSearch();
      } else if (key === "f" && activeId === "view-knowledge") {
        e.preventDefault();
        App.knowledge.focusSearch();
      } else if (key === "o") {
        e.preventDefault();
        if (activeId !== "view-mib") showView("mib");
        if (!visibleModal()) el(e.shiftKey ? "pickFolderBtn" : "pickFilesBtn")?.click();
      } else if (key === "enter") {
        if (activeId === "view-snmp" && !visibleModal()) {
          e.preventDefault();
          App.snmp.run();
        }
      } else if (key === "1") {
        e.preventDefault();
        showView("mib");
      } else if (key === "2") {
        e.preventDefault();
        showView("snmp");
      } else if (key === "3") {
        e.preventDefault();
        showView("traps");
      } else if (key === "4") {
        e.preventDefault();
        showView("knowledge");
      }
    });
  }

  function setupGlobalErrorHandling() {
    window.addEventListener("unhandledrejection", (e) => {
      const msg = e.reason && e.reason.message ? e.reason.message : String(e.reason);
      if (msg) U.setStatus(msg, "error");
    });
    window.addEventListener("error", (e) => {
      if (e.message) U.setStatus(e.message, "error");
    });
  }

  async function bootstrap() {
    // Theme should be applied as early as possible.
    App.ui = { openModal, closeModal };
    App.showView = showView;

    setupModals();
    setupGlobalErrorHandling();

    App.themes.init();
    App.settings.init();
    App.mib.init();
    App.snmp.init();
    App.traps.init();
    App.knowledge.init();
    App.quiz.init();
    App.plugins.init();
    setupTabs();
    setupShortcuts();

    U.setStatus("Ready", "info");
    try {
      await App.settings.loadAppInfo();
    } catch {
      /* keep app usable even if info lookup fails */
    }
    App.settings.maybeAutoCheck();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();

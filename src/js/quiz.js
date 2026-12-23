// SNMP Guide quiz: setup, immediate-feedback play, scoring, review and stats.
(function () {
  const App = window.App;
  const { el } = App;
  const U = App.utils;

  const QUESTIONS = (App.quizData && App.quizData.questions) || [];
  const CATS =
    (App.knowledgeData && App.knowledgeData.categories) ||
    [
      { id: "basics", name: "基础与报文" },
      { id: "mib", name: "OID · MIB · BER" },
      { id: "v3", name: "SNMPv3 安全" },
      { id: "ops", name: "Trap 与速查" },
    ];
  const CAT_NAME = Object.fromEntries(CATS.map((c) => [c.id, c.name]));
  const COUNTS = [
    { id: "10", label: "10 题" },
    { id: "20", label: "20 题" },
    { id: "all", label: "全部" },
  ];

  const state = {
    phase: "setup",
    scope: "all",
    count: "10",
    quiz: [],
    index: 0,
    answers: [],
    startedAt: 0,
    result: null,
  };

  let els = {};
  let keyBound = false;

  // -------------------------------------------------------------- utilities

  function node(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  }

  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function poolFor(scope) {
    if (scope === "all") return QUESTIONS.slice();
    return QUESTIONS.filter((q) => q.cat === scope);
  }

  function countFor(scope, count) {
    const pool = poolFor(scope);
    if (count === "all") return pool.length;
    return Math.min(parseInt(count, 10) || 10, pool.length);
  }

  function prepareQuestion(q) {
    const shuffled = shuffle(
      q.options.map((text, idx) => ({ text, correct: idx === q.answer }))
    );
    return {
      id: q.id,
      cat: q.cat,
      q: q.q,
      options: shuffled.map((item) => item.text),
      answer: shuffled.findIndex((item) => item.correct),
      explain: q.explain,
      ref: q.ref,
    };
  }

  function getStats() {
    const saved = App.store.get("quizStats", {});
    return saved && typeof saved === "object" ? saved : {};
  }

  function updateQuizMeta(stats) {
    const meta = el("kQuizMeta");
    if (!meta) return;
    const s = stats || getStats();
    if (typeof s.bestPct === "number") {
      meta.textContent = QUESTIONS.length + " 题 · 最佳 " + s.bestPct + "%";
    } else {
      meta.textContent = QUESTIONS.length + " 题 · 即时解析";
    }
  }

  function recordStats(correct, total, elapsedSec) {
    const stats = getStats();
    stats.attempts = (stats.attempts || 0) + 1;
    const pct = total ? Math.round((correct / total) * 100) : 0;
    if (typeof stats.bestPct !== "number" || pct > stats.bestPct) {
      stats.bestPct = pct;
      stats.bestCorrect = correct;
      stats.bestTotal = total;
    }
    stats.lastPct = pct;
    stats.lastElapsed = elapsedSec;
    App.store.set("quizStats", stats);
    updateQuizMeta(stats);
    return stats;
  }

  function formatElapsed(sec) {
    if (sec < 60) return sec + " 秒";
    return Math.floor(sec / 60) + " 分 " + (sec % 60) + " 秒";
  }

  function pctOf(correct, total) {
    return total ? Math.round((correct / total) * 100) : 0;
  }

  // ------------------------------------------------------------------ setup

  function renderSetup() {
    els.title.textContent = "SNMP 知识小测验";
    els.sub.textContent = "共 " + QUESTIONS.length + " 题 · 即时解析 · 错题回顾";
    const frag = document.createDocumentFragment();

    const hero = node("div", "quiz-hero");
    hero.appendChild(node("span", "quiz-hero-icon", "?"));
    const heroCopy = node("div", "quiz-hero-copy");
    heroCopy.appendChild(node("strong", null, "用几道题快速检验 SNMP 掌握程度"));
    heroCopy.appendChild(
      node(
        "p",
        null,
        "题目来自 SNMP Guide 的 23 个知识点，覆盖协议基础、OID/MIB/BER、SNMPv3 安全与 Trap 运维。答完立即讲解，并可一键跳回对应知识点。"
      )
    );
    hero.appendChild(heroCopy);
    frag.appendChild(hero);

    const scopeSection = node("div", "quiz-section");
    scopeSection.appendChild(node("span", "field-label", "选择范围"));
    const scopeGrid = node("div", "quiz-scope-grid");
    const scopeOptions = [{ id: "all", name: "全部知识点" }].concat(CATS);
    scopeOptions.forEach((scope) => {
      const count = poolFor(scope.id).length;
      const btn = node("button", "quiz-choice" + (state.scope === scope.id ? " active" : ""));
      btn.type = "button";
      btn.setAttribute("data-quiz-scope", scope.id);
      btn.setAttribute("aria-pressed", state.scope === scope.id ? "true" : "false");
      btn.appendChild(node("strong", null, scope.name));
      btn.appendChild(node("small", null, count + " 题"));
      scopeGrid.appendChild(btn);
    });
    scopeSection.appendChild(scopeGrid);
    frag.appendChild(scopeSection);

    const countSection = node("div", "quiz-section");
    countSection.appendChild(node("span", "field-label", "题目数量"));
    const countRow = node("div", "quiz-count-row");
    COUNTS.forEach((item) => {
      const btn = node("button", "quiz-count-btn" + (state.count === item.id ? " active" : ""));
      btn.type = "button";
      btn.setAttribute("data-quiz-count", item.id);
      btn.setAttribute("aria-pressed", state.count === item.id ? "true" : "false");
      btn.textContent = item.label;
      countRow.appendChild(btn);
    });
    countSection.appendChild(countRow);
    frag.appendChild(countSection);

    const stats = getStats();
    const statsRow = node("div", "quiz-stats-row");
    statsRow.appendChild(node("span", null, "题库 " + QUESTIONS.length + " 题"));
    statsRow.appendChild(node("span", null, "累计测验 " + (stats.attempts || 0) + " 次"));
    statsRow.appendChild(
      node(
        "span",
        null,
        typeof stats.bestPct === "number"
          ? "最佳正确率 " + stats.bestPct + "%（" + stats.bestCorrect + "/" + stats.bestTotal + "）"
          : "尚无测验记录"
      )
    );
    frag.appendChild(statsRow);

    const actualCount = countFor(state.scope, state.count);
    const startBtn = node("button", "primary quiz-start-btn", "开始测验（" + actualCount + " 题）");
    startBtn.type = "button";
    startBtn.setAttribute("data-quiz-start", "1");
    if (!actualCount) startBtn.disabled = true;
    frag.appendChild(startBtn);

    const hint = node(
      "p",
      "hint quiz-hint",
      "答题时可按数字键 1–4 选择答案、Enter 进入下一题；不会的题选错后会给出解析。"
    );
    frag.appendChild(hint);

    els.body.textContent = "";
    els.body.appendChild(frag);
    els.body.scrollTop = 0;
  }

  // ------------------------------------------------------------------- play

  function renderPlay() {
    const q = state.quiz[state.index];
    const total = state.quiz.length;
    const answer = state.answers[state.index];
    const answered = answer != null;
    const correctSoFar = state.answers.reduce((acc, val, idx) => {
      if (val != null && val === state.quiz[idx].answer) acc += 1;
      return acc;
    }, 0);

    els.title.textContent = "SNMP 知识小测验";
    els.sub.textContent = "第 " + (state.index + 1) + " / " + total + " 题 · " + (CAT_NAME[q.cat] || q.cat);

    const frag = document.createDocumentFragment();

    const top = node("div", "quiz-top");
    top.appendChild(node("span", "quiz-counter", "第 " + (state.index + 1) + " / " + total + " 题"));
    top.appendChild(node("span", "k-cat-pill", CAT_NAME[q.cat] || q.cat));
    top.appendChild(node("span", "quiz-live-score", "已答对 " + correctSoFar + " 题"));
    frag.appendChild(top);

    const progress = node("div", "quiz-progress");
    const bar = node("i");
    bar.style.width = Math.round(((state.index + (answered ? 1 : 0)) / total) * 100) + "%";
    progress.appendChild(bar);
    frag.appendChild(progress);

    frag.appendChild(node("h3", "quiz-question", q.q));

    const optionList = node("div", "quiz-options");
    const keys = ["A", "B", "C", "D", "E", "F"];
    q.options.forEach((text, idx) => {
      let cls = "quiz-option";
      if (answered) {
        cls += " disabled";
        if (idx === q.answer) cls += " correct";
        else if (idx === answer) cls += " wrong";
        else cls += " dim";
      }
      const btn = node("button", cls);
      btn.type = "button";
      btn.setAttribute("data-quiz-option", String(idx));
      if (answered) btn.disabled = true;
      btn.appendChild(node("span", "quiz-opt-key", keys[idx] || String(idx + 1)));
      btn.appendChild(node("span", "quiz-opt-text", text));
      if (answered && idx === q.answer) btn.appendChild(node("span", "quiz-opt-mark", "✓"));
      else if (answered && idx === answer) btn.appendChild(node("span", "quiz-opt-mark", "✕"));
      optionList.appendChild(btn);
    });
    frag.appendChild(optionList);

    if (answered) {
      const isCorrect = answer === q.answer;
      const feedback = node("div", "quiz-feedback " + (isCorrect ? "correct" : "wrong"));
      const head = node("div", "quiz-feedback-head");
      head.appendChild(node("strong", null, isCorrect ? "回答正确" : "回答错误"));
      const refBtn = node("button", "link-btn quiz-ref-btn", "查看相关知识点 →");
      refBtn.type = "button";
      refBtn.setAttribute("data-quiz-ref", q.ref || "");
      head.appendChild(refBtn);
      feedback.appendChild(head);
      feedback.appendChild(node("p", "quiz-explain", q.explain));
      if (!isCorrect) {
        feedback.appendChild(
          node("p", "quiz-correct-answer", "正确答案：" + keys[q.answer] + ". " + q.options[q.answer])
        );
      }
      frag.appendChild(feedback);
    }

    const actions = node("div", "quiz-actions");
    if (answered) {
      const nextBtn = node(
        "button",
        "primary",
        state.index === total - 1 ? "查看测验结果" : "下一题"
      );
      nextBtn.type = "button";
      nextBtn.setAttribute("data-quiz-next", "1");
      actions.appendChild(nextBtn);
      const tip = node("span", "muted small", "按 Enter 继续");
      actions.appendChild(tip);
    } else {
      actions.appendChild(node("span", "muted small", "选择一个答案后立即显示解析"));
    }
    frag.appendChild(actions);

    els.body.textContent = "";
    els.body.appendChild(frag);
    els.body.scrollTop = 0;
  }

  // ----------------------------------------------------------------- result

  function renderResult() {
    const r = state.result;
    if (!r) return;
    els.title.textContent = "测验结果";
    els.sub.textContent = "答对 " + r.correct + " / " + r.total + " 题 · 正确率 " + r.pct + "% · 用时 " + formatElapsed(r.elapsed);

    let verdict = "建议先读一遍 SNMP Guide 再测";
    if (r.pct >= 90) verdict = "SNMP 专家！协议细节掌握得很扎实";
    else if (r.pct >= 75) verdict = "基础扎实，个别细节再巩固一下";
    else if (r.pct >= 60) verdict = "基本及格，建议回顾错题与相关知识点";

    const frag = document.createDocumentFragment();

    const hero = node("div", "quiz-result-hero");
    const ring = node("div", "quiz-score-ring");
    ring.style.background =
      "conic-gradient(var(--accent) " + r.pct * 3.6 + "deg, var(--surface-3) 0deg)";
    const inner = node("div", "quiz-score-inner");
    inner.appendChild(node("strong", null, String(r.pct) + "%"));
    inner.appendChild(node("small", null, "正确率"));
    ring.appendChild(inner);
    hero.appendChild(ring);
    const heroCopy = node("div", "quiz-result-copy");
    heroCopy.appendChild(node("strong", null, verdict));
    heroCopy.appendChild(
      node("p", null, "答对 " + r.correct + " / " + r.total + " 题 · 用时 " + formatElapsed(r.elapsed))
    );
    const statLine = node("p", "quiz-result-stats");
    statLine.textContent =
      "累计测验 " +
      r.stats.attempts +
      " 次" +
      (typeof r.stats.bestPct === "number" ? " · 历史最佳 " + r.stats.bestPct + "%" : "");
    heroCopy.appendChild(statLine);
    hero.appendChild(heroCopy);
    frag.appendChild(hero);

    const actions = node("div", "quiz-result-actions");
    const retry = node("button", "primary", "再测一次");
    retry.type = "button";
    retry.setAttribute("data-quiz-restart", "1");
    const home = node("button", null, "更换范围/题量");
    home.type = "button";
    home.setAttribute("data-quiz-home", "1");
    const done = node("button", null, "完成");
    done.type = "button";
    done.setAttribute("data-quiz-close", "1");
    actions.appendChild(retry);
    actions.appendChild(home);
    actions.appendChild(done);
    frag.appendChild(actions);

    const reviewHead = node("div", "quiz-review-head");
    reviewHead.appendChild(node("h4", null, "答题回顾"));
    reviewHead.appendChild(node("span", "muted small", "共 " + state.quiz.length + " 题"));
    frag.appendChild(reviewHead);

    const review = node("div", "quiz-review");
    state.quiz.forEach((q, idx) => {
      const answer = state.answers[idx];
      const ok = answer === q.answer;
      const item = node("article", "quiz-review-item " + (ok ? "correct" : "wrong"));
      const itemHead = node("div", "quiz-review-item-head");
      itemHead.appendChild(node("span", "quiz-review-num", String(idx + 1)));
      itemHead.appendChild(node("span", "k-cat-pill", CAT_NAME[q.cat] || q.cat));
      itemHead.appendChild(node("span", "quiz-review-status " + (ok ? "ok" : "bad"), ok ? "正确" : "错误"));
      if (q.ref) {
        const refBtn = node("button", "link-btn quiz-ref-btn", "查看知识点");
        refBtn.type = "button";
        refBtn.setAttribute("data-quiz-ref", q.ref);
        itemHead.appendChild(refBtn);
      }
      item.appendChild(itemHead);
      item.appendChild(node("p", "quiz-review-q", q.q));
      const your = node("p", "quiz-review-answer");
      your.textContent =
        "你的答案：" +
        (answer == null ? "未作答" : String.fromCharCode(65 + answer) + ". " + q.options[answer]);
      item.appendChild(your);
      if (!ok) {
        const right = node("p", "quiz-review-answer correct-answer");
        right.textContent =
          "正确答案：" + String.fromCharCode(65 + q.answer) + ". " + q.options[q.answer];
        item.appendChild(right);
      }
      item.appendChild(node("p", "quiz-review-explain", q.explain));
      review.appendChild(item);
    });
    frag.appendChild(review);

    els.body.textContent = "";
    els.body.appendChild(frag);
    els.body.scrollTop = 0;
  }

  // ------------------------------------------------------------ transitions

  function render() {
    if (state.phase === "play") renderPlay();
    else if (state.phase === "result") renderResult();
    else renderSetup();
  }

  function startQuiz() {
    const pool = shuffle(poolFor(state.scope));
    const count = countFor(state.scope, state.count);
    state.quiz = pool.slice(0, count).map(prepareQuestion);
    state.index = 0;
    state.answers = new Array(state.quiz.length).fill(null);
    state.startedAt = Date.now();
    state.result = null;
    state.phase = "play";
    render();
  }

  function chooseOption(idx) {
    if (state.phase !== "play") return;
    if (state.answers[state.index] != null) return;
    const q = state.quiz[state.index];
    if (idx < 0 || idx >= q.options.length) return;
    state.answers[state.index] = idx;
    render();
    const nextBtn = els.body.querySelector("[data-quiz-next]");
    if (nextBtn) {
      try {
        nextBtn.focus({ preventScroll: true });
      } catch (err) {
        /* ignore */
      }
    }
  }

  function advance() {
    if (state.phase !== "play") return;
    if (state.answers[state.index] == null) return;
    if (state.index < state.quiz.length - 1) {
      state.index += 1;
      render();
    } else {
      finishQuiz();
    }
  }

  function finishQuiz() {
    const correct = state.quiz.reduce((acc, q, idx) => {
      return acc + (state.answers[idx] === q.answer ? 1 : 0);
    }, 0);
    const total = state.quiz.length;
    const elapsed = Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));
    const stats = recordStats(correct, total, elapsed);
    state.result = { correct, total, pct: pctOf(correct, total), elapsed, stats };
    state.phase = "result";
    render();
  }

  function openSetup() {
    state.phase = "setup";
    state.result = null;
    render();
  }

  function open() {
    state.phase = "setup";
    state.scope = "all";
    state.count = "10";
    state.result = null;
    updateQuizMeta();
    if (App.ui && App.ui.openModal) App.ui.openModal("quizModal");
    else if (els.modal) els.modal.hidden = false;
    render();
  }

  function gotoReference(entryId) {
    if (!entryId) return;
    if (App.ui && App.ui.closeModal) App.ui.closeModal("quizModal");
    else if (els.modal) els.modal.hidden = true;
    if (App.knowledge && App.knowledge.focusEntry) {
      setTimeout(() => App.knowledge.focusEntry(entryId), 40);
    }
  }

  function init() {
    els = {
      modal: el("quizModal"),
      title: el("quizTitle"),
      sub: el("quizSub"),
      body: el("quizBody"),
      guideBtn: el("guideQuizBtn"),
    };

    if (els.guideBtn) {
      els.guideBtn.addEventListener("click", open);
    }

    if (els.body) {
      els.body.addEventListener("click", (event) => {
        const target = event.target.closest("button");
        if (!target) return;
        if (target.hasAttribute("data-quiz-scope")) {
          state.scope = target.getAttribute("data-quiz-scope");
          render();
          return;
        }
        if (target.hasAttribute("data-quiz-count")) {
          state.count = target.getAttribute("data-quiz-count");
          renderSetup();
          return;
        }
        if (target.hasAttribute("data-quiz-start")) {
          startQuiz();
          return;
        }
        if (target.hasAttribute("data-quiz-option")) {
          chooseOption(parseInt(target.getAttribute("data-quiz-option"), 10));
          return;
        }
        if (target.hasAttribute("data-quiz-next")) {
          advance();
          return;
        }
        if (target.hasAttribute("data-quiz-restart")) {
          startQuiz();
          return;
        }
        if (target.hasAttribute("data-quiz-home")) {
          openSetup();
          return;
        }
        if (target.hasAttribute("data-quiz-close")) {
          if (App.ui && App.ui.closeModal) App.ui.closeModal("quizModal");
          return;
        }
        if (target.hasAttribute("data-quiz-ref")) {
          gotoReference(target.getAttribute("data-quiz-ref"));
        }
      });
    }

    if (!keyBound) {
      keyBound = true;
      document.addEventListener("keydown", (event) => {
        if (!els.modal || els.modal.hidden) return;
        if (state.phase !== "play") return;
        const tag = event.target && event.target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const key = event.key;
        if (key >= "1" && key <= "9") {
          const idx = parseInt(key, 10) - 1;
          if (state.answers[state.index] == null) {
            event.preventDefault();
            chooseOption(idx);
          }
          return;
        }
        if (key === "Enter") {
          if (state.answers[state.index] != null) {
            event.preventDefault();
            event.stopPropagation();
            advance();
          }
        }
      });
    }

    updateQuizMeta();
  }

  App.quiz = {
    init,
    open,
    getStats,
    getCount: () => QUESTIONS.length,
  };
})();

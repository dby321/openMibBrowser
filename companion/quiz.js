(function () {
  'use strict';
  const Companion = window.Companion;
  const quizData = (window.App && window.App.quizData) || { questions: [] };
  const QUESTIONS = quizData.questions;
  const guideData = (window.App && window.App.knowledgeData) || { categories: [] };
  const CATS = guideData.categories;
  const CAT_NAME = {};
  CATS.forEach(function (c) { CAT_NAME[c.id] = c.name; });
  const COUNTS = [
    { id: '10', label: '10 题' },
    { id: '20', label: '20 题' },
    { id: 'all', label: '全部' },
  ];

  const state = {
    phase: 'setup',
    scope: 'all',
    count: '10',
    quiz: [],
    index: 0,
    answers: [],
    startedAt: 0,
    result: null,
  };
  let els = {};

  function node(tag, className, text) {
    return Companion.node(tag, className, text);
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
    if (scope === 'all') return QUESTIONS.slice();
    return QUESTIONS.filter(function (q) { return q.cat === scope; });
  }

  function countFor(scope, count) {
    const pool = poolFor(scope);
    if (count === 'all') return pool.length;
    return Math.min(parseInt(count, 10) || 10, pool.length);
  }

  function prepareQuestion(q) {
    const shuffled = shuffle(q.options.map(function (text, idx) {
      return { text: text, correct: idx === q.answer };
    }));
    return {
      id: q.id,
      cat: q.cat,
      q: q.q,
      options: shuffled.map(function (item) { return item.text; }),
      answer: shuffled.findIndex(function (item) { return item.correct; }),
      explain: q.explain,
      ref: q.ref,
    };
  }

  function getStats() {
    const saved = Companion.store.get('quizStats', {});
    return saved && typeof saved === 'object' ? saved : {};
  }

  function updateMeta(stats) {
    const meta = Companion.el('guideQuizMeta');
    if (!meta) return;
    const s = stats || getStats();
    meta.textContent = typeof s.bestPct === 'number'
      ? QUESTIONS.length + ' 题 · 最佳 ' + s.bestPct + '%'
      : QUESTIONS.length + ' 题 · 即时解析';
  }

  function recordStats(correct, total, elapsedSec) {
    const stats = getStats();
    stats.attempts = (stats.attempts || 0) + 1;
    const pct = total ? Math.round((correct / total) * 100) : 0;
    if (typeof stats.bestPct !== 'number' || pct > stats.bestPct) {
      stats.bestPct = pct;
      stats.bestCorrect = correct;
      stats.bestTotal = total;
    }
    stats.lastPct = pct;
    stats.lastElapsed = elapsedSec;
    Companion.store.set('quizStats', stats);
    updateMeta(stats);
    return stats;
  }

  function formatElapsed(sec) {
    if (sec < 60) return sec + ' 秒';
    return Math.floor(sec / 60) + ' 分 ' + (sec % 60) + ' 秒';
  }

  function renderSetup() {
    els.title.textContent = 'SNMP 知识小测验';
    els.sub.textContent = '共 ' + QUESTIONS.length + ' 题 · 即时解析 · 错题回顾';
    const frag = document.createDocumentFragment();

    const hero = node('div', 'quiz-hero');
    hero.appendChild(node('span', 'quiz-hero-icon', '?'));
    const heroCopy = node('div', 'quiz-hero-copy');
    heroCopy.appendChild(node('strong', null, '用几道题快速检验 SNMP 掌握程度'));
    heroCopy.appendChild(node('p', null, '题目来自 SNMP 知识库的 ' + guideData.entries.length + ' 个知识点，覆盖协议基础、OID/MIB/BER、SNMPv3 安全与 Trap 运维。答完立即显示解析，并可跳回对应知识点。'));
    hero.appendChild(heroCopy);
    frag.appendChild(hero);

    const scopeSection = node('div', 'quiz-section');
    scopeSection.appendChild(node('span', 'field-label', '选择范围'));
    const scopeGrid = node('div', 'quiz-scope-grid');
    const scopeOptions = [{ id: 'all', name: '全部知识点' }].concat(CATS);
    scopeOptions.forEach(function (scope) {
      const btn = node('button', 'quiz-choice' + (state.scope === scope.id ? ' active' : ''));
      btn.type = 'button';
      btn.dataset.quizScope = scope.id;
      btn.setAttribute('aria-pressed', state.scope === scope.id ? 'true' : 'false');
      btn.appendChild(node('strong', null, scope.name));
      btn.appendChild(node('small', null, poolFor(scope.id).length + ' 题'));
      scopeGrid.appendChild(btn);
    });
    scopeSection.appendChild(scopeGrid);
    frag.appendChild(scopeSection);

    const countSection = node('div', 'quiz-section');
    countSection.appendChild(node('span', 'field-label', '题目数量'));
    const countRow = node('div', 'quiz-count-row');
    COUNTS.forEach(function (item) {
      const btn = node('button', 'quiz-count-btn' + (state.count === item.id ? ' active' : ''), item.label);
      btn.type = 'button';
      btn.dataset.quizCount = item.id;
      btn.setAttribute('aria-pressed', state.count === item.id ? 'true' : 'false');
      countRow.appendChild(btn);
    });
    countSection.appendChild(countRow);
    frag.appendChild(countSection);

    const stats = getStats();
    const statsRow = node('div', 'quiz-stats-row');
    statsRow.appendChild(node('span', null, '题库 ' + QUESTIONS.length + ' 题'));
    statsRow.appendChild(node('span', null, '累计测验 ' + (stats.attempts || 0) + ' 次'));
    statsRow.appendChild(node('span', null, typeof stats.bestPct === 'number'
      ? '最佳正确率 ' + stats.bestPct + '%（' + stats.bestCorrect + '/' + stats.bestTotal + '）'
      : '尚无测验记录'));
    frag.appendChild(statsRow);

    const actual = countFor(state.scope, state.count);
    const startBtn = node('button', 'primary quiz-start-btn', '开始测验（' + actual + ' 题）');
    startBtn.type = 'button';
    startBtn.dataset.quizStart = '1';
    if (!actual) startBtn.disabled = true;
    frag.appendChild(startBtn);
    frag.appendChild(node('p', 'hint quiz-hint', '答题时可按数字键 1–4 选择答案、Enter 进入下一题；不会的题选错后会给出解析。'));

    els.body.textContent = '';
    els.body.appendChild(frag);
  }

  function renderPlay() {
    const q = state.quiz[state.index];
    const total = state.quiz.length;
    const answer = state.answers[state.index];
    const answered = answer != null;
    const correctSoFar = state.answers.reduce(function (acc, val, idx) {
      return acc + (val != null && val === state.quiz[idx].answer ? 1 : 0);
    }, 0);

    els.title.textContent = 'SNMP 知识小测验';
    els.sub.textContent = '第 ' + (state.index + 1) + ' / ' + total + ' 题 · ' + (CAT_NAME[q.cat] || q.cat);

    const frag = document.createDocumentFragment();
    const top = node('div', 'quiz-top');
    top.appendChild(node('span', 'quiz-counter', '第 ' + (state.index + 1) + ' / ' + total + ' 题'));
    top.appendChild(node('span', 'k-cat-pill', CAT_NAME[q.cat] || q.cat));
    top.appendChild(node('span', 'quiz-live-score', '已答对 ' + correctSoFar + ' 题'));
    frag.appendChild(top);

    const progress = node('div', 'quiz-progress');
    const bar = node('i');
    bar.style.width = Math.round(((state.index + (answered ? 1 : 0)) / total) * 100) + '%';
    progress.appendChild(bar);
    frag.appendChild(progress);

    frag.appendChild(node('h3', 'quiz-question', q.q));

    const optionList = node('div', 'quiz-options');
    const keys = ['A', 'B', 'C', 'D', 'E', 'F'];
    q.options.forEach(function (text, idx) {
      let cls = 'quiz-option';
      if (answered) {
        cls += ' disabled';
        if (idx === q.answer) cls += ' correct';
        else if (idx === answer) cls += ' wrong';
        else cls += ' dim';
      }
      const btn = node('button', cls);
      btn.type = 'button';
      btn.dataset.quizOption = String(idx);
      if (answered) btn.disabled = true;
      btn.appendChild(node('span', 'quiz-opt-key', keys[idx] || String(idx + 1)));
      btn.appendChild(node('span', 'quiz-opt-text', text));
      if (answered && idx === q.answer) btn.appendChild(node('span', 'quiz-opt-mark', '✓'));
      else if (answered && idx === answer) btn.appendChild(node('span', 'quiz-opt-mark', '✕'));
      optionList.appendChild(btn);
    });
    frag.appendChild(optionList);

    if (answered) {
      const isCorrect = answer === q.answer;
      const feedback = node('div', 'quiz-feedback ' + (isCorrect ? 'correct' : 'wrong'));
      const head = node('div', 'quiz-feedback-head');
      head.appendChild(node('strong', null, isCorrect ? '回答正确' : '回答错误'));
      const refBtn = node('button', 'link-btn quiz-ref-btn', '查看相关知识点 →');
      refBtn.type = 'button';
      refBtn.dataset.quizRef = q.ref || '';
      head.appendChild(refBtn);
      feedback.appendChild(head);
      feedback.appendChild(node('p', 'quiz-explain', q.explain));
      if (!isCorrect) {
        feedback.appendChild(node('p', 'quiz-correct-answer', '正确答案：' + keys[q.answer] + '. ' + q.options[q.answer]));
      }
      frag.appendChild(feedback);
    }

    const actions = node('div', 'quiz-actions');
    if (answered) {
      const nextBtn = node('button', 'primary', state.index === total - 1 ? '查看测验结果' : '下一题');
      nextBtn.type = 'button';
      nextBtn.dataset.quizNext = '1';
      actions.appendChild(nextBtn);
      actions.appendChild(node('span', 'muted small', '按 Enter 继续'));
    } else {
      actions.appendChild(node('span', 'muted small', '选择一个答案后立即显示解析'));
    }
    frag.appendChild(actions);

    els.body.textContent = '';
    els.body.appendChild(frag);
  }

  function renderResult() {
    const r = state.result;
    if (!r) return;
    els.title.textContent = '测验结果';
    els.sub.textContent = '答对 ' + r.correct + ' / ' + r.total + ' 题 · 正确率 ' + r.pct + '% · 用时 ' + formatElapsed(r.elapsed);

    let verdict = '建议先读一遍 SNMP 知识库再测';
    if (r.pct >= 90) verdict = 'SNMP 专家！协议细节掌握得很扎实';
    else if (r.pct >= 75) verdict = '基础扎实，个别细节再巩固一下';
    else if (r.pct >= 60) verdict = '基本及格，建议回顾错题与相关知识点';

    const frag = document.createDocumentFragment();
    const hero = node('div', 'quiz-result-hero');
    const ring = node('div', 'quiz-score-ring');
    ring.style.background = 'conic-gradient(var(--accent) ' + (r.pct * 3.6) + 'deg, var(--surface-3) 0deg)';
    const inner = node('div', 'quiz-score-inner');
    inner.appendChild(node('strong', null, String(r.pct) + '%'));
    inner.appendChild(node('small', null, '正确率'));
    ring.appendChild(inner);
    hero.appendChild(ring);

    const copy = node('div', 'quiz-result-copy');
    copy.appendChild(node('strong', null, verdict));
    copy.appendChild(node('p', null, '答对 ' + r.correct + ' / ' + r.total + ' 题 · 用时 ' + formatElapsed(r.elapsed)));
    copy.appendChild(node('p', 'quiz-result-stats', '累计测验 ' + r.stats.attempts + ' 次' + (typeof r.stats.bestPct === 'number' ? ' · 历史最佳 ' + r.stats.bestPct + '%' : '')));
    hero.appendChild(copy);
    frag.appendChild(hero);

    const actions = node('div', 'quiz-result-actions');
    const retry = node('button', 'primary', '再测一次');
    retry.type = 'button';
    retry.dataset.quizRestart = '1';
    const home = node('button', null, '更换范围/题量');
    home.type = 'button';
    home.dataset.quizHome = '1';
    const done = node('button', null, '返回知识库');
    done.type = 'button';
    done.dataset.quizGuide = '1';
    actions.append(retry, home, done);
    frag.appendChild(actions);

    const reviewHead = node('div', 'quiz-review-head');
    reviewHead.appendChild(node('h4', null, '答题回顾'));
    reviewHead.appendChild(node('span', 'muted small', '共 ' + state.quiz.length + ' 题'));
    frag.appendChild(reviewHead);

    const review = node('div', 'quiz-review');
    state.quiz.forEach(function (q, idx) {
      const answer = state.answers[idx];
      const ok = answer === q.answer;
      const item = node('article', 'quiz-review-item ' + (ok ? 'correct' : 'wrong'));
      const head = node('div', 'quiz-review-item-head');
      head.appendChild(node('span', 'quiz-review-num', String(idx + 1)));
      head.appendChild(node('span', 'k-cat-pill', CAT_NAME[q.cat] || q.cat));
      head.appendChild(node('span', 'quiz-review-status ' + (ok ? 'ok' : 'bad'), ok ? '正确' : '错误'));
      if (q.ref) {
        const refBtn = node('button', 'link-btn quiz-ref-btn', '查看知识点');
        refBtn.type = 'button';
        refBtn.dataset.quizRef = q.ref;
        head.appendChild(refBtn);
      }
      item.appendChild(head);
      item.appendChild(node('p', 'quiz-review-q', q.q));
      item.appendChild(node('p', 'quiz-review-answer', '你的答案：' + (answer == null ? '未作答' : String.fromCharCode(65 + answer) + '. ' + q.options[answer])));
      if (!ok) {
        item.appendChild(node('p', 'quiz-review-answer correct-answer', '正确答案：' + String.fromCharCode(65 + q.answer) + '. ' + q.options[q.answer]));
      }
      item.appendChild(node('p', 'quiz-review-explain', q.explain));
      review.appendChild(item);
    });
    frag.appendChild(review);

    els.body.textContent = '';
    els.body.appendChild(frag);
  }

  function render() {
    if (state.phase === 'play') renderPlay();
    else if (state.phase === 'result') renderResult();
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
    state.phase = 'play';
    render();
  }

  function chooseOption(idx) {
    if (state.phase !== 'play') return;
    if (state.answers[state.index] != null) return;
    const q = state.quiz[state.index];
    if (idx < 0 || idx >= q.options.length) return;
    state.answers[state.index] = idx;
    render();
    const nextBtn = els.body.querySelector('[data-quiz-next]');
    if (nextBtn) {
      try { nextBtn.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    }
  }

  function advance() {
    if (state.phase !== 'play') return;
    if (state.answers[state.index] == null) return;
    if (state.index < state.quiz.length - 1) {
      state.index += 1;
      render();
    } else {
      finishQuiz();
    }
  }

  function finishQuiz() {
    const correct = state.quiz.reduce(function (acc, q, idx) {
      return acc + (state.answers[idx] === q.answer ? 1 : 0);
    }, 0);
    const total = state.quiz.length;
    const elapsed = Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));
    const stats = recordStats(correct, total, elapsed);
    state.result = { correct: correct, total: total, pct: total ? Math.round((correct / total) * 100) : 0, elapsed: elapsed, stats: stats };
    state.phase = 'result';
    render();
  }

  function onBodyClick(event) {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.quizScope) {
      state.scope = target.dataset.quizScope;
      render();
      return;
    }
    if (target.dataset.quizCount) {
      state.count = target.dataset.quizCount;
      render();
      return;
    }
    if (target.dataset.quizStart) {
      startQuiz();
      return;
    }
    if (target.dataset.quizOption != null) {
      chooseOption(parseInt(target.dataset.quizOption, 10));
      return;
    }
    if (target.dataset.quizNext) {
      advance();
      return;
    }
    if (target.dataset.quizRestart) {
      startQuiz();
      return;
    }
    if (target.dataset.quizHome) {
      state.phase = 'setup';
      state.result = null;
      render();
      return;
    }
    if (target.dataset.quizGuide) {
      Companion.switchTab('guide');
      return;
    }
    if (target.dataset.quizRef) {
      Companion.guide.focusEntry(target.dataset.quizRef);
    }
  }

  function init() {
    els = {
      title: Companion.el('quizTitle'),
      sub: Companion.el('quizSub'),
      body: Companion.el('quizBody'),
    };
    if (els.body) els.body.addEventListener('click', onBodyClick);
    document.addEventListener('keydown', function (event) {
      const panel = Companion.el('panel-quiz');
      if (!panel || !panel.classList.contains('active')) return;
      if (state.phase !== 'play') return;
      const tag = event.target && event.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key >= '1' && event.key <= '9') {
        if (state.answers[state.index] == null) {
          event.preventDefault();
          chooseOption(parseInt(event.key, 10) - 1);
        }
        return;
      }
      if (event.key === 'Enter' && state.answers[state.index] != null) {
        event.preventDefault();
        advance();
      }
    });
    updateMeta();
    render();
  }

  Companion.quiz = { init: init, render: render };
})();

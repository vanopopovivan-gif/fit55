/* Зарядка 55+ — офлайн-приложение. Все отметки хранятся только в localStorage. */
(function () {
  'use strict';

  var LS_KEY = 'fit55-v1';
  var DEFAULT_SETTINGS = {
    program: 'daily', week: 1, tempo: 'обычный', sound: true, vibe: true, voice: false, dark: null
  };
  var TEMPO = { 'обычный': 1, 'медленный': 1.25, 'быстрый': 0.85 };

  var state = load();
  var session = null;      // текущая тренировка
  var timer = null;        // id интервала
  var paused = false;
  var audioCtx = null;

  /* ---------------- Хранилище ---------------- */
  function load() {
    var s = { settings: Object.assign({}, DEFAULT_SETTINGS), days: {}, dates: {}, history: [], sections: {} };
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        if (p && typeof p === 'object') {
          s.settings = Object.assign({}, DEFAULT_SETTINGS, p.settings || {});
          s.days = p.days || {};
          s.dates = p.dates || {};
          s.history = Array.isArray(p.history) ? p.history : [];
          s.sections = p.sections || {};
        }
      }
    } catch (e) { /* испорченные данные — начинаем с нуля */ }
    return s;
  }
  function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { } }
  function todayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* ---------------- DOM ---------------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  /* ---------------- Навигация ---------------- */
  function showView(name) {
    document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.view === name); });
    window.scrollTo(0, 0);
    if (name === 'more') renderProgress();
    if (name === 'program') renderProgram();
    if (name === 'catalog') renderCatalog();
    if (name === 'state') renderState();
  }
  document.querySelectorAll('.tab').forEach(function (t) {
    t.addEventListener('click', function () { showView(t.dataset.view); });
  });

  /* ---------------- Тема ---------------- */
  function applyTheme() {
    var dark = state.settings.dark;
    if (dark === null || dark === undefined) {
      dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    $('setDark').checked = !!dark;
  }
  $('themeBtn').addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme') === 'dark';
    state.settings.dark = !cur; save(); applyTheme();
  });

  /* ---------------- Звук ---------------- */
  function beep(kind) {
    if (!state.settings.sound) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.connect(g); g.connect(audioCtx.destination);
      var t = audioCtx.currentTime;
      if (kind === 'end') { o.frequency.setValueAtTime(880, t); o.frequency.setValueAtTime(660, t + 0.18); g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(0.25, t + 0.02); g.gain.linearRampToValueAtTime(0.001, t + 0.4); o.start(t); o.stop(t + 0.42); }
      else { o.frequency.setValueAtTime(520, t); g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(0.18, t + 0.02); g.gain.linearRampToValueAtTime(0.001, t + 0.18); o.start(t); o.stop(t + 0.2); }
    } catch (e) { /* звук недоступен */ }
  }
  function vibrate(ms) {
    if (!state.settings.vibe) return;
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { }
  }
  function say(text) {
    if (!state.settings.voice) return;
    try {
      if (!window.speechSynthesis) return;
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'ru-RU'; u.rate = 0.95;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch (e) { }
  }

  /* ---------------- Программа ---------------- */
  function prog() { return PROGRAMS[state.settings.program] || PROGRAMS.daily; }
  function weekIndex() {
    var n = prog().weeks.length;
    return Math.min(Math.max(1, state.settings.week || 1), n) - 1;
  }
  function dayKey(weekNo, dow) { return 'w' + weekNo + '-' + dow; }
  function isDone(weekNo, dow) { return !!state.days[dayKey(weekNo, dow)]; }

  function renderProgram() {
    var p = prog();
    document.querySelectorAll('#progSeg .seg-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.prog === state.settings.program);
    });
    $('progNote').textContent = p.subtitle + '. ' + p.title + '. ' +
      'Если упражнение даётся легко и без боли — продолжайте. Если тяжело — остановитесь и сделайте мягкую зарядку из раздела «Как я себя чувствую».';

    var wi = weekIndex(), week = p.weeks[wi];
    $('weekLabel').textContent = p.weeks.length > 1 ? ('Неделя ' + week.title.replace(/^Неделя \d+\.\s*/, '')) : week.title;
    $('weekTitle').textContent = '';

    var list = $('dayList'); list.innerHTML = '';
    week.days.forEach(function (day) {
      var done = isDone(week.title, day.dow);
      var box = el('div', 'day' + (done ? ' done' : ''));
      var reps = 0, sec = 0;
      day.items.forEach(function (it) {
        reps += it.sets * it.reps;
        sec += it.sets * it.reps * (it.hold + Math.min(it.rest, 15));
      });
      var head = el('div', 'day-head');
      head.appendChild(el('div', 'day-dow', DOW_FULL[day.dow]));
      var btn = el('button', 'small-btn primary', done ? '✓ Сделано' : 'Начать');
      btn.style.maxWidth = '150px';
      btn.addEventListener('click', function () { startSession(day.items, day.label); });
      head.appendChild(btn);
      box.appendChild(head);
      box.appendChild(el('div', 'day-sum', day.label + ' · упражнений: ' + day.items.length + ' · повторений: ' + reps + ' · примерно ' + Math.round(sec / 60) + ' мин'));
      day.items.forEach(function (it) {
        var b = ex(it.ex);
        var line = el('div', 'item-line');
        line.innerHTML = '<b>' + esc(b.name) + '</b> — ' + it.sets + ' подхода по ' + it.reps + ' раз<br><span class="muted small">' +
          esc(b.mode) + ' · по ' + it.hold + ' сек, пауза ' + it.rest + ' сек' + (it.note ? ' · ' + esc(it.note) : '') + '</span>';
        box.appendChild(line);
      });
      var mark = el('button', 'small-btn', done ? 'Снять отметку' : 'Отметить как сделанное');
      mark.style.marginTop = '8px';
      mark.addEventListener('click', function () { toggleDay(week.title, day.dow, day.items); });
      box.appendChild(mark);
      list.appendChild(box);
    });
    updateStats();
  }

  document.querySelectorAll('#progSeg .seg-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      state.settings.program = b.dataset.prog;
      state.settings.week = 1;
      save(); renderProgram();
    });
  });
  $('weekPrev').addEventListener('click', function () {
    state.settings.week = Math.max(1, weekIndex() + 1);
    save(); renderProgram();
  });
  $('weekNext').addEventListener('click', function () {
    state.settings.week = Math.min(prog().weeks.length, weekIndex() + 2);
    save(); renderProgram();
  });

  function toggleDay(weekTitle, dow, items) {
    var key = dayKey(weekTitle, dow);
    if (state.days[key]) {
      delete state.days[key];
      state.dates[todayKey()] = false;
      delete state.dates[todayKey()];
    } else {
      state.days[key] = true;
      state.dates[todayKey()] = true;
      state.history.unshift({ at: Date.now(), label: 'Зарядка по программе' });
      if (items) countSections(items);
    }
    save(); renderProgram();
    if ($('view-more').classList.contains('active')) renderProgress();
  }

  function countSections(items) {
    items.forEach(function (it) {
      var b = ex(it.ex);
      if (!b) return;
      state.sections[b.sec] = (state.sections[b.sec] || 0) + it.sets * it.reps;
    });
  }

  /* ---------------- Статистика ---------------- */
  function totalSessions() {
    var p = prog(), n = 0;
    p.weeks.forEach(function (w) { w.days.forEach(function (d) { if (d.kind !== 2) n++; }); });
    return n;
  }
  function doneSessions() {
    var p = prog(), n = 0;
    p.weeks.forEach(function (w) { w.days.forEach(function (d) { if (d.kind !== 2 && isDone(w.title, d.dow)) n++; }); });
    return n;
  }
  function streak() {
    var n = 0, d = new Date();
    for (var i = 0; i < 400; i++) {
      if (state.dates[todayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
      else if (i === 0) { d.setDate(d.getDate() - 1); }
      else break;
    }
    return n;
  }
  function updateStats() {
    var pct = totalSessions() ? Math.round(doneSessions() / totalSessions() * 100) : 0;
    $('progPct').textContent = pct + '%';
    $('progStreak').textContent = streak();
    $('progTotal').textContent = state.history.length;
  }

  /* ---------------- Каталог ---------------- */
  var catSec = 'все';
  function renderCatalog() {
    $('catCount').textContent = 'Всего упражнений: ' + EXERCISES.length + '. Нажмите на упражнение — внутри пошаговая инструкция с картинкой.';
    var wrap = $('secList'); wrap.innerHTML = '';
    SECTIONS.forEach(function (sec) {
      if (catSec !== 'все' && catSec !== sec.id) return;
      var block = el('div', 'sec-block');
      block.appendChild(el('h3', null, sec.icon + ' ' + sec.name));
      block.appendChild(el('p', 'sec-desc', sec.desc));
      EXERCISES.filter(function (e) { return e.sec === sec.id; }).forEach(function (e) {
        block.appendChild(exCard(e));
      });
      wrap.appendChild(block);
    });
    var sit = $('sitList'); sit.innerHTML = '';
    EXERCISES.filter(function (e) { return e.sec === 'sit'; }).forEach(function (e) {
      sit.appendChild(quickRow(e));
    });
  }

  function exCard(e) {
    var card = el('div', 'ex-card');
    var top = el('div', 'ex-top');
    top.appendChild(el('div', 'ex-name', e.name));
    top.appendChild(el('div', 'badge', e.level === 'легко' ? 'Легко' : 'Средне'));
    card.appendChild(top);
    card.appendChild(el('div', 'ex-meta', e.mode + ' · ' + e.sets + ' подхода по ' + e.reps + ' раз · ' + e.time));
    var fig = el('figure', 'ex-fig');
    var img = el('img');
    img.src = e.img; img.alt = e.name; img.loading = 'lazy';
    img.addEventListener('click', function () { lightbox(e); });
    fig.appendChild(img);
    fig.appendChild(el('figcaption', 'ex-figcap', 'Как выглядит упражнение'));
    card.appendChild(fig);
    var btn = el('button', 'small-btn primary', 'Как делать и запустить');
    btn.style.width = '100%';
    btn.addEventListener('click', function () { openEx(e); });
    card.appendChild(btn);
    return card;
  }

  function quickRow(e) {
    var b = el('button', 'quick');
    var img = el('img', 'quick-thumb');
    img.src = e.img; img.alt = '';
    b.appendChild(img);
    var box = el('div');
    box.appendChild(el('div', null, e.name));
    box.appendChild(el('small', null, e.mode + ' · ' + e.sets + ' × ' + e.reps));
    b.appendChild(box);
    b.addEventListener('click', function () { openEx(e); });
    return b;
  }

  function openEx(e) {
    var body = $('modalBody'); body.innerHTML = '';
    var fig = el('figure', 'ex-fig');
    var img = el('img'); img.src = e.img; img.alt = e.name;
    fig.appendChild(img);
    body.appendChild(fig);
    body.appendChild(el('p', 'muted small', e.mode + ' · сложность: ' + (e.level === 'легко' ? 'легко' : 'средне') + ' · ' + e.time));
    body.appendChild(el('p', null, e.intro));
    body.appendChild(el('h3', null, 'Как делать'));
    var ol = el('ol', 'steps');
    e.steps.forEach(function (s) { ol.appendChild(el('li', null, s)); });
    body.appendChild(ol);
    body.appendChild(el('h3', null, 'Сколько и как часто'));
    body.appendChild(el('p', null, 'Подходов: ' + e.sets + '. Повторов в подходе: ' + e.reps + '. Держим по ' + e.hold + ' секунд, пауза ' + e.rest + ' секунд. Всего примерно ' + e.time + '.'));
    body.appendChild(el('h3', null, 'Дыхание'));
    body.appendChild(el('p', null, e.breath));
    body.appendChild(el('h3', null, 'Типичные ошибки'));
    var ul = el('ul', 'tips');
    e.mistakes.forEach(function (m) { ul.appendChild(el('li', null, m)); });
    body.appendChild(ul);
    body.appendChild(el('h3', null, 'Когда остановиться'));
    body.appendChild(el('p', null, e.caution));
    $('modalTitle').textContent = e.name;
    $('modal').hidden = false;
    $('modalOk').onclick = function () { $('modal').hidden = true; };
    $('modalOk').textContent = 'Запустить таймер';
    $('modalOk').onclick = function () {
      $('modal').hidden = true;
      startSession([{ ex: e.id, sets: e.sets, reps: e.reps, hold: e.hold, rest: e.rest, note: null }], e.name);
    };
  }
  $('modalClose').addEventListener('click', function () { $('modal').hidden = true; });
  $('modal').addEventListener('click', function (ev) { if (ev.target === $('modal')) $('modal').hidden = true; });

  function lightbox(e) {
    var lb = el('div', 'lightbox');
    var img = el('img'); img.src = e.img; img.alt = e.name;
    lb.appendChild(img);
    lb.appendChild(el('div', 'lightbox-cap', '<b>' + esc(e.name) + '</b><br>' + esc(e.mode) + ' · ' + esc(e.intro)));
    var close = el('button', 'lightbox-close', '✕');
    close.addEventListener('click', function () { document.body.removeChild(lb); });
    lb.appendChild(close);
    document.body.appendChild(lb);
  }

  /* ---------------- Состояния ---------------- */
  function renderState() {
    var wrap = $('stateList'); wrap.innerHTML = '';
    CONDITIONS.forEach(function (c) {
      var card = el('div', 'state-card');
      var head = el('div', 'state-head');
      head.appendChild(el('div', 'state-name', c.icon + ' ' + c.name));
      var btn = el('button', 'small-btn primary', 'Начать');
      btn.addEventListener('click', function () {
        var items = c.ids.map(function (id) {
          var b = ex(id);
          return { ex: id, sets: 1, reps: Math.min(b.reps, 10), hold: b.hold, rest: b.rest, note: null };
        });
        startSession(items, c.name);
      });
      head.appendChild(btn);
      card.appendChild(head);
      card.appendChild(el('p', 'state-text', c.text));
      var list = el('div', 'quick-list');
      c.ids.forEach(function (id) {
        var b = ex(id);
        if (!b) return;
        list.appendChild(quickRow(b));
      });
      card.appendChild(list);
      wrap.appendChild(card);
    });
    var dl = $('disclaimerList'); dl.innerHTML = '';
    DISCLAIMER.forEach(function (t) { dl.appendChild(el('li', null, t)); });
  }

  /* ---------------- Таймер ---------------- */
  function buildPhases(items) {
    var phases = [];
    items.forEach(function (it) {
      var b = ex(it.ex);
      for (var s = 0; s < it.sets; s++) {
        for (var r = 0; r < it.reps; r++) {
          phases.push({
            type: 'work', ex: it.ex, name: b.name, dur: it.hold,
            label: 'Делаем: ' + b.name,
            sub: 'Подход ' + (s + 1) + ' из ' + it.sets + ', повтор ' + (r + 1) + ' из ' + it.reps,
            note: it.note || b.breath
          });
          var lastRep = r === it.reps - 1;
          var lastSet = s === it.sets - 1;
          if (!lastRep) phases.push({ type: 'rest', ex: it.ex, name: b.name, dur: Math.min(it.rest, 15), label: 'Пауза, отдыхаем', sub: 'Дышим спокойно' });
          else if (!lastSet) phases.push({ type: 'rest', ex: it.ex, name: b.name, dur: it.rest, label: 'Перерыв между подходами', sub: 'Можно попить воды' });
        }
      }
    });
    return phases;
  }

  function startSession(items, title) {
    session = { items: items, title: title || 'Зарядка', phases: buildPhases(items), idx: 0, left: 0, total: 0, weekTitle: null };
    var tot = 0;
    session.phases.forEach(function (p) { tot += p.dur; });
    session.total = tot;
    showView('timer');
    preparePhase();
  }

  function preparePhase() {
    stopTimer();
    var p = session.phases[session.idx];
    if (!p) { finishSession(); return; }
    session.left = Math.max(3, Math.round(p.dur * (TEMPO[state.settings.tempo] || 1)));
    renderPhase();
    beep('tick');
    vibrate(150);
    say(p.label + '. ' + p.sub);
    timer = setInterval(tick, 1000);
  }

  function renderPhase() {
    var p = session.phases[session.idx];
    $('timerEx').textContent = session.title + ' — ' + p.name;
    $('timerPhase').textContent = p.label + ' · ' + p.sub;
    $('timerCount').textContent = session.left;
    var exIds = session.items.map(function (it) { return it.ex; });
    var exNo = exIds.indexOf(p.ex) + 1;
    $('timerRep').textContent = 'Упражнение ' + exNo + ' из ' + session.items.length +
      ' · шаг ' + (session.idx + 1) + ' из ' + session.phases.length;
    $('timerTotal').textContent = 'Всего примерно ' + Math.round(session.total / 60) + ' мин';
    var done = session.total - remainingTotal();
    $('timerBar').style.width = Math.max(0, Math.min(100, Math.round(done / session.total * 100))) + '%';
    var img = $('timerImg');
    var b = ex(p.ex);
    if (b) { img.src = b.img; img.alt = b.name; img.style.display = 'block'; } else img.style.display = 'none';
    var steps = $('timerSteps'); steps.innerHTML = '';
    if (b) {
      steps.appendChild(el('p', 'muted small', b.intro));
      var ol = el('ol', 'steps');
      b.steps.forEach(function (s) { ol.appendChild(el('li', null, s)); });
      steps.appendChild(ol);
      steps.appendChild(el('p', null, '<b>Дыхание:</b> ' + esc(b.breath)));
      steps.appendChild(el('p', 'muted small', '<b>Если болит:</b> ' + esc(b.caution)));
    }
  }

  function remainingTotal() {
    var left = session.left;
    for (var i = session.idx + 1; i < session.phases.length; i++) left += session.phases[i].dur;
    return left;
  }

  function tick() {
    if (paused) return;
    session.left--;
    if (session.left <= 0) {
      var p = session.phases[session.idx];
      beep('end'); vibrate(300);
      session.idx++;
      if (session.idx >= session.phases.length) { finishSession(); return; }
      preparePhase();
      return;
    }
    if (session.left <= 3) beep('tick');
    renderPhase();
  }

  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  $('timerStart').addEventListener('click', function () {
    if (!session) { renderQuickList(); say('Выберите упражнение'); return; }
    if (!timer) { paused = false; preparePhase(); }
  });
  $('timerPause').addEventListener('click', function () {
    if (!timer) return;
    paused = !paused;
    $('timerPhase').textContent = paused ? 'Пауза — нажмите «Продолжить»' : $('timerPhase').textContent;
  });
  $('timerNext').addEventListener('click', function () {
    if (!session) return;
    session.idx++;
    if (session.idx >= session.phases.length) { finishSession(); return; }
    preparePhase();
  });
  $('timerStop').addEventListener('click', function () {
    stopTimer();
    session = null;
    $('timerEx').textContent = 'Тренировка не выбрана';
    $('timerPhase').textContent = 'Нажмите «Старт» после выбора упражнения';
    $('timerCount').textContent = '--';
    $('timerBar').style.width = '0';
    $('timerImg').style.display = 'none';
  });

  function finishSession() {
    stopTimer();
    var title = session ? session.title : 'Зарядка';
    var items = session ? session.items : [];
    state.dates[todayKey()] = true;
    state.history.unshift({ at: Date.now(), label: title, count: items.length });
    countSections(items);
    // отметка дня программы, если совпадает
    var p = prog(), wi = weekIndex(), week = p.weeks[wi];
    week.days.forEach(function (d) {
      if (d.items.length === items.length && d.items[0] && d.items[0].ex === items[0].ex && d.label === title) {
        state.days[dayKey(week.title, d.dow)] = true;
      }
    });
    save();
    session = null;
    $('timerEx').textContent = 'Зарядка закончена!';
    $('timerPhase').textContent = 'Молодец. Отдохните и выпейте воды.';
    $('timerCount').textContent = '✓';
    $('timerBar').style.width = '100%';
    beep('end'); vibrate([200, 100, 200]);
    say('Зарядка закончена. Молодец!');
    updateStats();
  }

  /* ---------------- Свободный список ---------------- */
  function renderQuickList() {
    var list = $('quickList'); list.innerHTML = '';
    EXERCISES.slice(0, 12).forEach(function (e) { list.appendChild(quickRow(e)); });
    var all = el('button', 'small-btn', 'Показать все упражнения');
    all.addEventListener('click', function () { showView('catalog'); });
    list.appendChild(all);
  }

  /* ---------------- Прогресс ---------------- */
  function renderProgress() {
    $('pgDone').textContent = state.history.length;
    $('pgStreak').textContent = streak();
    var pct = totalSessions() ? Math.round(doneSessions() / totalSessions() * 100) : 0;
    $('pgPct').textContent = pct + '%';

    var grid = $('grid'); grid.innerHTML = '';
    var p = prog(), wi = weekIndex(), week = p.weeks[wi];
    ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].forEach(function (d) {
      grid.appendChild(el('div', 'cell head', d));
    });
    week.days.forEach(function (d) {
      var c = el('div', 'cell' + (isDone(week.title, d.dow) ? ' done' : '') + (d.kind === 2 ? ' rest' : ''), DOW[d.dow]);
      grid.appendChild(c);
    });

    var ss = $('secStats'); ss.innerHTML = '';
    var max = 0;
    SECTIONS.forEach(function (s) { max = Math.max(max, state.sections[s.id] || 0); });
    SECTIONS.forEach(function (s) {
      var v = state.sections[s.id] || 0;
      var row = el('div', 'sec-stat');
      row.appendChild(el('span', null, s.icon + ' ' + s.short));
      var bar = el('div', 'sec-bar');
      var i = el('i'); i.style.width = (max ? Math.round(v / max * 100) : 0) + '%';
      bar.appendChild(i); row.appendChild(bar);
      row.appendChild(el('span', null, String(v)));
      ss.appendChild(row);
    });

    var hl = $('histList'); hl.innerHTML = '';
    if (!state.history.length) hl.appendChild(el('p', 'muted small', 'Пока пусто. Сделайте первую зарядку — здесь появится история.'));
    state.history.slice(0, 40).forEach(function (h) {
      var d = new Date(h.at);
      var row = el('div', 'hist-row');
      row.appendChild(el('span', null, h.label));
      row.appendChild(el('span', 'muted', d.toLocaleDateString('ru-RU') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')));
      hl.appendChild(row);
    });
  }

  /* ---------------- Справка ---------------- */
  function renderHelp() {
    var h = $('helpBody'); h.innerHTML = '';
    var ol = el('ol', 'steps');
    [
      'Откройте «Программа» и выберите: каждый день, 4 недели или 8 недель.',
      'В дне недели нажмите «Начать» — откроется тренировка с картинкой и таймером.',
      'Смотрите на картинку и выполняйте движения по шагам. Таймер сам отсчитает время и перейдёт к следующему упражнению.',
      'Когда тренировка закончится, отметка «сделано» появится автоматически. Серия дней и статистика — в разделе «Ещё».',
      'Что-то болит или нет сил? Откройте вкладку «Как я себя чувствую» и выберите подходящую подборку.',
      'Боли в суставах, головокружение, одышка — повод прекратить занятие и обратиться к врачу.'
    ].forEach(function (s) { ol.appendChild(el('li', null, s)); });
    h.appendChild(ol);
    var ul = el('ul', 'tips');
    DISCLAIMER.forEach(function (t) { ul.appendChild(el('li', null, t)); });
    h.appendChild(ul);
  }

  /* ---------------- Настройки ---------------- */
  $('setProg').addEventListener('change', function () {
    state.settings.program = this.value; state.settings.week = 1; save(); renderProgram();
  });
  $('setTempo').addEventListener('change', function () { state.settings.tempo = this.value; save(); });
  $('setSound').addEventListener('change', function () { state.settings.sound = this.checked; save(); });
  $('setVibe').addEventListener('change', function () { state.settings.vibe = this.checked; save(); });
  $('setVoice').addEventListener('change', function () { state.settings.voice = this.checked; save(); if (this.checked) say('Голосовые подсказки включены'); });
  $('setDark').addEventListener('change', function () { state.settings.dark = this.checked; save(); applyTheme(); });
  $('resetBtn').addEventListener('click', function () {
    if (!window.confirm('Сбросить все отметки и историю? Это нельзя вернуть.')) return;
    state.days = {}; state.dates = {}; state.history = []; state.sections = {};
    save(); renderProgram(); renderProgress();
  });
  $('expBtn').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'zaryadka55-progress.json';
    a.click();
  });
  $('impBtn').addEventListener('click', function () { $('impFile').click(); });
  $('impFile').addEventListener('change', function () {
    var f = this.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var p = JSON.parse(r.result);
        if (p && typeof p === 'object') {
          state.days = p.days || state.days;
          state.dates = p.dates || state.dates;
          state.history = Array.isArray(p.history) ? p.history : state.history;
          state.sections = p.sections || state.sections;
          save(); renderProgram(); renderProgress();
        }
      } catch (e) { window.alert('Не удалось прочитать файл'); }
    };
    r.readAsText(f);
    this.value = '';
  });

  /* ---------------- Старт ---------------- */
  applyTheme();
  renderProgram();
  renderCatalog();
  renderState();
  renderProgress();
  renderHelp();
  renderQuickList();
  $('setProg').value = state.settings.program;
  $('setTempo').value = state.settings.tempo;
  $('setSound').checked = !!state.settings.sound;
  $('setVibe').checked = !!state.settings.vibe;
  $('setVoice').checked = !!state.settings.voice;
  $('verLine').textContent = 'Зарядка 55+ · версия 1.0.0 · работает без интернета';
})();

// Офлайн-режим: регистрируем service worker, чтобы приложение
// работало без интернета после первого открытия.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
  });
}

/* 90-Second Minesweeper — PewPlay original.
   10x10 field, 20 mines, 90 seconds. First square always safe.
   Reveal / flag / chord, flag mode, long-press, full keyboard play.
   Zero-bar HUD: mode panel top-left, big mines/time scoreboard top-centre
   with the clock bar in its foot, red fullscreen + pause/sound top-right. */
(function () {
  'use strict';
  var GAME_ID = '90-second-minesweeper';
  var COLS = 10, ROWS = 10, MINES = 20, TIME = 90;
  var $ = function (id) { return document.getElementById(id); };
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(GAME_ID + ':' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(GAME_ID + ':' + k, JSON.stringify(v)); } catch (e) {} }
  };

  /* ---------- sound: tiny WebAudio blips, generated in code ---------- */
  var muted = !!store.get('muted', false);
  var audioCtx = null;
  function tone(freq, dur, type, gain, when) {
    if (muted) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      var t = audioCtx.currentTime + (when || 0);
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(gain || 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }
  function boomSound() {
    if (muted) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      var len = audioCtx.sampleRate * 0.5;
      var buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
      var src = audioCtx.createBufferSource(); src.buffer = buf;
      var f = audioCtx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
      var g = audioCtx.createGain(); g.gain.value = 0.35;
      src.connect(f); f.connect(g); g.connect(audioCtx.destination); src.start();
    } catch (e) {}
  }
  var sfx = {
    open: function (n) { tone(420 + Math.min(n, 24) * 14, 0.09, 'triangle', 0.07); },
    flag: function () { tone(880, 0.07, 'square', 0.04); },
    unflag: function () { tone(560, 0.07, 'square', 0.04); },
    chord: function () { tone(660, 0.08, 'triangle', 0.07); tone(990, 0.1, 'triangle', 0.06, 0.05); },
    tick: function () { tone(1250, 0.05, 'square', 0.035); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.09, i * 0.11); }); },
    lose: boomSound
  };

  /* ---------- state ---------- */
  var mode = 'timed';            // 'timed' | 'practice'
  var cells = [];                // {mine, open, flag, n, el}
  var started = false;           // mines placed + clock running
  var over = false, paused = false;
  var flagMode = false;
  var flagsUsed = 0, openedSafe = 0;
  var timeLeft = TIME, lastStamp = 0, timerId = null, lastWhole = TIME;
  var cursor = 44;               // keyboard cursor index
  var seedParam = /[?&]seed=(\d+)/.exec(location.search);
  var seedBase = seedParam ? parseInt(seedParam[1], 10) >>> 0 : null;
  var gamesDealt = 0;

  function rng() {
    var a = (seedBase !== null ? (seedBase + gamesDealt * 2654435761) : (Math.random() * 4294967296)) >>> 0;
    return function () {           // mulberry32
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function neighbours(i) {
    var r = Math.floor(i / COLS), c = i % COLS, out = [];
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      var nr = r + dr, nc = c + dc;
      if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) out.push(nr * COLS + nc);
    }
    return out;
  }

  var FLAG_SVG = '<svg class="flag-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V4" stroke="#f4f6f8" stroke-width="2.4" stroke-linecap="round" fill="none"/><path d="M7 4h10l-3 4 3 4H7z" fill="#e4572e"/></svg>';
  var MINE_SVG = '<svg class="mine-svg" viewBox="0 0 24 24" aria-hidden="true"><g stroke="#22252e" stroke-width="2.4" stroke-linecap="round"><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.6 2.6M16.4 16.4L19 19M19 5l-2.6 2.6M7.6 16.4L5 19"/></g><circle cx="12" cy="12" r="6" fill="#22252e"/><circle cx="9.8" cy="9.8" r="1.8" fill="#f4f6f8"/></svg>';

  function buildBoard() {
    var board = $('board');
    board.innerHTML = '';
    cells = [];
    for (var i = 0; i < COLS * ROWS; i++) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'cell';
      b.dataset.i = i;
      b.setAttribute('role', 'gridcell');
      b.tabIndex = i === cursor ? 0 : -1;
      board.appendChild(b);
      cells.push({ mine: false, open: false, flag: false, n: 0, el: b });
    }
    renderAll();
  }
  function label(i) {
    var c = cells[i], r = Math.floor(i / COLS) + 1, col = (i % COLS) + 1;
    var what = c.open ? (c.mine ? 'mine' : (c.n ? c.n + (c.n === 1 ? ' mine nearby' : ' mines nearby') : 'empty'))
      : c.flag ? 'flagged' : 'hidden';
    return 'Row ' + r + ', column ' + col + ', ' + what;
  }
  function render(i, justOpened) {
    var c = cells[i], el = c.el;
    el.className = 'cell' + (c.open ? ' open' : '') + (justOpened ? ' just-opened' : '');
    if (c.open && !c.mine && c.n) el.className += ' n' + c.n + ' chordable';
    if (c.boom) el.className += ' boom';
    if (c.wrong) el.className += ' wrong';
    el.innerHTML = c.open ? (c.mine ? MINE_SVG : (c.n ? String(c.n) : '')) : (c.flag ? FLAG_SVG : '');
    el.setAttribute('aria-label', label(i));
  }
  function renderAll() { for (var i = 0; i < cells.length; i++) render(i); updateHud(); }
  function updateHud() {
    $('mines-left').textContent = String(MINES - flagsUsed);
    var t = mode === 'timed' ? Math.max(0, Math.ceil(timeLeft)) : Math.floor(TIME - timeLeft);
    $('time-left').textContent = String(t);
    $('time-left').classList.toggle('low', mode === 'timed' && started && !over && timeLeft <= 15);
    var fill = $('clockfill');
    fill.style.width = (mode === 'timed' ? Math.max(0, timeLeft / TIME * 100) : 100) + '%';
    fill.classList.toggle('low', mode === 'timed' && timeLeft <= 15);
    $('clockbar').classList.toggle('untimed', mode !== 'timed');
    $('clock-label').textContent = mode === 'timed' ? 'Seconds left' : 'Seconds used';
  }
  function say(text) { $('msg').textContent = text; }

  /* ---------- game flow ---------- */
  function newGame(m) {
    mode = m || mode;
    gamesDealt++;
    started = false; over = false; paused = false;
    flagMode = false; flagsUsed = 0; openedSafe = 0;
    timeLeft = TIME; lastWhole = TIME;
    stopClock();
    hideOverlay();
    $('start').classList.add('hidden');
    $('play').classList.remove('hidden');
    $('btn-flag').setAttribute('aria-pressed', 'false');
    $('hud-mode-name').textContent = mode === 'timed' ? '90-Second Run' : 'Practice';
    $('hud-mode-sub').textContent = mode === 'timed' ? '20 mines · 10×10 field' : 'No clock · 20 mines';
    buildBoard();
    say(mode === 'timed' ? 'Tap a square to start the 90-second clock.' : 'Practice field: no clock, take your time.');
  }
  function placeMines(safeIndex) {
    var rand = rng();
    var banned = {};
    banned[safeIndex] = true;
    neighbours(safeIndex).forEach(function (i) { banned[i] = true; });
    var pool = [];
    for (var i = 0; i < cells.length; i++) if (!banned[i]) pool.push(i);
    for (var k = pool.length - 1; k > 0; k--) {
      var j = Math.floor(rand() * (k + 1));
      var tmp = pool[k]; pool[k] = pool[j]; pool[j] = tmp;
    }
    pool.slice(0, MINES).forEach(function (i) { cells[i].mine = true; });
    cells.forEach(function (c, i) {
      c.n = neighbours(i).filter(function (j) { return cells[j].mine; }).length;
    });
  }
  function startClock() {
    lastStamp = Date.now();
    stopClock();
    timerId = setInterval(tickClock, 100);
  }
  function stopClock() { if (timerId) { clearInterval(timerId); timerId = null; } }
  function tickClock() {
    if (paused || over || !started) { lastStamp = Date.now(); return; }
    var now = Date.now();
    timeLeft -= (now - lastStamp) / 1000;
    lastStamp = now;
    var whole = Math.ceil(timeLeft);
    if (mode === 'timed' && whole !== lastWhole && whole <= 10 && whole > 0) sfx.tick();
    lastWhole = whole;
    if (mode === 'timed' && timeLeft <= 0) {
      timeLeft = 0; updateHud();
      endGame(false, 'time');
      return;
    }
    updateHud();
  }

  function reveal(i) {
    var c = cells[i];
    if (over || paused || c.open || c.flag) return 0;
    if (!started) {
      placeMines(i);
      started = true;
      startClock();
      store.set('played', store.get('played', 0) + 1);
      say(mode === 'timed' ? 'Clock running: flag the mines or clear every safe square.' : 'Practice: read the numbers, flag the mines.');
    }
    if (c.mine) {
      c.open = true; c.boom = true; render(i, true);
      endGame(false, 'mine');
      return 0;
    }
    var opened = 0, stack = [i];
    while (stack.length) {
      var cur = stack.pop(), cc = cells[cur];
      if (cc.open || cc.flag || cc.mine) continue;
      cc.open = true; opened++; openedSafe++;
      render(cur, true);
      if (cc.n === 0) neighbours(cur).forEach(function (j) { if (!cells[j].open) stack.push(j); });
    }
    if (opened) sfx.open(opened);
    checkWin();
    return opened;
  }
  function toggleFlag(i) {
    var c = cells[i];
    if (over || paused || c.open) return;
    c.flag = !c.flag;
    flagsUsed += c.flag ? 1 : -1;
    render(i);
    updateHud();
    if (c.flag) sfx.flag(); else sfx.unflag();
    checkWin();
  }
  function chord(i) {
    var c = cells[i];
    if (over || paused || !c.open || !c.n) return;
    var near = neighbours(i);
    var flags = near.filter(function (j) { return cells[j].flag; }).length;
    if (flags !== c.n) {
      say('That ' + c.n + ' needs ' + c.n + ' flags around it before it can open the rest.');
      return;
    }
    sfx.chord();
    near.forEach(function (j) { if (!cells[j].open && !cells[j].flag) reveal(j); });
  }
  function checkWin() {
    if (over || !started) return;
    var allSafeOpen = openedSafe === COLS * ROWS - MINES;
    var allFlagged = flagsUsed === MINES && cells.every(function (c) { return !c.mine || c.flag; }) &&
      cells.every(function (c) { return !c.flag || c.mine; });
    if (allSafeOpen || allFlagged) endGame(true);
  }
  function endGame(won, reason) {
    if (over) return;
    over = true;
    stopClock();
    var used = Math.round(TIME - timeLeft);
    if (won) {
      cells.forEach(function (c, i) { if (c.mine && !c.flag) { c.flag = true; flagsUsed++; render(i); } });
      sfx.win();
      var extra = '';
      if (mode === 'timed') {
        var best = store.get('best', null);
        if (best === null || used < best) { store.set('best', used); extra = ' New best time!'; }
        else extra = ' Best: ' + best + 's.';
        store.set('wins', store.get('wins', 0) + 1);
      }
      showOverlay('Field cleared', 'You cleared all 20 mines with ' +
        (mode === 'timed' ? Math.max(0, Math.ceil(timeLeft)) + ' seconds to spare (used ' + used + 's).' : 'no clock ticking, in ' + used + 's.') + extra, true);
      say('Field cleared in ' + used + ' seconds.');
    } else {
      cells.forEach(function (c, i) {
        if (c.mine && !c.flag) { c.open = true; render(i); }
        if (!c.mine && c.flag) { c.wrong = true; render(i); }
      });
      sfx.lose();
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        var b = $('board'); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
      }
      showOverlay(reason === 'time' ? 'Out of time' : 'Boom',
        reason === 'time'
          ? 'The 90 seconds ran out. Every mine is now showing — ' + openedSafe + ' of 80 safe squares were open.'
          : 'That square was hiding a mine. Every mine is now showing; crossed flags were on safe squares.', false);
      say(reason === 'time' ? 'Out of time.' : 'Boom — that was a mine.');
    }
    updateHud();
    refreshRecord();
  }

  /* ---------- overlay / pause ---------- */
  var overlayMode = null;
  function showOverlay(title, text, won) {
    overlayMode = 'end';
    $('ov-title').textContent = title;
    $('ov-text').textContent = text;
    $('ov-primary').textContent = 'Play again';
    $('ov-extra').classList.add('hidden');
    $('overlay').classList.remove('hidden');
    $('ov-primary').focus();
  }
  function pauseGame() {
    if (!started || over || paused) return;
    paused = true;
    overlayMode = 'pause';
    $('ov-title').textContent = 'Paused';
    $('ov-text').textContent = mode === 'timed'
      ? Math.max(0, Math.ceil(timeLeft)) + ' seconds left, ' + (MINES - flagsUsed) + ' mines still to flag.'
      : 'Practice field, ' + (MINES - flagsUsed) + ' mines still to flag.';
    $('ov-primary').textContent = 'Resume';
    $('ov-extra').textContent = 'New field';
    $('ov-extra').classList.remove('hidden');
    $('overlay').classList.remove('hidden');
    $('ov-primary').focus();
  }
  function hideOverlay() { $('overlay').classList.add('hidden'); overlayMode = null; }
  function resumeGame() {
    paused = false;
    lastStamp = Date.now();
    hideOverlay();
  }
  function toMenu() {
    stopClock(); paused = false; over = false; started = false;
    hideOverlay();
    $('play').classList.add('hidden');
    $('start').classList.remove('hidden');
    refreshRecord();
  }
  function refreshRecord() {
    var best = store.get('best', null), wins = store.get('wins', 0), played = store.get('played', 0);
    $('record').textContent = best === null
      ? (played ? 'Fields attempted: ' + played + '. Clear one in 90 seconds to set a best time.' : 'Best time is saved on this device.')
      : 'Best clear: ' + best + 's · Fields cleared: ' + wins + ' of ' + played + '.';
  }

  /* ---------- input ---------- */
  var pressTimer = null, pressIndex = -1, longPressed = false;
  function cellFromEvent(e) {
    var el = e.target.closest ? e.target.closest('.cell') : null;
    return el ? parseInt(el.dataset.i, 10) : -1;
  }
  function activate(i) {
    if (i < 0 || over || paused) return;
    cursor = i;
    var c = cells[i];
    if (c.open) { chord(i); return; }
    if (flagMode) toggleFlag(i); else reveal(i);
  }
  var board = $('board');
  board.addEventListener('click', function (e) {
    var i = cellFromEvent(e);
    if (i < 0) return;
    if (longPressed) { longPressed = false; return; }
    activate(i);
    if (cells[i] && cells[i].el) cells[i].el.blur();
  });
  board.addEventListener('contextmenu', function (e) {
    var i = cellFromEvent(e);
    if (i < 0) return;
    e.preventDefault();
    toggleFlag(i);
  });
  board.addEventListener('pointerdown', function (e) {
    var i = cellFromEvent(e);
    if (i < 0 || e.pointerType === 'mouse') return;
    pressIndex = i; longPressed = false;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(function () {
      longPressed = true;
      if (navigator.vibrate) navigator.vibrate(25);
      toggleFlag(pressIndex);
    }, 420);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
    board.addEventListener(ev, function () { clearTimeout(pressTimer); });
  });

  function setCursor(i, focus) {
    cursor = Math.max(0, Math.min(cells.length - 1, i));
    cells.forEach(function (c, j) { c.el.tabIndex = j === cursor ? 0 : -1; });
    if (focus) cells[cursor].el.focus();
  }
  document.addEventListener('keydown', function (e) {
    var inPlay = !$('play').classList.contains('hidden');
    if (e.key === 'Escape') {
      if (fsElement()) return; // Esc esce dal fullscreen, niente pausa
      if (overlayMode === 'pause') resumeGame();
      else if (inPlay && started && !over) pauseGame();
      return;
    }
    if (!inPlay || overlayMode) return;
    var k = e.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
      e.preventDefault();
      var r = Math.floor(cursor / COLS), c = cursor % COLS;
      if (k === 'ArrowLeft') c = Math.max(0, c - 1);
      if (k === 'ArrowRight') c = Math.min(COLS - 1, c + 1);
      if (k === 'ArrowUp') r = Math.max(0, r - 1);
      if (k === 'ArrowDown') r = Math.min(ROWS - 1, r + 1);
      setCursor(r * COLS + c, true);
    } else if (k === ' ' || k === 'Enter') {
      if (document.activeElement && document.activeElement.classList.contains('cell')) {
        e.preventDefault();
        activate(cursor);
      }
    } else if (k === 'f' || k === 'F') { toggleFlag(cursor); }
    else if (k === 'm' || k === 'M') { toggleFlagMode(); }
    else if (k === 'n' || k === 'N') { newGame(mode); }
    else if (k === 'p' || k === 'P') { pauseGame(); }
  });

  function toggleFlagMode() {
    flagMode = !flagMode;
    $('btn-flag').setAttribute('aria-pressed', String(flagMode));
    say(flagMode ? 'Flag mode on: taps plant flags.' : 'Flag mode off: taps reveal squares.');
  }
  function blurAfter(id, fn) {
    $(id).addEventListener('click', function () { fn(); this.blur(); });
  }
  blurAfter('btn-timed', function () { newGame('timed'); });
  blurAfter('btn-practice', function () { newGame('practice'); });
  blurAfter('btn-flag', toggleFlagMode);
  blurAfter('btn-new', function () { newGame(mode); });
  blurAfter('btn-pause', pauseGame);
  blurAfter('btn-sound', function () {
    muted = !muted;
    store.set('muted', muted);
    syncSoundBtn();
    if (!muted) sfx.flag();
  });
  function syncSoundBtn() {
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', String(!muted));
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
    var wave = b.querySelector('.wave');
    if (wave) wave.style.display = muted ? 'none' : '';
  }
  $('ov-primary').addEventListener('click', function () {
    if (overlayMode === 'pause') resumeGame();
    else newGame(mode);
  });
  $('ov-extra').addEventListener('click', function () { newGame(mode); });
  $('ov-secondary').addEventListener('click', toMenu);

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && started && !over && !paused && !$('play').classList.contains('hidden')) pauseGame();
  });

  /* ---------- fullscreen: pulsante rosso dentro il gioco, anche in menu ----------
     Safari iPhone non ha il fullscreen degli elementi: pulsante nascosto.
     Se la richiesta viene rifiutata (iframe senza allowfullscreen) si nasconde. */
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
    btnFs.blur();
  });

  syncSoundBtn();
  refreshRecord();
  buildBoard();
})();

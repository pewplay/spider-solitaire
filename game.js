// ================================================================
//  SPIDER SOLITAIRE — PewPlay, rifacimento profondo: salotto
//  borgogna/legno-ottone, ragno-emblema, HUD zero-barre con
//  punteggio grande, fullscreen rosso anche in menu.
//  Mantenuti: 10 colonne, 104 carte, 1/2/4 semi, distribuzione
//  54 + 5 file da 10, sole sequenze dello stesso seme si muovono
//  insieme, scala K-A completata lascia il tavolo, punteggio
//  classico (500 - 1 a mossa + 100 a scala, undo -1), carte
//  disegnate da codice (cards.js), chiavi vecchie suits/best-0..2/muted.
//  Nuovi: guscio pp-start/pp-panel, tema chiaro/scuro, Continue con
//  salvataggio automatico, hint spiegato, rilevamento "nessuna
//  mossa", tastiera completa, barra azioni sempre visibile (prima
//  Undo/Hint sparivano sugli schermi stretti), colonne lunghe
//  compresse dentro lo schermo.
// ================================================================
(function () {
  'use strict';
  var C = window.Cards;
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var startEl = $('start'), overlayEl = $('overlay'), hudEl = $('hud'),
      cornerEl = $('corner'), barEl = $('bar'), msgEl = $('msg'), srEl = $('sr-status'),
      btnFs = $('btn-fullscreen');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── salvataggi (prefisso gioco; vecchie chiavi suits/best-*/muted intatte) ──
  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem('spider-solitaire:' + k); return v === null ? fb : JSON.parse(v); }
      catch (e) { return fb; }
    },
    set: function (k, v) { try { localStorage.setItem('spider-solitaire:' + k, JSON.stringify(v)); } catch (e) { /* pieno */ } },
    del: function (k) { try { localStorage.removeItem('spider-solitaire:' + k); } catch (e) { /* ok */ } }
  };
  var muted = !!store.get('muted', false);

  // ── audio da codice ──
  var ac = null;
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(vol || 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
    } catch (e) { /* niente audio */ }
  }
  function noise(dur, vol) {
    if (muted) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      var n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
      src.buffer = buf; f.type = 'highpass'; f.frequency.value = 1800; g.gain.value = vol || 0.1;
      src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
    } catch (e) { /* niente audio */ }
  }
  function winSound() { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { tone(f, 0.22, 'triangle', 0.1); }, i * 120); }); }

  // ── stato ──
  var SUITS_LABEL = ['1 suit', '2 suits', '4 suits'];
  var SUIT_NAMES = ['spades', 'hearts', 'diamonds', 'clubs'];
  var RANK_NAMES = ['', 'Ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Jack', 'Queen', 'King'];
  var suitMode = 0;
  var cols, stock, doneSuits, score, moves, history, time, won;
  var state = 'menu'; // menu | playing | paused | over
  var geo = { cw: 60, ch: 84, x0: 8, gap: 6, rowY: 58, top: 160 };
  var W = 0, H = 0;
  var drag = null, flying = [], particles = [];
  var hintMark = null, msgTimer = 0, stuckTimer = 0, suppressSave = false;
  var cursor = { col: 0, idx: 0 }, selection = null, kbActive = false;

  var cardName = function (c) { return RANK_NAMES[c.r] + ' of ' + SUIT_NAMES[c.s]; };
  var fmt = function (s) { return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var bestKey = function () { return 'best-' + suitMode; };

  // generatore ripetibile solo per disposizioni di prova/screenshot
  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1103515245 + 12345) >>> 0; return ((s >>> 16) & 0x7fff) / 0x8000; }; }

  // ── distribuzione (originale: 54 in colonna, 50 di stock) ──
  function deal(seed) {
    var suits = suitMode === 0 ? [0] : suitMode === 1 ? [0, 1] : [0, 1, 2, 3];
    var deck = [], copies = 8 / suits.length, k, i, j, tmp;
    for (k = 0; k < copies; k++) suits.forEach(function (s) {
      for (var r = 1; r <= 13; r++) deck.push({ r: r, s: s, up: false });
    });
    var rand = seed ? rng(seed) : Math.random;
    for (i = deck.length - 1; i > 0; i--) { j = Math.floor(rand() * (i + 1)); tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp; }
    cols = Array.from({ length: 10 }, function () { return []; });
    for (i = 0; i < 54; i++) cols[i % 10].push(deck.pop());
    cols.forEach(function (c) { c[c.length - 1].up = true; });
    stock = deck; // 50 carte = 5 file
  }

  function freshStart(mode, countPlayed) {
    suitMode = mode; store.set('suits', mode);
    deal();
    doneSuits = []; score = 500; moves = 0; history = []; time = 0; won = false;
    drag = null; flying = []; particles = []; hintMark = null; selection = null;
    suppressSave = false;
    if (countPlayed) store.set('played', (store.get('played', 0) || 0) + 1);
    enterGame(); save();
    announce(SUITS_LABEL[mode] + ' game dealt. Ten columns, five rows in the stock.');
  }

  function enterGame() {
    state = 'playing';
    startEl.classList.add('hidden'); overlayEl.classList.add('hidden');
    hudEl.classList.remove('hidden'); barEl.classList.remove('hidden'); // corner sempre visibile (fullscreen anche in menu)
    cursor = { col: 0, idx: Math.max(0, cols[0].length - 1) };
    layout(); updateHud();
  }

  // ── Continue: salvataggio automatico (con gli ultimi 30 undo) ──
  function packState(c, st, ds, sc, mv) {
    var pack = function (x) { return [x.r, x.s, x.up ? 1 : 0]; };
    return { cols: c.map(function (col) { return col.map(pack); }), stock: st.map(pack), doneSuits: ds.slice(), score: sc, moves: mv };
  }
  function save() {
    if (suppressSave || !cols || won) return;
    var cur = packState(cols, stock, doneSuits, score, moves);
    cur.mode = suitMode; cur.time = Math.floor(time);
    cur.history = history.slice(-30).map(function (h) { return packState(h.cols, h.stock, h.doneSuits, h.score, h.moves); });
    store.set('save', cur);
  }
  function unpack(p) {
    var un = function (a) { return { r: a[0], s: a[1], up: !!a[2] }; };
    return { cols: p.cols.map(function (col) { return col.map(un); }), stock: p.stock.map(un), doneSuits: (p.doneSuits || []).slice(), score: p.score, moves: p.moves };
  }
  function loadSave() {
    var sv = store.get('save', null);
    if (!sv || !sv.cols || sv.cols.length !== 10 || !sv.stock) return null;
    var total = sv.stock.length + (sv.doneSuits || []).length * 13 +
      sv.cols.reduce(function (a, c) { return a + c.length; }, 0);
    return total === 104 ? sv : null;
  }
  function continueGame() {
    var sv = loadSave(); if (!sv) return;
    suitMode = sv.mode || 0;
    var cur = unpack(sv);
    cols = cur.cols; stock = cur.stock; doneSuits = cur.doneSuits; score = cur.score; moves = cur.moves;
    time = sv.time || 0; won = false;
    history = (sv.history || []).map(unpack);
    drag = null; flying = []; particles = []; hintMark = null; selection = null;
    suppressSave = false;
    enterGame();
    announce('Continued your ' + SUITS_LABEL[suitMode] + ' game: score ' + score + ', ' + moves + ' moves, ' + doneSuits.length + ' of 8 runs done.');
  }

  // ── regole (originali) ──
  function runStart(col) {
    var i = col.length - 1;
    if (i < 0) return -1;
    while (i > 0 && col[i - 1].up && col[i - 1].s === col[i].s && col[i - 1].r === col[i].r + 1) i--;
    return i;
  }
  var canPick = function (ci, idx) { return !!(cols[ci][idx] && cols[ci][idx].up && idx >= runStart(cols[ci])); };
  function canDrop(ci, card) { var col = cols[ci]; return !col.length || col[col.length - 1].r === card.r + 1; }

  function snapshot() {
    return {
      cols: cols.map(function (c) { return c.map(function (x) { return { r: x.r, s: x.s, up: x.up }; }); }),
      stock: stock.map(function (x) { return { r: x.r, s: x.s, up: x.up }; }),
      doneSuits: doneSuits.slice(), score: score, moves: moves
    };
  }
  function restore(s) { cols = s.cols; stock = s.stock; doneSuits = s.doneSuits; score = s.score; moves = s.moves; }

  function move(from, idx, to) {
    history.push(snapshot());
    var run = cols[from].splice(idx);
    cols[to].push.apply(cols[to], run);
    var top = cols[from][cols[from].length - 1], flipped = false;
    if (top && !top.up) { top.up = true; flipped = true; tone(700, 0.05, 'sine', 0.07, 880); }
    score--; moves++;
    tone(440 + run.length * 20, 0.05, 'triangle', 0.09);
    hintMark = null; selection = null;
    var completed = checkComplete(to);
    updateHud(); save();
    if (!won) {
      announce(cardName(run[0]) + ' moved to column ' + (to + 1) +
        (flipped ? ', turning over the ' + cardName(top) : '') +
        (completed ? '. Run complete: ' + doneSuits.length + ' of 8.' : '.'));
      scheduleStuckCheck();
    }
  }

  function checkComplete(ci) {
    var col = cols[ci];
    if (col.length < 13) return false;
    var tail = col.slice(-13), i;
    for (i = 0; i < 13; i++) if (!tail[i].up || tail[i].s !== tail[0].s || tail[i].r !== 13 - i) return false;
    var p = cardPos(ci, col.length - 1);
    col.splice(-13);
    doneSuits.push(tail[0].s); score += 100;
    var top = col[col.length - 1];
    if (top && !top.up) top.up = true;
    if (!reduced) {
      for (i = 0; i < 13; i++) flying.push({ card: tail[12 - i], x: p.x, y: p.y, tx: foundX(doneSuits.length - 1), ty: geo.rowY, t: -i * 0.05 });
      burst(p.x + geo.cw / 2, p.y + geo.ch / 2, 30);
    }
    [523, 659, 784].forEach(function (f, k) { setTimeout(function () { tone(f, 0.18, 'triangle', 0.1); }, k * 70); });
    if (doneSuits.length === 8) win();
    return true;
  }
  function burst(x, y, n) {
    for (var i = 0; i < n; i++) particles.push({
      x: x, y: y, vx: (Math.random() - 0.5) * 420, vy: -Math.random() * 320 - 40,
      life: 0.9 + Math.random() * 0.6, col: ['#c9a24b', '#f7ecd4', '#a83a4a', '#e3c87e'][i % 4]
    });
  }

  function dealStock() {
    if (state !== 'playing' || won) return;
    if (!stock.length) { showMsg('The stock is empty: no more rows to deal.'); tone(170, 0.08, 'square', 0.05); return; }
    var emptyAt = cols.findIndex(function (c) { return !c.length; });
    if (emptyAt >= 0) {
      showMsg('Fill every column first: column ' + (emptyAt + 1) + ' is empty.');
      tone(170, 0.08, 'square', 0.05); return;
    }
    history.push(snapshot());
    for (var i = 0; i < 10; i++) { var c = stock.pop(); c.up = true; cols[i].push(c); }
    score--; moves++;
    noise(0.18, 0.1);
    hintMark = null; selection = null;
    var doneBefore = doneSuits.length;
    for (i = 0; i < 10; i++) checkComplete(i);
    updateHud(); save();
    if (!won) {
      announce('New row dealt. ' + (stock.length / 10) + ' rows left in the stock.' +
        (doneSuits.length > doneBefore ? ' Run complete: ' + doneSuits.length + ' of 8.' : ''));
      scheduleStuckCheck();
    }
  }

  function undo() {
    var s = history.pop();
    if (!s) { showMsg('Nothing to undo yet.'); return; }
    restore(s); hintMark = null; selection = null; flying = []; won = false;
    score--; // come l'originale: l'undo costa un punto
    tone(420, 0.08, 'sine', 0.09, 300);
    if (state === 'over') { overlayEl.classList.add('hidden'); state = 'playing'; }
    updateHud(); save();
    announce('Move undone. Score ' + score + ', ' + moves + ' moves.');
  }

  // ── mosse legali, hint spiegato, stallo ──
  function legalMoves() {
    var out = [], a, b, idx;
    for (a = 0; a < 10; a++) {
      var st = runStart(cols[a]); if (st < 0) continue;
      for (idx = st; idx < cols[a].length; idx++) {
        var card = cols[a][idx], runLen = cols[a].length - idx;
        for (b = 0; b < 10; b++) {
          if (a === b || !canDrop(b, card)) continue;
          var dest = cols[b], t = dest[dest.length - 1];
          if (!dest.length && idx === 0) continue; // intera colonna in una vuota: inutile
          var v = 1, why;
          if (!dest.length) {
            v = card.r === 13 ? 12 : 7;
            why = 'move the ' + cardName(card) + ' into the empty column ' + (b + 1);
          } else {
            why = 'move the ' + cardName(card) + ' onto the ' + cardName(t);
            if (t.s === card.s) { v += 6; why += ' (same suit)'; }
            // la mossa completa una scala K-A?
            var tailLen = 0, k = dest.length - 1;
            while (k >= 0 && dest[k].up && dest[k].s === card.s && dest[k].r === card.r + (dest.length - k)) { tailLen++; k--; }
            if (tailLen + runLen === 13 && card.r - runLen + 1 === 1) { v += 40; why = 'complete the ' + SUIT_NAMES[card.s] + ' run with the ' + cardName(card); }
          }
          if (idx > 0 && !cols[a][idx - 1].up) { v += 5; why += ' and turn over a face-down card'; }
          if (idx > 0 && cols[a][idx - 1].up && cols[a][idx - 1].s === card.s && cols[a][idx - 1].r === card.r + 1) v -= 12; // spezza una sequenza
          out.push({ a: a, idx: idx, b: b, v: v, why: why });
        }
      }
    }
    return out.sort(function (x, y) { return y.v - x.v; });
  }
  function showHint() {
    if (state !== 'playing') return;
    var ms = legalMoves().filter(function (m) { return m.v > -5; });
    if (ms.length) {
      var m = ms[0];
      hintMark = { a: m.a, idx: m.idx, b: m.b, until: performance.now() + 4500 };
      showMsg('Hint: ' + m.why + '.');
      announce('Hint: ' + m.why + '.');
      tone(880, 0.07, 'sine', 0.06);
    } else if (stock.length && !cols.some(function (c) { return !c.length; })) {
      showMsg('Hint: no good move — deal a new row from the stock.');
      announce('Hint: deal a new row from the stock.');
    } else {
      showMsg('No moves left — try Undo, or start a new game.');
      announce('No moves left. Try Undo or a new game.');
    }
  }
  function scheduleStuckCheck() {
    clearTimeout(stuckTimer);
    stuckTimer = setTimeout(function () {
      if (state !== 'playing' || won || drag || suppressSave) return;
      var canDeal = stock.length > 0 && !cols.some(function (c) { return !c.length; });
      if (!canDeal && !legalMoves().length) {
        state = 'over';
        showPanel('No moves left',
          SUITS_LABEL[suitMode] + ' · Score ' + score + ' · ' + moves + ' moves · ' + doneSuits.length + '/8 runs\nUndo a few moves and try another path, or start again.',
          'Undo a move', undo, 'New game', function () { freshStart(suitMode, true); });
        announce('No moves left. Undo or start a new game.');
      }
    }, 650);
  }

  function win() {
    won = true; state = 'over';
    store.del('save');
    store.set('wins', (store.get('wins', 0) || 0) + 1);
    var b = store.get(bestKey(), 0), rec = score > b;
    if (rec) store.set(bestKey(), score);
    winSound();
    if (!reduced) burst(W / 2, H / 2, 70);
    updateHud();
    setTimeout(function () {
      showPanel(rec ? 'New best score!' : 'You won!',
        SUITS_LABEL[suitMode] + ' · Score ' + score + ' · ' + moves + ' moves · ' + fmt(time) + '\nBest score (' + SUITS_LABEL[suitMode] + '): ' + Math.max(score, b),
        'Play again', function () { freshStart(suitMode, true); }, null, null);
    }, reduced ? 60 : 1300);
    announce('You won! Score ' + score + ' in ' + moves + ' moves, ' + fmt(time) + '.');
  }

  // ── geometria ──
  function layout() {
    var pad = 14;
    var cw = Math.min((W - pad * 2) / 10.4, (H - 210) / 4.25, 104);
    cw = Math.max(24, cw);
    var ch = cw * 1.4;
    var gap = Math.min((W - pad * 2 - cw * 10) / 9, cw * 0.16);
    // la riga foundation/stock sta sotto l'HUD grande (pannello +
    // punteggio centrale); in verticale il punteggio scende sotto
    // la riga modalità/corner, in orizzontale basso si compatta
    var rowY = H <= 560 ? 86 : (W <= 640 ? 160 : 124);
    geo = { cw: cw, ch: ch, gap: gap, x0: (W - cw * 10 - gap * 9) / 2, rowY: rowY, top: rowY + ch + 14 };
  }
  var colX = function (i) { return geo.x0 + i * (geo.cw + geo.gap); };
  var foundX = function (k) { return geo.x0 + k * geo.cw * 0.36; };
  var stockX = function () { return colX(9); };
  function offsets(col) {
    // passi verticali compressi finché la colonna entra davvero:
    // prima il minimo fisso poteva far uscire le ultime carte dal basso
    var avail = Math.max(40, H - 80 - geo.top - geo.ch);
    var down = Math.min(geo.ch * 0.22, Math.max(geo.ch * 0.12, avail / 40));
    var up = Math.min(geo.ch * 0.6, Math.max(geo.ch * 0.27, avail / 14)); // in portrait le sequenze si allargano
    var nd = col.filter(function (c) { return !c.up; }).length, nu = col.length - nd;
    var need = nd * down + Math.max(0, nu - 1) * up;
    if (need > avail && need > 0) {
      var k = avail / need;
      down = Math.max(2.5, down * k); up = Math.max(6, up * k);
      need = nd * down + Math.max(0, nu - 1) * up;
      if (need > avail && nu > 1) up = Math.max(2.5, (avail - nd * down) / (nu - 1));
      need = nd * down + Math.max(0, nu - 1) * up;
      if (need > avail && nd > 0) down = Math.max(1, (avail - Math.max(0, nu - 1) * up) / nd);
    }
    return { down: down, up: up };
  }
  function cardPos(ci, idx) {
    var col = cols[ci], o = offsets(col), y = geo.top;
    for (var i = 0; i < idx; i++) y += col[i].up ? o.up : o.down;
    return { x: colX(ci), y: y };
  }
  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout();
  }
  window.addEventListener('resize', resize);

  // ── disegno ──
  function outline(x, y, w, h, col, dash) {
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x - 3, y - 3, w + 6, h + 6, geo.cw * 0.11);
    ctx.lineWidth = 3; ctx.strokeStyle = col;
    if (dash) ctx.setLineDash([7, 5]);
    ctx.stroke(); ctx.restore();
  }
  function drawTable() {
    // cornice in legno scuro con venature
    var wg = ctx.createLinearGradient(0, 0, W, H);
    wg.addColorStop(0, '#5a3a20'); wg.addColorStop(0.5, '#4a2c17'); wg.addColorStop(1, '#38200f');
    ctx.fillStyle = wg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(20,10,4,.35)'; ctx.lineWidth = 1.4;
    for (var x = 46; x < W; x += 92) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 14, H); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(227,200,126,.10)';
    for (var y = 30; y < H; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y + 8); ctx.stroke(); }
    // baize borgogna dentro la cornice, filetto ottone
    var m = Math.min(W, H) < 500 ? 9 : 15;
    var g = ctx.createRadialGradient(W / 2, H * 0.36, 20, W / 2, H / 2, Math.max(W, H) * 0.82);
    g.addColorStop(0, '#7a1a2c'); g.addColorStop(0.55, '#5c1220'); g.addColorStop(1, '#420c18');
    ctx.beginPath(); ctx.roundRect(m, m, W - m * 2, H - m * 2, 18);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(201,162,75,.65)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.roundRect(m + 6, m + 6, W - m * 2 - 12, H - m * 2 - 12, 13);
    ctx.strokeStyle = 'rgba(201,162,75,.28)'; ctx.lineWidth = 1.2; ctx.stroke();
    // ragno-emblema: ragnatela ottone tenue al centro del tavolo
    var cx = W / 2, cy = H * 0.60, R = Math.min(W, H) * 0.30, i, k;
    ctx.save();
    ctx.strokeStyle = 'rgba(227,200,126,.16)'; ctx.lineWidth = 1.6;
    for (k = 1; k <= 4; k++) {
      ctx.beginPath();
      for (i = 0; i <= 8; i++) {
        var a = i / 8 * Math.PI * 2, rr = R * k / 4 * (i % 2 ? 0.86 : 1);
        var px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.stroke();
    }
    for (i = 0; i < 8; i++) {
      var a2 = i / 8 * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a2) * R, cy + Math.sin(a2) * R); ctx.stroke();
    }
    // il ragno al centro della tela
    ctx.strokeStyle = 'rgba(227,200,126,.34)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    var leg = R * 0.16;
    [[-1,-0.7],[-1,-0.15],[-1,0.45],[-0.8,0.95],[1,-0.7],[1,-0.15],[1,0.45],[0.8,0.95]].forEach(function (d) {
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(cx + d[0] * leg * 0.8, cy + d[1] * leg - leg * 0.35,
                           cx + d[0] * leg * 1.25, cy + d[1] * leg + leg * 0.3);
      ctx.stroke();
    });
    ctx.fillStyle = 'rgba(227,200,126,.38)';
    ctx.beginPath(); ctx.ellipse(cx, cy + leg * 0.18, leg * 0.34, leg * 0.46, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy - leg * 0.34, leg * 0.24, 0, 7); ctx.fill();
    ctx.restore();
  }
  function draw() {
    drawTable();
    if (!cols) return;
    layout();
    var cw = geo.cw, ch = geo.ch, i, k;
    // scale completate (col seme vero della scala)
    for (k = 0; k < 8; k++) {
      if (k < doneSuits.length) C.face(ctx, foundX(k), geo.rowY, cw, ch, { r: 13, s: doneSuits[k] });
      else if (k === doneSuits.length) C.slot(ctx, foundX(k), geo.rowY, cw, ch, 'K');
    }
    // stock
    var sx = stockX(), piles = Math.ceil(stock.length / 10);
    for (k = piles - 1; k >= 0; k--) C.back(ctx, sx - k * cw * 0.18, geo.rowY, cw, ch, '#6e1423');
    if (!piles) C.slot(ctx, sx, geo.rowY, cw, ch, '');
    if (piles) {
      ctx.fillStyle = 'rgba(247,236,212,.92)';
      ctx.font = '700 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(piles + (piles === 1 ? ' row' : ' rows'), sx + cw / 2, geo.rowY + ch + 2);
    }
    // colonne
    for (i = 0; i < 10; i++) {
      var col = cols[i];
      if (!col.length) C.slot(ctx, colX(i), geo.top, cw, ch, null);
      var o = offsets(col), y = geo.top;
      for (k = 0; k < col.length; k++) {
        if (drag && drag.from === i && k >= drag.idx) break;
        if (col[k].up) C.face(ctx, colX(i), y, cw, ch, col[k]); else C.back(ctx, colX(i), y, cw, ch, '#6e1423');
        y += col[k].up ? o.up : o.down;
      }
    }
    // evidenze: hint, selezione tastiera, cursore, bersaglio drag
    if (hintMark && performance.now() < hintMark.until) {
      var hp = cardPos(hintMark.a, hintMark.idx);
      outline(hp.x, hp.y, cw, ch, '#58c98a');
      var dp = cols[hintMark.b].length ? cardPos(hintMark.b, cols[hintMark.b].length - 1) : { x: colX(hintMark.b), y: geo.top };
      outline(dp.x, dp.y, cw, ch, '#e3c87e', true);
    }
    if (selection) { var sp = cardPos(selection.col, selection.idx); outline(sp.x, sp.y, cw, ch, '#e8a33d'); }
    if (kbActive && state === 'playing') {
      var ci = clamp(cursor.col, 0, 9);
      var rp = cols[ci].length ? cardPos(ci, clamp(cursor.idx, 0, cols[ci].length - 1)) : { x: colX(ci), y: geo.top };
      outline(rp.x, rp.y, cw, ch, '#f7ecd4');
    }
    if (drag && drag.moved) {
      var tgt = dropColumn(drag);
      if (tgt >= 0 && tgt !== drag.from) {
        var tp = cols[tgt].length ? cardPos(tgt, cols[tgt].length - 1) : { x: colX(tgt), y: geo.top };
        outline(tp.x, tp.y, cw, ch, canDrop(tgt, cols[drag.from][drag.idx]) ? '#58c98a' : '#e05a4a', true);
      }
      var run = cols[drag.from].slice(drag.idx), oo = offsets(cols[drag.from]);
      run.forEach(function (c, idx) {
        C.face(ctx, drag.x - drag.dx, drag.y - drag.dy + idx * Math.max(oo.up, ch * 0.22), cw, ch, c, idx === 0 ? 'sel' : null);
      });
    }
    flying.forEach(function (f) {
      var t = clamp(f.t, 0, 1), e = t * t * (3 - 2 * t);
      C.face(ctx, f.x + (f.tx - f.x) * e, f.y + (f.ty - f.y) * e - Math.sin(e * Math.PI) * 50, cw, ch, f.card);
    });
    particles.forEach(function (pt) {
      ctx.save(); ctx.globalAlpha = clamp(pt.life, 0, 1);
      ctx.fillStyle = pt.col; ctx.beginPath(); ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    });
  }

  var lastT = 0;
  function loop(t) {
    requestAnimationFrame(loop);
    var dt = Math.min(0.05, (t - lastT) / 1000 || 0); lastT = t;
    if (state === 'playing' && !won) {
      time += dt;
      if (Math.floor(time) !== loop._sec) { loop._sec = Math.floor(time); updateHud(); if (Math.floor(time) % 5 === 0) save(); }
    }
    flying.forEach(function (f) { f.t += dt * 2.2; });
    flying = flying.filter(function (f) { return f.t < 1; });
    particles.forEach(function (pt) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 520 * dt; pt.life -= dt; });
    particles = particles.filter(function (pt) { return pt.life > 0; });
    draw();
  }

  // ── input puntatore ──
  function hitCard(p) {
    for (var i = 0; i < 10; i++) {
      if (p.x < colX(i) - geo.gap / 2 || p.x > colX(i) + geo.cw + geo.gap / 2) continue;
      var col = cols[i], o = offsets(col);
      for (var k = col.length - 1; k >= 0; k--) {
        var pos = cardPos(i, k);
        var h = k === col.length - 1 ? geo.ch : (col[k].up ? o.up : o.down);
        if (p.y >= pos.y && p.y <= pos.y + Math.max(h, 6)) return { ci: i, idx: k, pos: pos };
      }
      if (!col.length && p.y >= geo.top && p.y <= geo.top + geo.ch) return { ci: i, idx: -1 };
      return { ci: i, idx: -2 };
    }
    return null;
  }
  function dropColumn(d) {
    var cx = d.x - d.dx + geo.cw / 2, cy = d.y - d.dy + geo.ch / 2;
    if (cy < geo.top - geo.ch * 0.6) return -1;
    var best = -1, bd = Infinity;
    for (var i = 0; i < 10; i++) { var dd = Math.abs(colX(i) + geo.cw / 2 - cx); if (dd < bd) { bd = dd; best = i; } }
    return bd < geo.cw ? best : -1;
  }
  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'playing' || drag) return;
    kbActive = false;
    var p = { x: e.clientX, y: e.clientY };
    // stock: rettangolo preciso (prima bastava toccare in alto a destra)
    if (p.y >= geo.rowY - 4 && p.y <= geo.rowY + geo.ch + 4 && p.x >= stockX() - geo.cw * 0.85 && p.x <= stockX() + geo.cw + 4) { dealStock(); return; }
    var h = hitCard(p);
    if (!h || h.idx < 0) return;
    var card = cols[h.ci][h.idx];
    if (!card.up) { showMsg('That card is face down: move the cards on top of it to turn it over.'); tone(170, 0.06, 'square', 0.04); return; }
    if (!canPick(h.ci, h.idx)) {
      showMsg('Only same-suit runs move together: the ' + cardName(card) + ' is buried under other suits.');
      tone(170, 0.06, 'square', 0.04); return;
    }
    drag = { from: h.ci, idx: h.idx, x: p.x, y: p.y, dx: p.x - h.pos.x, dy: p.y - h.pos.y, sx: p.x, sy: p.y, moved: false, id: e.pointerId };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag.x = e.clientX; drag.y = e.clientY;
    if (Math.hypot(drag.x - drag.sx, drag.y - drag.sy) > 8) drag.moved = true;
  });
  function endDrag(e, cancelled) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag; drag = null;
    if (cancelled || state !== 'playing') return;
    var card = cols[d.from][d.idx];
    if (!d.moved) {
      // tocco: colonna migliore secondo la stessa valutazione dell'hint
      var ms = legalMoves().filter(function (m) { return m.a === d.from && m.idx === d.idx && m.v > -5; });
      if (ms.length) move(d.from, d.idx, ms[0].b);
      else { tone(170, 0.06, 'square', 0.04); showMsg('No good move for the ' + cardName(card) + ' right now. Drag it somewhere, or tap Hint.'); }
      return;
    }
    var tgt = dropColumn(d);
    if (tgt >= 0 && tgt !== d.from && canDrop(tgt, card)) move(d.from, d.idx, tgt);
    else if (tgt >= 0 && tgt !== d.from && cols[tgt].length) {
      var t = cols[tgt][cols[tgt].length - 1];
      showMsg('The ' + cardName(card) + ' cannot go on the ' + cardName(t) + ': it needs a ' + RANK_NAMES[card.r + 1] + ' or an empty column.');
      tone(200, 0.05, 'sine', 0.04);
    } else tone(200, 0.05, 'sine', 0.04);
  }
  canvas.addEventListener('pointerup', function (e) { endDrag(e, false); });
  canvas.addEventListener('pointercancel', function (e) { endDrag(e, true); });

  // ── tastiera ──
  function describeCursor() {
    var i = clamp(cursor.col, 0, 9), col = cols[i];
    if (!col.length) return 'Empty column ' + (i + 1);
    var k = clamp(cursor.idx, 0, col.length - 1), c = col[k];
    return (c.up ? cardName(c) : 'Face-down card') + ', column ' + (i + 1) + (canPick(i, k) ? '' : ', cannot move yet');
  }
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || state === 'menu') return;
    if (e.code === 'Escape' && fsElement()) return; // Esc esce dal fullscreen, niente pausa
    if (e.code === 'KeyM') { toggleSound(); return; }
    if (state === 'paused') { if (e.code === 'Escape' || e.code === 'KeyP') resume(); return; }
    if (state !== 'playing') return;
    kbActive = true;
    var handled = true;
    if (e.code === 'Escape') { if (selection) { selection = null; announce('Selection cancelled.'); } else pause(); }
    else if (e.code === 'KeyP') pause();
    else if (e.code === 'KeyZ' || e.code === 'Backspace') undo();
    else if (e.code === 'KeyH') showHint();
    else if (e.code === 'KeyD') dealStock();
    else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      cursor.col = (cursor.col + (e.code === 'ArrowLeft' ? 9 : 1)) % 10;
      cursor.idx = Math.max(0, cols[cursor.col].length - 1);
      announce(describeCursor());
    } else if (e.code === 'ArrowUp') {
      if (cursor.idx > 0) cursor.idx--;
      announce(describeCursor());
    } else if (e.code === 'ArrowDown') {
      if (cursor.idx < cols[cursor.col].length - 1) cursor.idx++;
      announce(describeCursor());
    } else if (e.code === 'Enter' || e.code === 'Space') {
      if (tag === 'BUTTON') handled = false;
      else if (!selection) {
        var i = cursor.col, k = clamp(cursor.idx, 0, cols[i].length - 1);
        if (!cols[i].length) showMsg('That column is empty: nothing to pick up.');
        else if (!cols[i][k].up) showMsg('That card is face down.');
        else if (!canPick(i, k)) showMsg('Only same-suit runs move together: that card is buried under other suits.');
        else { selection = { col: i, idx: k }; announce('Picked up the ' + cardName(cols[i][k]) + '. Move to a column and press Enter.'); tone(620, 0.05, 'triangle', 0.06); }
      } else {
        var card = cols[selection.col][selection.idx];
        if (cursor.col === selection.col) { selection = null; announce('Selection cancelled.'); }
        else if (canDrop(cursor.col, card)) { var from = selection.col, idx = selection.idx; selection = null; move(from, idx, cursor.col); cursor.idx = Math.max(0, cols[cursor.col].length - 1); }
        else if (cols[cursor.col].length) {
          var t = cols[cursor.col][cols[cursor.col].length - 1];
          showMsg('The ' + cardName(card) + ' cannot go on the ' + cardName(t) + ': it needs a ' + RANK_NAMES[card.r + 1] + ' or an empty column.');
        }
      }
    } else handled = false;
    if (handled) e.preventDefault();
  });

  // ── HUD / messaggi / pannelli ──
  function updateHud() {
    if (!cols) return;
    $('hud-score').textContent = score;
    $('hud-moves').textContent = moves + (moves === 1 ? ' move · ' : ' moves · ') + fmt(time);
    $('hud-runs').textContent = doneSuits.length + '/8 runs';
    $('hud-mode-name').textContent = SUITS_LABEL[suitMode];
    var dots = $('sb-runs').children;
    for (var di = 0; di < dots.length; di++) dots[di].className = di < doneSuits.length ? 'on' : '';
    $('btn-undo').disabled = !history.length;
    $('btn-deal').disabled = !stock.length;
  }
  function showMsg(text) {
    msgEl.textContent = text; msgEl.classList.remove('hidden');
    clearTimeout(msgTimer);
    msgTimer = setTimeout(function () { msgEl.classList.add('hidden'); }, 3400);
  }
  function announce(text) { srEl.textContent = text; }
  var panelCb = {};
  function showPanel(eyebrow, text, primaryLabel, primaryCb, secondaryLabel, secondaryCb) {
    $('ov-title').textContent = eyebrow;
    $('ov-text').textContent = text;
    var bp = $('ov-primary'), bs = $('ov-secondary');
    bp.textContent = primaryLabel; panelCb.primary = primaryCb;
    if (secondaryLabel) { bs.textContent = secondaryLabel; bs.classList.remove('hidden'); panelCb.secondary = secondaryCb; }
    else bs.classList.add('hidden');
    overlayEl.classList.remove('hidden');
    bp.focus();
  }
  $('ov-primary').addEventListener('click', function () { if (panelCb.primary) panelCb.primary(); });
  $('ov-secondary').addEventListener('click', function () { if (panelCb.secondary) panelCb.secondary(); });
  $('ov-menu').addEventListener('click', toMenu);

  function pause() {
    if (state !== 'playing') return;
    state = 'paused'; save();
    showPanel('Paused', SUITS_LABEL[suitMode] + ' · Score ' + score + ' · ' + moves + ' moves · ' + doneSuits.length + '/8 runs',
      'Resume', resume, 'New game', function () { freshStart(suitMode, true); });
  }
  function resume() { if (state !== 'paused') return; state = 'playing'; overlayEl.classList.add('hidden'); }
  function toMenu() {
    save();
    state = 'menu';
    overlayEl.classList.add('hidden');
    hudEl.classList.add('hidden'); barEl.classList.add('hidden');
    refreshStart();
    startEl.classList.remove('hidden');
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden && state === 'playing') pause(); });
  window.addEventListener('blur', function () { if (state === 'playing') pause(); });

  function toggleSound() {
    muted = !muted; store.set('muted', muted); paintSound();
    if (!muted) tone(660, 0.06, 'triangle', 0.07);
  }
  function paintSound() {
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', String(!muted));
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  $('btn-sound').addEventListener('click', function (e) { toggleSound(); e.currentTarget.blur(); });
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
    tone(660, 0.05, 'triangle', 0.05); btnFs.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  $('btn-pause').addEventListener('click', function (e) { pause(); e.currentTarget.blur(); });
  $('btn-undo').addEventListener('click', function (e) { undo(); e.currentTarget.blur(); });
  $('btn-hint').addEventListener('click', function (e) { showHint(); e.currentTarget.blur(); });
  $('btn-deal').addEventListener('click', function (e) { dealStock(); e.currentTarget.blur(); });
  $('btn-new').addEventListener('click', function (e) { freshStart(suitMode, true); e.currentTarget.blur(); });

  // ── schermata iniziale ──
  function bestText(mode) {
    var b = store.get('best-' + mode, 0);
    return b ? ' Best score: ' + b + '.' : '';
  }
  function refreshStart() {
    var sv = loadSave();
    if (sv && sv.moves > 0) {
      $('card1-title').textContent = 'Continue';
      $('card1-text').textContent = 'Your ' + SUITS_LABEL[sv.mode || 0] + ' game is waiting: score ' + sv.score + ', ' +
        sv.moves + ' moves, ' + (sv.doneSuits || []).length + '/8 runs, ' + fmt(sv.time || 0) + ' on the clock.';
      $('btn-play').textContent = 'Continue game';
      $('btn-play-alt').classList.remove('hidden');
    } else {
      $('card1-title').textContent = '1 suit';
      $('card1-text').textContent = 'Relaxing: every card is a spade, so runs group together easily.' + bestText(0);
      $('btn-play').textContent = 'Play 1 suit';
      $('btn-play-alt').classList.add('hidden');
    }
    $('card2-text').textContent = 'A real challenge: spades and hearts, so same-suit runs take planning.' + bestText(1);
    $('card3-text').textContent = 'Expert: all four suits, the classic hard Spider.' + bestText(2);
    var wins = store.get('wins', 0) || 0, played = store.get('played', 0) || 0;
    $('record').textContent = wins
      ? 'Wins: ' + wins + (played ? ' of ' + played + ' games' : '') + ' · Tip: an empty column is your best tool.'
      : 'Tip: prefer moves that turn over a face-down card, and keep an empty column free.';
  }
  $('btn-play').addEventListener('click', function () {
    var sv = loadSave();
    if (sv && sv.moves > 0) continueGame(); else freshStart(0, true);
  });
  $('btn-play-alt').addEventListener('click', function () { freshStart(0, true); });
  $('btn-mode1').addEventListener('click', function () { freshStart(1, true); });
  $('btn-mode2').addEventListener('click', function () { freshStart(2, true); });

  // ── disposizioni per screenshot e prove ──
  function arrange(n) {
    suppressSave = true;
    clearTimeout(stuckTimer);
    if (n === 4 || n === 5 || n === 6) {
      // 4: ultima scala da completare (Asso sulla colonna K..2) · 5: stallo
      suitMode = 0; history = []; time = 420; won = false; flying = []; hintMark = null; selection = null;
      if (n === 4) {
        doneSuits = [0, 0, 0, 0, 0, 0, 0];
        cols = Array.from({ length: 10 }, function () { return []; });
        for (var r = 13; r >= 2; r--) cols[0].push({ r: r, s: 0, up: true });
        cols[1].push({ r: 1, s: 0, up: true });
        stock = []; score = 1190; moves = 118;
      } else if (n === 5) {
        doneSuits = [];
        cols = Array.from({ length: 10 }, function (_, i) { return [{ r: 13, s: i % 4, up: true }]; });
        stock = []; score = 402; moves = 99;
      } else {
        // 6: colonna vuota con stock pieno (deal bloccato da spiegare)
        doneSuits = [];
        cols = Array.from({ length: 10 }, function (_, i) { return i < 9 ? [{ r: 13, s: 0, up: true }] : []; });
        stock = Array.from({ length: 10 }, function () { return { r: 7, s: 0, up: false }; });
        score = 480; moves = 20;
      }
      enterGame(); updateHud();
      if (n === 5) { suppressSave = false; scheduleStuckCheck(); }
      return;
    }
    var modes = [0, 0, 1, 2], seeds = [0, 1234, 8812, 30210], steps = [0, 26, 34, 20], times = [0, 184, 371, 95];
    suitMode = modes[n] || 0;
    deal(seeds[n] || 1234);
    doneSuits = []; score = 500; moves = 0; history = []; time = times[n] || 0; won = false;
    flying = []; particles = []; hintMark = null; selection = null;
    enterGame();
    for (var k = 0; k < (steps[n] || 0); k++) {
      var ms = legalMoves().filter(function (m) { return m.v > -5; });
      if (ms.length) move(ms[0].a, ms[0].idx, ms[0].b);
      else if (stock.length && !cols.some(function (c) { return !c.length; })) dealStock();
      else break;
    }
    flying = []; particles = []; time = times[n] || 0;
    if (n === 2) showHint();
    updateHud();
  }
  window.__spider = {
    arrange: arrange,
    state: function () {
      return {
        state: state, mode: suitMode, score: score, moves: moves, time: Math.floor(time), won: won,
        done: doneSuits.length, stock: stock.length, history: history.length,
        cols: cols.map(function (c) { return c.map(function (x) { return [x.r, x.s, x.up ? 1 : 0]; }); }),
        legal: legalMoves().length,
        hint: (function () { var m = legalMoves().filter(function (x) { return x.v > -5; })[0]; return m ? { a: m.a, idx: m.idx, b: m.b, v: m.v } : null; })()
      };
    },
    geo: function () { return { cw: geo.cw, ch: geo.ch, top: geo.top, rowY: geo.rowY, x0: geo.x0, gap: geo.gap }; },
    cardXY: function (i, k) {
      var p = cardPos(i, k), o = offsets(cols[i]);
      var h = k === cols[i].length - 1 ? geo.ch : (cols[i][k].up ? o.up : o.down);
      return { x: p.x + geo.cw / 2, y: p.y + Math.min(geo.ch / 2, h / 2 + 3) };
    },
    colXY: function (i) { return { x: colX(i) + geo.cw / 2, y: geo.top + geo.ch / 2 }; },
    stockXY: function () { return { x: stockX() + geo.cw / 2, y: geo.rowY + geo.ch / 2 }; }
  };

  // ── avvio ──
  suitMode = clamp(store.get('suits', 0) || 0, 0, 2);
  deal(1234);
  doneSuits = []; score = 500; moves = 0; history = []; time = 0; won = false;
  resize(); paintSound(); refreshStart(); updateHud();
  requestAnimationFrame(loop);
})();

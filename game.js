// ================================================================
//  SPIDER SOLITAIRE — PewPlay
//  @bg #0f4a33
//  @accent #f2b632
//  @files cards.js
//  10 colonne, 104 carte, 1, 2 o 4 semi. Trascina o tocca per muovere,
//  annulla, suggerimento, punteggio classico (500 − mosse + 100 a scala).
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store } = PP;
  const C = window.Cards;

  const GAME_ID = 'spider-solitaire';
  const SUITS = ['1 suit', '2 suits', '4 suits'];

  let suitMode = 0;
  let cols, stock, done, score, moves, history, time, won;
  let geo = { cw: 60, ch: 84, x0: 0, gap: 6, top: 90 };
  let drag = null, hint = null, hintT = 0, flying = [];
  let btns = [];

  const bestKey = () => `best-${suitMode}`;

  // ── MAZZO ───────────────────────────────────────
  function deal() {
    const suits = suitMode === 0 ? [0] : suitMode === 1 ? [0, 1] : [0, 1, 2, 3];
    const deck = [];
    const copies = 8 / suits.length;
    for (let k = 0; k < copies; k++) for (const s of suits) for (let r = 1; r <= 13; r++) deck.push({ r, s, up: false });
    PP.shuffle(deck);
    cols = Array.from({ length: 10 }, () => []);
    for (let i = 0; i < 54; i++) cols[i % 10].push(deck.pop());
    for (const c of cols) c[c.length - 1].up = true;
    stock = deck; // 50 carte
  }

  function start() {
    deal();
    done = 0; score = 500; moves = 0; history = []; time = 0; won = false;
    drag = null; hint = null; flying = [];
    layout();
  }

  // ── REGOLE ──────────────────────────────────────
  // indice dal quale la colonna è una sequenza dello stesso seme in ordine
  function runStart(col) {
    let i = col.length - 1;
    if (i < 0) return -1;
    while (i > 0 && col[i - 1].up && col[i - 1].s === col[i].s && col[i - 1].r === col[i].r + 1) i--;
    return i;
  }
  const canPick = (ci, idx) => cols[ci][idx] && cols[ci][idx].up && idx >= runStart(cols[ci]);
  function canDrop(ci, card) { const col = cols[ci]; return !col.length || col[col.length - 1].r === card.r + 1; }

  function snapshot() { return { cols: cols.map(c => c.map(x => ({ ...x }))), stock: stock.map(x => ({ ...x })), done, score, moves }; }
  function restore(s) { cols = s.cols; stock = s.stock; done = s.done; score = s.score; moves = s.moves; }

  function move(from, idx, to) {
    history.push(snapshot());
    const run = cols[from].splice(idx);
    cols[to].push(...run);
    const top = cols[from][cols[from].length - 1];
    if (top && !top.up) { top.up = true; sfx.tone(700, 0.05, 'sine', 0.08, null, 0.05); }
    score--; moves++;
    sfx.tone(440 + run.length * 20, 0.05, 'triangle', 0.1);
    checkComplete(to);
    hint = null;
  }

  function checkComplete(ci) {
    const col = cols[ci];
    if (col.length < 13) return;
    const tail = col.slice(-13);
    for (let i = 0; i < 13; i++) if (!tail[i].up || tail[i].s !== tail[0].s || tail[i].r !== 13 - i) return;
    const p = cardPos(ci, col.length - 1);
    col.splice(-13);
    done++; score += 100;
    const top = col[col.length - 1];
    if (top && !top.up) top.up = true;
    for (let i = 0; i < 13; i++) flying.push({ card: tail[12 - i], x: p.x, y: p.y, tx: foundX(done - 1), ty: geo.top - geo.ch - 10, t: -i * 0.04 });
    PP.burst(p.x + geo.cw / 2, p.y + geo.ch / 2, ['#f2b632', '#fff', '#7de0b0'], 30, 260, 4, 0.9, 200);
    sfx.chord([523, 659, 784, 1047], 0.25, 'triangle', 0.12, 0.06);
    if (done === 8) win();
  }

  function dealStock() {
    if (!stock.length) return;
    if (cols.some(c => !c.length)) { PP.floatText('Fill every column first', PP.W / 2, geo.top + geo.ch, '#ffd98a', 16); sfx.tone(170, 0.1, 'square', 0.06); return; }
    history.push(snapshot());
    for (let i = 0; i < 10; i++) { const c = stock.pop(); c.up = true; cols[i].push(c); }
    score--; moves++;
    sfx.noise(0.2, 0.12, 3000);
    for (let i = 0; i < 10; i++) checkComplete(i);
    hint = null;
  }

  function undo() {
    const s = history.pop();
    if (!s) return;
    restore(s); hint = null; score--;
    sfx.tone(420, 0.08, 'sine', 0.1, 300);
  }

  function findHint() {
    const opts = [];
    for (let a = 0; a < 10; a++) {
      const st = runStart(cols[a]); if (st < 0) continue;
      for (let idx = st; idx < cols[a].length; idx++) {
        const card = cols[a][idx];
        for (let b = 0; b < 10; b++) {
          if (a === b || !cols[b].length) continue;
          const t = cols[b][cols[b].length - 1];
          if (t.r !== card.r + 1) continue;
          let v = 1;
          if (t.s === card.s) v += 5;
          if (idx === 0) v -= 3;                       // svuotare la colonna non conta molto se la carta sotto è già scoperta
          if (idx > 0 && !cols[a][idx - 1].up) v += 4; // scopre una carta
          if (idx > 0 && cols[a][idx - 1].up && cols[a][idx - 1].r === card.r + 1 && cols[a][idx - 1].s === card.s) v -= 10; // inutile
          opts.push({ a, idx, b, v });
        }
      }
    }
    opts.sort((x, y) => y.v - x.v);
    return opts.find(o => o.v > -5) || null;
  }
  function showHint() {
    const h = findHint();
    if (h) { hint = h; hintT = 2; sfx.tone(880, 0.1, 'sine', 0.08); }
    else if (stock.length) { PP.floatText('Deal new cards', PP.W - geo.cw, geo.top - 20, '#ffd98a', 16); }
    else PP.floatText('No moves left — try Undo', PP.W / 2, PP.H / 2, '#ffd98a', 18);
  }

  function win() {
    won = true;
    const b = store.get(bestKey(), 0);
    const rec = score > b;
    if (rec) store.set(bestKey(), score);
    sfx.win();
    PP.burst(PP.W / 2, PP.H / 2, ['#f2b632', '#fff', '#7de0b0', '#ff6b8b'], 70, 450, 5, 1.6, 300);
    PP.game.overDelay = 1600;
    PP.over(rec ? 'New best score!' : 'You won!', `${SUITS[suitMode]} · Score ${score} · ${moves} moves · ${fmt(time)}\nBest: ${Math.max(score, b)}`);
  }

  const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // ── GEOMETRIA ───────────────────────────────────
  function layout() {
    const pad = 8;
    const cw = Math.min((PP.W - pad * 2) / 10.5, (PP.H - 110) / 6.2, 100);
    const ch = cw * 1.4;
    const gap = (PP.W - pad * 2 - cw * 10) / 9;
    geo = { cw, ch, gap, x0: pad, top: 62 + ch + 12 };
  }
  const colX = i => geo.x0 + i * (geo.cw + geo.gap);
  const foundX = k => geo.x0 + k * (geo.cw * 0.36);
  function offsets(col) {
    // passi verticali: compressi se la colonna non entra
    const avail = PP.H - geo.top - geo.ch - 10;
    let down = geo.ch * 0.12, up = geo.ch * 0.27;
    const nd = col.filter(c => !c.up).length, nu = col.length - nd;
    const need = nd * down + Math.max(0, nu - 1) * up;
    if (need > avail && need > 0) { const k = avail / need; down *= Math.max(0.5, k); up = Math.max(geo.ch * 0.1, (avail - nd * down) / Math.max(1, nu - 1)); }
    return { down, up };
  }
  function cardPos(ci, idx) {
    const col = cols[ci], o = offsets(col);
    let y = geo.top;
    for (let i = 0; i < idx; i++) y += col[i].up ? o.up : o.down;
    return { x: colX(ci), y };
  }

  // ── AGGIORNAMENTO E DISEGNO ─────────────────────
  function update(dt) {
    if (!won) time += dt;
    hintT = Math.max(0, hintT - dt); if (!hintT) hint = null;
    for (const f of flying) f.t += dt * 2.5;
    flying = flying.filter(f => f.t < 1);
  }

  function draw(ctx, W, H) {
    layout();
    const g = ctx.createRadialGradient(W / 2, H * 0.4, 20, W / 2, H / 2, Math.max(W, H) * 0.8);
    g.addColorStop(0, '#1a6b4a'); g.addColorStop(1, '#083020');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (!cols) return;
    const { cw, ch } = geo;
    const rowY = geo.top - ch - 10;
    // scale completate
    for (let k = 0; k < 8; k++) {
      if (k < done) C.face(ctx, foundX(k), rowY, cw, ch, { r: 13, s: k % (suitMode === 0 ? 1 : suitMode === 1 ? 2 : 4) });
      else if (k === done) C.slot(ctx, foundX(k), rowY, cw, ch, 'K');
    }
    // mazzo
    const sx = W - geo.x0 - cw;
    const piles = Math.ceil(stock.length / 10);
    for (let k = 0; k < piles; k++) C.back(ctx, sx - k * cw * 0.18, rowY, cw, ch, '#c0392b');
    if (!piles) C.slot(ctx, sx, rowY, cw, ch, '');
    if (piles) PP.text(`${piles}`, sx + cw / 2, rowY + ch + 1, 11, 'rgba(255,255,255,.7)', 'center', 700, 'top');
    // colonne
    for (let i = 0; i < 10; i++) {
      const col = cols[i];
      if (!col.length) C.slot(ctx, colX(i), geo.top, cw, ch, null);
      const o = offsets(col);
      let y = geo.top;
      for (let k = 0; k < col.length; k++) {
        const card = col[k];
        if (drag && drag.from === i && k >= drag.idx) break;
        const hl = hint && ((hint.a === i && k >= hint.idx) || (hint.b === i && k === col.length - 1)) ? 'hint' : null;
        if (card.up) C.face(ctx, colX(i), y, cw, ch, card, hl); else C.back(ctx, colX(i), y, cw, ch, '#c0392b');
        y += card.up ? o.up : o.down;
      }
    }
    // carte che volano alla pila completata
    for (const f of flying) {
      const t = PP.easeInOut(clamp(f.t, 0, 1));
      C.face(ctx, PP.lerp(f.x, f.tx, t), PP.lerp(f.y, f.ty, t) - Math.sin(t * Math.PI) * 60, cw, ch, f.card);
    }
    // carte trascinate
    if (drag && drag.moved) {
      const run = cols[drag.from].slice(drag.idx);
      const o = offsets(cols[drag.from]);
      run.forEach((c, k) => C.face(ctx, drag.x - drag.dx, drag.y - drag.dy + k * Math.max(o.up, ch * 0.22), cw, ch, c, k === 0 ? 'sel' : null));
    }
    PP.drawFx();
    // barra superiore
    PP.text(`Score ${score}`, 12, 22, 15, '#fff', 'left', 800);
    PP.text(`${moves} moves · ${fmt(time)}`, 12, 42, 11, 'rgba(255,255,255,.7)', 'left', 600);
    btns = [];
    const bw = Math.min(70, (W - 250) / 2), bh = 40, by = 10;
    const bx = Math.max(120, W / 2 - bw - 4);
    if (bw >= 50) {
      btns.push({ n: 'Undo', x: bx, y: by, w: bw, h: bh }, { n: 'Hint', x: bx + bw + 8, y: by, w: bw, h: bh });
      for (const b of btns) { PP.rr(b.x, b.y, b.w, b.h, 10); ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fill(); PP.text(b.n, b.x + b.w / 2, b.y + b.h / 2 + 1, 13, b.n === 'Undo' && !history.length ? 'rgba(255,255,255,.35)' : '#fff', 'center', 700); }
    }
  }

  // ── INPUT ───────────────────────────────────────
  function hitCard(p) {
    for (let i = 0; i < 10; i++) {
      if (p.x < colX(i) || p.x > colX(i) + geo.cw) continue;
      const col = cols[i];
      for (let k = col.length - 1; k >= 0; k--) {
        const pos = cardPos(i, k);
        const h = k === col.length - 1 ? geo.ch : (col[k].up ? offsets(col).up : offsets(col).down);
        if (p.y >= pos.y && p.y <= pos.y + Math.max(h, 1)) return { ci: i, idx: k, pos };
      }
      if (!col.length && p.y >= geo.top && p.y <= geo.top + geo.ch) return { ci: i, idx: -1 };
      return { ci: i, idx: -2 };
    }
    return null;
  }
  function pointerDown(p) {
    for (const b of btns) if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) { if (b.n === 'Undo') undo(); else showHint(); return; }
    const rowY = geo.top - geo.ch - 10, sx = PP.W - geo.x0 - geo.cw;
    if (p.y >= rowY && p.y <= rowY + geo.ch && p.x >= sx - geo.cw * 0.9) { dealStock(); return; }
    const h = hitCard(p);
    if (!h || h.idx < 0) return;
    if (!canPick(h.ci, h.idx)) { sfx.tone(170, 0.06, 'square', 0.05); return; }
    drag = { from: h.ci, idx: h.idx, x: p.x, y: p.y, dx: p.x - h.pos.x, dy: p.y - h.pos.y, sx: p.x, sy: p.y, moved: false };
  }
  function pointerMove(p) {
    if (!drag) return;
    drag.x = p.x; drag.y = p.y;
    if (Math.hypot(p.x - drag.sx, p.y - drag.sy) > 8) drag.moved = true;
  }
  function pointerUp(p) {
    if (!drag) return;
    const d = drag; drag = null;
    const card = cols[d.from][d.idx];
    if (!d.moved) {
      // tocco: va nella colonna migliore
      let best = -1, bv = -1;
      for (let b = 0; b < 10; b++) {
        if (b === d.from || !canDrop(b, card)) continue;
        const col = cols[b];
        const v = !col.length ? 1 : col[col.length - 1].s === card.s ? 3 : 2;
        if (v > bv) { bv = v; best = b; }
      }
      if (best >= 0) move(d.from, d.idx, best); else sfx.tone(170, 0.06, 'square', 0.05);
      return;
    }
    // rilascio: la colonna sotto il centro delle carte trascinate
    const cx = p.x - d.dx + geo.cw / 2;
    let target = -1, bd = Infinity;
    for (let b = 0; b < 10; b++) { const dd = Math.abs(colX(b) + geo.cw / 2 - cx); if (dd < bd) { bd = dd; target = b; } }
    if (target >= 0 && target !== d.from && bd < geo.cw && canDrop(target, card)) move(d.from, d.idx, target);
    else sfx.tone(200, 0.05, 'sine', 0.05);
  }
  function keyDown(code) { if (code === 'KeyZ' || code === 'Backspace') undo(); if (code === 'KeyH') showHint(); if (code === 'KeyD' || code === 'Space') dealStock(); }

  function demo(n) {
    suitMode = [0, 1, 2, 0][n];
    start();
    // gioca automaticamente un po' di mosse dai suggerimenti
    const steps = [0, 30, 45, 18][n];
    for (let k = 0; k < steps; k++) { const h = findHint(); if (h) move(h.a, h.idx, h.b); else if (stock.length && !cols.some(c => !c.length)) dealStock(); else break; }
    flying = []; time = [0, 184, 371, 95][n];
    if (n === 1) { const h = findHint(); if (h) { hint = h; hintT = 99; } }
    if (n === 3) { done = 2; }
    PP.clearFx();
  }

  function icon(c, S) {
    const g = c.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S * 0.7);
    g.addColorStop(0, '#1f7a54'); g.addColorStop(1, '#083020');
    c.fillStyle = g; c.fillRect(0, 0, S, S);
    const w = S * 0.3, h = w * 1.4;
    C.face(c, S * 0.2, S * 0.2, w, h, { r: 13, s: 0 });
    C.face(c, S * 0.35, S * 0.3, w, h, { r: 12, s: 0 });
    C.face(c, S * 0.5, S * 0.4, w, h, { r: 11, s: 0 });
    // ragnetto stilizzato
    c.strokeStyle = '#1c1f2b'; c.lineWidth = S * 0.012;
    const sx = S * 0.73, sy = S * 0.3;
    for (let i = 0; i < 4; i++) for (const sg of [-1, 1]) { c.beginPath(); c.moveTo(sx, sy); c.quadraticCurveTo(sx + sg * S * 0.06, sy - S * 0.04 + i * S * 0.025, sx + sg * S * 0.1, sy + S * 0.01 + i * S * 0.03); c.stroke(); }
    c.fillStyle = '#1c1f2b'; c.beginPath(); c.ellipse(sx, sy, S * 0.035, S * 0.045, 0, 0, 7); c.fill();
  }

  PP.run({
    id: GAME_ID,
    title: 'Spider Solitaire',
    intro: 'Build runs from King to Ace in the same suit to clear them.\nDrag cards or tap to move them. Tap the deck to deal a new row.',
    choices: () => [{ label: 'Difficulty', options: SUITS, value: suitMode, onChange: i => { suitMode = i; store.set('suits', i); PP.showMain(); } }],
    bestText: () => { const b = store.get(bestKey(), 0); return b ? `Best score (${SUITS[suitMode]}): ${b}` : ''; },
    pauseText: () => `Score ${score} · ${moves} moves`,
    init() { suitMode = store.get('suits', 0); },
    start, update, draw, pointerDown, pointerMove, pointerUp, keyDown, demo, icon,
  });
})();

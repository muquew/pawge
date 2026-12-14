/**
 * Pawge pixel prototype — a chameleon, drawn entirely in code.
 * No image assets. Signature spiral tail, casque crest, independently
 * rotating turret eyes, zygodactyl gripping feet, dorsal spines.
 * Core mechanic: skin color shifts to match the element it stands on.
 * Skills are tongue work: lash, grab-pull, and a threat color-flash.
 */
(function () {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- color math ---------- */
  const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const rgbCss = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  function rgbHsl(c) {
    let [r, g, b] = c.map((v) => v / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0;
    const l = (mx + mn) / 2, d = mx - mn;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (d) {
      if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return [h, s, l];
  }
  function hslRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    const f = (p, q, t) => { if (t < 0) t += 1; if (t > 1) t -= 1;
      return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    if (!s) return [l * 255, l * 255, l * 255];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
  }
  // derive a full skin palette from one base color.
  // Barring/stripe stay in-hue so camouflage actually matches the element;
  // a threat flash (flashK 0..1) only ignites the bars toward the
  // complementary hue, the way a real panther chameleon displays.
  function palette(base, flashK) {
    let [h, s, l] = rgbHsl(base);
    s = Math.max(0.42, Math.min(0.78, s));
    l = Math.max(0.36, Math.min(0.58, l));
    const fk = flashK || 0;
    const barHue = h + 150 * fk;
    return {
      outline: rgbCss(hslRgb(h, Math.min(0.65, s * 0.85), 0.15)),
      deep: rgbCss(hslRgb(h, s, l - 0.15)),
      body: rgbCss(hslRgb(h, s, l)),
      light: rgbCss(hslRgb(h - 6, s * 0.95, l + 0.11)),
      belly: rgbCss(hslRgb(h - 12, s * 0.42, Math.min(0.76, l + 0.21))),
      bar: rgbCss(hslRgb(barHue, Math.min(0.88, s + 0.22 * fk), l - 0.07 + 0.24 * fk)),
      stripe: rgbCss(hslRgb(h - 14, s * 0.45, Math.min(0.82, l + 0.22 + 0.08 * fk))),
      crest: rgbCss(hslRgb(h + 10 * fk, s, l - 0.09)),
    };
  }
  const NATURAL = hexRgb('#3f9e57');
  const INK = '#263238', CORAL = '#ff6b5e', TONGUE = '#e2547a', TONGUE_D = '#b93a5c';

  /* ---------- sprite ---------- */
  const GW = 48, GH = 32, SCALE = 3;
  const W = GW * SCALE, H = GH * SCALE; // 144 x 96 px pet
  const sprite = document.createElement('canvas'); sprite.width = GW; sprite.height = GH;
  const sg = sprite.getContext('2d');

  function drawCham(g, P, pose) {
    const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const disc = (cx, cy, r, c) => { for (let y = -r; y <= r; y++) { const w = Math.sqrt(Math.max(0, r * r - y * y)); px(cx - w, cy + y, w * 2 + 1, 1, c); } };
    const seg = (x1, y1, x2, y2, w, c) => {
      const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1)));
      for (let i = 0; i <= n; i++) px(x1 + (x2 - x1) * i / n - w / 2, y1 + (y2 - y1) * i / n - w / 2, w, w, c);
    };
    const bob = pose.bob || 0, rock = pose.rock || 0;
    const by = bob; // vertical offset applied to the whole animal
    const lean = rock * 0.35; // head leads, rump lags, when rocking

    /* ----- spiral tail: thick base, clear negative space, subtle bands ----- */
    const curl = pose.tailCurl == null ? 0.75 : pose.tailCurl;
    const sway = Math.sin(pose.t / 760) * 0.9;
    const tailPts = [];
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      tailPts.push([12.5 - k * 6.5, 18.5 + by + Math.sin(k * 1.7) * 3.4 + k * 5.2 + sway * k]);
    }
    const cx = 5.8 + sway * 0.5, cy = 24.2 + by;
    const turns = 1.05 + curl * 1.15, r0 = 5.7 - curl * 1.0;
    for (let i = 1; i <= 30; i++) {
      const k = i / 30, a = -Math.PI * 0.5 + k * turns * Math.PI * 2;
      const r = r0 * (1 - k * 0.8);
      tailPts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.94]);
    }
    // outline pass first (slightly wider, dark), then body, then band ticks
    tailPts.forEach((p, i) => { const w = Math.max(1.5, 4.2 - i * 0.08); px(p[0] - w / 2, p[1] - w / 2 + 0.7, w, w, P.outline); });
    tailPts.forEach((p, i) => {
      const w = Math.max(1.2, 3.7 - i * 0.075);
      px(p[0] - w / 2, p[1] - w / 2, w, w, (i % 7 === 3 || i % 7 === 4) ? P.bar : P.body);
      if (w > 2.4) px(p[0] - w / 2, p[1] - w / 2, w, 1, P.light);
    });

    /* ----- legs: angled thigh, vertical shin, two-toe grip ----- */
    const gait = pose.gait || 0;
    const foot = (hipX, phase, far) => {
      const lift = pose.walking ? Math.max(0, Math.sin(gait + phase)) * 2.8 : 0;
      const swing = pose.walking ? Math.cos(gait + phase) * 2.4 : 0;
      const fx = hipX + swing + (pose.climb ? (far ? -1.5 : 1.5) : 0);
      const fy = 28.6 - lift + (pose.dangle ? 2.2 + Math.sin(pose.t / 320 + phase) * 1.2 : 0);
      const front = hipX > 24;
      const kx = hipX + (front ? 3.4 : -3.4) + swing * 0.4, ky = 24.6 + by - lift * 0.45;
      const c = far ? P.deep : P.body, cd = far ? P.outline : P.deep;
      seg(hipX, 20.8 + by, kx, ky, 3.7, c); disc(hipX, 21.2 + by, 2.1, c);
      seg(kx, ky, fx, fy - 0.8, 2.6, c); disc(kx, ky, 1.4, c);
      if (!far) px(kx - 1.4, ky - 1.6, 2.4, 1, P.light);
      // zygodactyl grip: opposing toe groups wrapping the edge
      px(fx - 2.4, fy, 2.2, 1.5, cd); px(fx + 0.5, fy, 2.4, 1.5, cd);
      px(fx - 2.9, fy + 1.1, 1.3, 1.2, cd); px(fx + 2.2, fy + 1.1, 1.3, 1.2, cd);
    };
    foot(32.5, Math.PI, true);   // far front
    foot(15.0, 0, true);         // far hind

    /* ----- body + head: one authored silhouette, scanline filled ----- */
    // Profile facing right: high arched back, casque helmet swept back,
    // blunt snout, throat pouch, curved belly. Laterally compressed.
    const aimDip = pose.aim ? 0.7 : 0;
    const outline = [
      [11.5, 17.5], [12.8, 11.8], [16, 8.2], [20.5, 6.0], [25, 5.4], [29.5, 6.4],
      [32.5, 8.4],                       // back rises into the casque
      [32.8, 3.8], [35.0, 1.6], [37.8, 2.6], [39.2, 5.8],   // casque peak
      [41.4, 7.8], [44.0, 9.8], [45.8, 11.6],              // forehead -> snout
      [46.0, 13.4], [44.8, 14.8], [42.8, 15.8],             // nose, mouth, chin
      [40.6, 17.8], [38.4, 20.0], [35.5, 22.0],             // throat -> chest
      [30, 23.4], [23, 23.8], [17, 23.2], [13, 21.4], [11.5, 19.5],
    ].map(([x, y]) => [x + (x > 30 ? lean + (pose.aim ? 0.8 : 0) : lean * 0.3), y + by + (x > 38 ? aimDip : 0)]);
    const rowSpan = (y) => {
      let lo = 1e9, hi = -1e9;
      for (let i = 0; i < outline.length; i++) {
        const [x1, y1] = outline[i], [x2, y2] = outline[(i + 1) % outline.length];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
          const x = x1 + (y - y1) / (y2 - y1) * (x2 - x1);
          lo = Math.min(lo, x); hi = Math.max(hi, x);
        }
      }
      return hi > lo ? [lo, hi] : null;
    };
    for (let y = 2; y <= 24; y++) {
      const span = rowSpan(y + 0.5); if (!span) continue;
      const [x0, x1] = span;
      const base = y <= 7 ? P.light : y >= 23 ? P.belly : P.body;
      px(x0, y, x1 - x0, 1, base);
      // vertical flank barring (the pattern that ignites on flash)
      for (const bx of [17.5, 23.5, 29.5]) {
        const wob = Math.sin((y - 8) / 15 * Math.PI) * 1.1;
        if (y >= 8 && y <= 21) px(Math.max(x0 + 1, bx + wob), y, 2.6, 1, P.bar);
      }
      // one continuous pale lateral stripe, shoulder to rump
      if (y === 15) px(14, y, 22, 1, P.stripe);
      // selective outline: dark edge all round, 1px
      px(x0, y, 1, 1, P.outline); px(x1 - 1, y, 1, 1, P.outline);
      if (y <= 3) px(x0 + 1, y, x1 - x0 - 2, 1, P.outline);
    }
    // dorsal crest: small serrated triangles following the arch
    for (let i = 0; i < 8; i++) {
      const x = 14.5 + i * 2.45, topY = 8.2 - Math.sin(i / 7 * Math.PI) * 2.3 + by;
      const hgt = 1.7 + Math.sin(i / 7 * Math.PI) * 0.9 + (pose.flash ? 0.7 : 0);
      px(x, topY - hgt, 1.5, hgt, P.crest); px(x, topY - hgt, 1, 1, P.outline);
    }
    // gular (throat) crest serration
    const fan = pose.flash ? 2.6 : 1.5;
    for (let i = 0; i < 5; i++) {
      const x = 37.5 + i * 1.35 + lean, y = 20.6 - i * 0.55 + by;
      px(x, y, 1.1, fan - Math.abs(i - 2) * 0.4, P.crest);
    }
    // mouth line + nostril; jaw drops open to fire the tongue
    const mx = 45.2 + lean + (pose.aim ? 0.8 : 0), my = 14.6 + by + aimDip;
    px(mx - 4.6, my, 4.8, 1, P.outline);
    if (pose.mouthOpen) { px(mx - 3.6, my + 1, 3.8, 2, '#7c2d3e'); px(mx - 0.6, my + 1.6, 1.6, 1.2, TONGUE); }
    px(mx - 0.8, my - 2.2, 1.1, 1.1, P.outline);

    /* ----- turret eyes: shaded cones, pupils roam independently ----- */
    const eye = (ex, ey, r, look, lid, far) => {
      disc(ex, ey + 0.5, r + 0.8, P.outline);
      disc(ex, ey, r + 0.5, far ? P.deep : P.body);
      disc(ex - r * 0.25, ey - r * 0.3, r * 0.72, far ? P.body : P.light);
      if (lid > 0.55) {
        px(ex - r * 0.8, ey, r * 1.6, 1.1, P.outline);
      } else {
        const pxp = ex + look.x * r * 0.52, pyp = ey + look.y * r * 0.52;
        disc(pxp, pyp, Math.max(1.1, r * 0.42), '#1c1408');
        px(pxp - 0.7, pyp - 1, 1, 1, '#fff8e6');
        if (lid > 0.08) px(ex - r, ey - r, r * 2, lid * r * 1.5, far ? P.deep : P.body);
      }
    };
    eye(33.6 + lean * 0.6, 4.9 + by, 1.9, pose.eyeB, pose.lidB, true);   // far turret over the casque
    eye(39.6 + lean, 10.2 + by + aimDip * 0.6, 3.6, pose.eyeA, pose.lidA, false);

    /* ----- near legs over body ----- */
    foot(33.5, 0, false);
    foot(16.0, Math.PI, false);
  }

  /* ---------- canvas & matter ---------- */
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;z-index:50;pointer-events:none;image-rendering:pixelated';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  function resize() { canvas.width = innerWidth; canvas.height = innerHeight; }
  addEventListener('resize', resize); resize();

  const particles = [], rings = [], stains = [], trail = [];
  const STAMPS = {
    leaf: ['00011', '00111', '01110', '11100', '11000'],
    leafB: ['010', '111', '010'],
    bit: ['11', '11'], speck: ['1'],
    drop: ['010', '111', '111', '010'],
    star: ['00100', '01110', '11111', '01010', '10001'],
  };
  let hitStop = 0;
  function spawn(x, y, kind, n, power, colors, up) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (0.6 + Math.random() * 2.2) * power;
      particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (up == null ? 1.6 : up),
        stamp: STAMPS[kind], color: colors[i % colors.length],
        size: kind === 'leaf' ? 3 : 3 + (Math.random() * 3 | 0),
        rot: (Math.random() - 0.5) * 1.2, vr: (Math.random() - 0.5) * 0.22,
        life: 1, decay: 0.009 + Math.random() * 0.012, grav: kind === 'leaf' ? 0.045 : 0.13,
        flutter: kind === 'leaf' || kind === 'leafB',
      });
    }
  }
  function drawStamp(p) {
    const s = p.size, rows = p.stamp;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    ctx.fillStyle = p.color;
    const ox = -rows[0].length * s / 2, oy = -rows.length * s / 2;
    rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') ctx.fillRect(ox + i * s, oy + j * s, s, s); });
    ctx.restore(); ctx.globalAlpha = 1;
  }
  function addStain(x, y, r, color, alpha) {
    const blobs = [];
    for (let i = 0; i < 10; i++) blobs.push({
      dx: (Math.random() - 0.5) * r * 1.7, dy: (Math.random() - 0.5) * r * 0.5,
      w: r * (0.35 + Math.random() * 0.6), h: r * (0.15 + Math.random() * 0.28),
    });
    stains.push({ x, y, blobs, color, alpha, life: 1, bloom: 0.3 });
  }

  /* ---------- perception + color sampling ---------- */
  function platforms() {
    const list = [];
    document.querySelectorAll('[data-platform]').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 60 || r.height < 18) return;
      list.push({ el, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height });
    });
    return list;
  }
  function parseColor(css) {
    const m = /rgba?\(([^)]+)\)/.exec(css || ''); if (!m) return null;
    const p = m[1].split(',').map(Number);
    if (p.length > 3 && p[3] < 0.25) return null;
    return p.slice(0, 3);
  }
  function sampleElementColor(el) {
    if (!el) return NATURAL;
    const cs = getComputedStyle(el);
    const bg = parseColor(cs.backgroundColor);
    const [bh, bs, bl] = bg ? rgbHsl(bg) : [0, 0, 1];
    let pick = null;
    if (bg && bs > 0.22 && bl > 0.16 && bl < 0.9) pick = bg;         // saturated surface: match it
    else {                                                             // pale surface: borrow accent
      const border = parseColor(cs.borderTopColor), fg = parseColor(cs.color);
      pick = (border && rgbHsl(border)[1] > 0.25) ? border
        : (fg && rgbHsl(fg)[1] > 0.2) ? fg
        : bg ? mix(bg, NATURAL, 0.55) : NATURAL;
    }
    // keep a chameleon identity: blend toward natural green, clamp liveliness
    let c = mix(pick, NATURAL, bs > 0.3 ? 0.05 : 0.26);
    let [h, s, l] = rgbHsl(c);
    return hslRgb(h, Math.max(0.42, Math.min(0.78, s)), Math.max(0.37, Math.min(0.58, l)));
  }

  /* ---------- pet & brain ---------- */
  const pet = {
    x: innerWidth - 190, y: 320, vx: 0, vy: 0, dir: -1, state: 'idle', plat: null,
    targetX: 0, t: 0, nextThink: 0, castAt: performance.now() + 11000,
    gait: 0, fromX: 0, fromY: 0, toX: 0, toY: 0, dur: 0, climbPlat: null,
    mood: 'normal', moodUntil: 0, idleSince: performance.now(),
    eyeA: { x: 0.4, y: 0 }, eyeB: { x: -0.5, y: -0.2 },
    eyeBT: 0, lidA: 0, lidB: 0, blinkAt: performance.now() + 2200,
    color: NATURAL.slice(), colorTarget: NATURAL.slice(),
    flashUntil: 0, flashStrength: 1, startleUntil: 0, groundY: 320, drag: null, pendingJump: null,
    sleepAt: performance.now() + 45000,
  };
  const bubble = document.createElement('div');
  bubble.className = 'pixel-bubble'; document.body.appendChild(bubble);
  let bubbleUntil = 0;
  function say(text, ms) { bubble.textContent = text; bubble.style.opacity = 1; bubbleUntil = performance.now() + (ms || 1500); }
  function setMood(m, ms) { pet.mood = m; pet.moodUntil = performance.now() + ms; }
  function adoptColor() { pet.colorTarget = sampleElementColor(pet.plat && pet.plat.el); }

  const SKILLS = {
    lash: { name: 'Tongue Lash!' },
    grab: { name: 'Tongue Grab!' },
    flash: { name: 'Color Flash!' },
  };
  let casting = null; // {id, target, tx, ty, phase, t, grabbed}
  function mouthPos() { return { x: pet.x + pet.dir * 58, y: pet.y - 52 }; }
  function castSkill(id) {
    if (casting || reduced || !SKILLS[id] || pet.drag) return;
    if (id === 'flash') {
      pet.state = 'cast'; pet.t = 0; casting = { id, phase: 'flash', t: 0 };
      pet.flashUntil = performance.now() + 2100; pet.flashStrength = 1;
      say(SKILLS[id].name); setMood('display', 2100);
      const m = mouthPos();
      spawn(m.x, m.y, 'leafB', 7, 1.7, ['#58b368', '#8fd07a'], 2.2);
      return;
    }
    const plats = platforms().filter((p) => p !== pet.plat && p.y + p.h > scrollY && p.y < scrollY + innerHeight);
    if (!plats.length) return;
    const target = plats[Math.random() * plats.length | 0];
    pet.dir = (target.x + target.w / 2) > pet.x ? 1 : -1;
    pet.state = 'cast'; pet.t = 0; setMood('aim', 1200);
    casting = {
      id, target, phase: 'aim', t: 0,
      tx: target.x + target.w * (0.3 + Math.random() * 0.4),
      ty: target.y + Math.min(34, target.h / 2),
    };
    say(SKILLS[id].name);
  }
  function tongueHit() {
    const c = casting;
    hitStop = 4;
    const cols = ['#58b368', '#8fd07a', '#3e8e4f', rgbCss(pet.color)];
    spawn(c.tx, c.ty, 'leaf', 9, 2.4, cols, 2.4);
    spawn(c.tx, c.ty, 'speck', 8, 2.8, cols);
    addStain(c.tx, c.ty + 8, 40, rgbCss(mix(pet.color, [255, 255, 255], 0.3)), 0.26);
    const el = c.target.el, prev = el.style.transform;
    el.style.transition = 'transform .14s cubic-bezier(.2,2.2,.4,1)';
    if (c.id === 'grab') {
      const pull = Math.max(-26, Math.min(26, (pet.x - c.tx) * 0.12));
      el.style.transform = `translate(${pull}px, 3px) scale(0.994)`;
      c.grabbed = { x: c.tx, y: c.ty, kind: Math.random() < 0.5 ? 'leaf' : 'star' };
    } else el.style.transform = 'translateY(4px) scale(0.995)';
    setTimeout(() => { el.style.transform = prev; setTimeout(() => { el.style.transition = ''; }, 170); }, 190);
    setMood('happy', 1100);
  }
  function endCast() {
    casting = null; pet.state = 'idle'; pet.idleSince = performance.now();
    pet.nextThink = performance.now() + 1500;
  }

  function think(now) {
    const plats = platforms(); if (!plats.length) return;
    const visible = plats.filter((p) => p.y + p.h > scrollY && p.y < scrollY + innerHeight);
    const pool = visible.length ? visible : plats;
    const dest = pool[Math.random() * pool.length | 0];
    const destX = dest.x + 76 + Math.random() * Math.max(10, dest.w - 152);
    if (dest === pet.plat) {
      pet.state = 'walk'; pet.targetX = destX; pet.dir = destX > pet.x ? 1 : -1;
    } else if (dest.el.dataset.climb != null && Math.abs(dest.y - pet.y) > 60 && Math.random() < 0.65) {
      pet.state = 'climb'; pet.climbPlat = dest; pet.t = 0;
      pet.fromX = pet.x; pet.fromY = pet.y;
      pet.toX = pet.x < dest.x + dest.w / 2 ? dest.x - 8 : dest.x + dest.w + 8;
      pet.toY = dest.y; pet.dur = 170; // chameleons climb deliberately
    } else {
      pet.state = 'crouch'; pet.t = 0;
      pet.pendingJump = { dest, destX };
      pet.dir = destX > pet.x ? 1 : -1;
    }
    pet.nextThink = now + 3200 + Math.random() * 3800;
  }
  function startJump() {
    const { dest, destX } = pet.pendingJump; pet.pendingJump = null;
    pet.state = 'jump'; pet.t = 0; pet.fromX = pet.x; pet.fromY = pet.y;
    pet.toX = destX; pet.toY = dest.y; pet.plat = dest;
    pet.dur = Math.max(38, Math.min(64, Math.abs(destX - pet.x) / 10));
  }
  function land(power) {
    spawn(pet.x, pet.y - 6, 'leafB', Math.round(6 * power), 1.4, ['#58b368', '#8fd07a'], 1.8);
    adoptColor();
  }

  /* ---------- interaction ---------- */
  let mouseX = innerWidth / 2, mouseY = innerHeight / 2, lastMouseT = 0;
  addEventListener('pointermove', (e) => {
    mouseX = e.clientX; mouseY = e.clientY; lastMouseT = performance.now();
    if (pet.drag) { pet.drag.x = e.clientX + scrollX; pet.drag.y = e.clientY + scrollY; }
  }, { passive: true });
  document.addEventListener('pointerdown', (e) => {
    const px = e.clientX + scrollX, py = e.clientY + scrollY;
    if (Math.abs(px - pet.x) < 58 && py > pet.y - H - 4 && py < pet.y + 6 && !reduced) {
      pet.drag = { x: px, y: py, moved: 0, sx: px, sy: py };
      pet.state = 'drag'; pet.flashUntil = performance.now() + 500; pet.flashStrength = 0.3; setMood('surprised', 600);
    }
  });
  document.addEventListener('pointerup', () => {
    if (!pet.drag) return;
    const d = pet.drag; pet.drag = null;
    if (d.moved < 8) { // poke: both eyes swivel to you, quick flash
      pet.eyeA = { x: 0, y: -0.4 }; pet.eyeB = { x: 0, y: -0.4 };
      pet.flashUntil = performance.now() + 650; pet.flashStrength = 0.35;
      setMood('happy', 1200); say(['♪', '!', '…♪'][Math.random() * 3 | 0], 900);
      spawn(pet.x, pet.y - 66, 'leafB', 9, 1.7, ['#58b368', CORAL], 2.2);
      pet.state = 'idle'; pet.idleSince = performance.now();
      pet.nextThink = performance.now() + 1700;
    } else {
      pet.state = 'fall'; pet.vy = 1; pet.vx *= 0.6; setMood('surprised', 800);
    }
  });
  let lastScrollY = scrollY, lastScrollT = performance.now();
  addEventListener('scroll', () => {
    const now = performance.now(), dy = Math.abs(scrollY - lastScrollY);
    if (dy > 260 && now - lastScrollT < 300 && pet.state !== 'cast' && !pet.drag && !reduced) {
      pet.startleUntil = now + 1100; pet.flashUntil = now + 700; pet.flashStrength = 0.5;
      setMood('surprised', 900); say('!', 800);
      spawn(pet.x, pet.y - 56, 'leafB', 12, 2.2, ['#58b368', '#8fd07a'], 2.8);
    }
    lastScrollY = scrollY; lastScrollT = now;
  }, { passive: true });
  document.querySelectorAll('[data-cast]').forEach((b) =>
    b.addEventListener('click', () => castSkill(b.dataset.cast)));

  (function settle() {
    const plats = platforms();
    const h1 = plats.find((p) => p.el.tagName === 'H1') || plats[0];
    if (h1) { pet.plat = h1; pet.x = h1.x + h1.w - 96; pet.y = h1.y; pet.groundY = h1.y; adoptColor(); pet.color = pet.colorTarget.slice(); }
  })();

  /* ---------- main loop ---------- */
  let lastNow = performance.now();
  const easeOut = (k) => 1 - Math.pow(1 - k, 3);
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(3, (now - lastNow) / 16.7); lastNow = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const frozen = hitStop > 0; if (frozen) hitStop--;
    const flashing = now < pet.flashUntil;
    const startled = now < pet.startleUntil;

    if (!reduced && !frozen) {
      /* skin color glides toward the element it stands on */
      const k = 1 - Math.pow(0.965, dt);
      pet.color = mix(pet.color, pet.colorTarget, k);
      if (now > pet.moodUntil && pet.mood !== 'normal') pet.mood = 'normal';
      /* blink: lids close over turrets, sometimes one at a time */
      if (now > pet.blinkAt) {
        pet.blinkAt = now + 2000 + Math.random() * 3400;
        pet.lidA = 1; if (Math.random() < 0.6) pet.lidB = 1;
      }
      pet.lidA = Math.max(0, pet.lidA - 0.14 * dt);
      pet.lidB = Math.max(0, pet.lidB - 0.11 * dt);
      /* near eye tracks cursor/target; far eye wanders on its own */
      let gx = pet.dir * 0.55, gy = 0.1;
      if (casting && casting.tx != null) {
        gx = Math.max(-1, Math.min(1, (casting.tx - pet.x) / 220)) * pet.dir;
        gy = Math.max(-0.8, Math.min(0.8, (casting.ty - (pet.y - 62)) / 200));
      } else if (now - lastMouseT < 4500) {
        gx = Math.max(-1, Math.min(1, (mouseX - (pet.x - scrollX)) / 200)) * pet.dir;
        gy = Math.max(-0.8, Math.min(0.8, (mouseY - (pet.y - scrollY - 62)) / 190));
      }
      pet.eyeA.x += (gx - pet.eyeA.x) * 0.16 * dt;
      pet.eyeA.y += (gy - pet.eyeA.y) * 0.16 * dt;
      if (now > pet.eyeBT) {
        pet.eyeBT = now + 900 + Math.random() * 2200;
        pet.eyeB = { x: (Math.random() * 2 - 1) * 0.9, y: (Math.random() * 2 - 1) * 0.7 };
      }
      if (pet.mood === 'sleepy') { pet.lidA = pet.lidB = 1; }

      if (!startled && now > pet.nextThink && pet.state === 'idle') think(now);
      if (now > pet.castAt && pet.state !== 'cast' && !pet.drag) {
        const ids = Object.keys(SKILLS);
        castSkill(ids[Math.random() * ids.length | 0]);
        pet.castAt = now + 15000 + Math.random() * 9000;
      }
      if (pet.state === 'idle' && now > pet.sleepAt && now - lastMouseT > 20000) {
        setMood('sleepy', 6000); pet.sleepAt = now + 60000; say('z z', 2200);
      }
      pet.t += dt;
      if (pet.state === 'walk' && !startled) {
        pet.gait += 0.115 * dt;                       // deliberate rocking gait
        const sp = 1.15 + Math.max(0, Math.sin(pet.gait * 2)) * 0.55;
        pet.x += pet.dir * sp * dt; pet.vx = pet.dir * sp;
        if (Math.abs(pet.x - pet.targetX) < 4) { pet.state = 'idle'; pet.idleSince = now; }
        if (pet.plat) { pet.y = pet.plat.y; pet.groundY = pet.plat.y; }
      } else if (pet.state === 'crouch') {
        if (pet.t > 13) startJump();
      } else if (pet.state === 'jump') {
        const kk = Math.min(1, pet.t / pet.dur);
        const e = kk < 0.5 ? 2 * kk * kk : 1 - Math.pow(-2 * kk + 2, 2) / 2;
        pet.x = pet.fromX + (pet.toX - pet.fromX) * e;
        pet.y = pet.fromY + (pet.toY - pet.fromY) * kk - Math.sin(kk * Math.PI) * 92;
        if (kk >= 1) { pet.state = 'idle'; pet.idleSince = now; pet.groundY = pet.y; land(1); }
      } else if (pet.state === 'fall') {
        pet.vy += 0.7 * dt; pet.x += pet.vx * dt; pet.y += pet.vy * dt;
        const plats = platforms().filter((p) => pet.x > p.x - 12 && pet.x < p.x + p.w + 12 && p.y >= pet.y - 4);
        plats.sort((a, b) => a.y - b.y);
        if (plats.length && pet.y >= plats[0].y) {
          pet.y = plats[0].y; pet.plat = plats[0]; pet.groundY = pet.y;
          pet.state = 'idle'; pet.idleSince = now; land(1.1); setMood('happy', 900);
        } else if (pet.y > scrollY + innerHeight + 170) {
          const p = platforms()[0];
          if (p) { pet.plat = p; pet.x = p.x + p.w / 2; pet.y = p.y; pet.groundY = p.y; pet.state = 'idle'; adoptColor(); }
        }
      } else if (pet.state === 'drag' && pet.drag) {
        const d = pet.drag;
        d.x = Math.max(scrollX + 86, Math.min(scrollX + innerWidth - 86, d.x));
        d.y = Math.max(scrollY + 110, Math.min(scrollY + innerHeight - 30, d.y));
        pet.vx = (d.x - pet.x) * 0.32; pet.vy = (d.y + 46 - pet.y) * 0.32;
        pet.x += pet.vx * dt; pet.y += pet.vy * dt;
        d.moved = Math.max(d.moved, Math.hypot(d.x - d.sx, d.y - d.sy));
        pet.dir = pet.vx >= 0 ? 1 : -1;
      } else if (pet.state === 'climb') {
        const kk = Math.min(1, pet.t / pet.dur);
        pet.gait += 0.09 * dt;
        if (kk < 0.24) {
          pet.x = pet.fromX + (pet.toX - pet.fromX) * easeOut(kk / 0.24); pet.y = pet.fromY;
        } else {
          const ck = (kk - 0.24) / 0.76;
          pet.x = pet.toX;
          pet.y = pet.fromY + (pet.toY - pet.fromY) * ck;
        }
        pet.dir = pet.toX < pet.climbPlat.x + pet.climbPlat.w / 2 ? 1 : -1;
        if (kk >= 1) {
          pet.plat = pet.climbPlat; pet.state = 'walk';
          pet.targetX = pet.climbPlat.x + pet.climbPlat.w / 2;
          pet.dir = pet.targetX > pet.x ? 1 : -1;
          pet.x += pet.dir * 52; pet.y = pet.climbPlat.y; pet.groundY = pet.y;
          land(0.5);
        }
      } else if (pet.state === 'cast' && casting) {
        casting.t += dt;
        if (casting.phase === 'aim' && casting.t > 16) { casting.phase = 'extend'; casting.t = 0; }
        else if (casting.phase === 'extend' && casting.t >= 5) { casting.phase = 'hold'; casting.t = 0; tongueHit(); }
        else if (casting.phase === 'hold' && casting.t > 7) { casting.phase = 'retract'; casting.t = 0; }
        else if (casting.phase === 'retract' && casting.t >= 9) endCast();
        else if (casting.phase === 'flash' && casting.t > 96) endCast();
      }
    }

    /* ----- stains: tint ripple left on target ----- */
    for (let i = stains.length - 1; i >= 0; i--) {
      const s = stains[i];
      if (!frozen) { s.bloom = Math.min(1, s.bloom + 0.05 * dt); s.life -= 0.006 * dt; }
      if (s.life <= 0) { stains.splice(i, 1); continue; }
      const b = 0.55 + easeOut(s.bloom) * 0.45;
      ctx.globalAlpha = s.alpha * s.life; ctx.fillStyle = s.color;
      s.blobs.forEach((bl) => ctx.fillRect(Math.round((s.x - scrollX + bl.dx * b - bl.w * b / 2) / 3) * 3, Math.round((s.y - scrollY + bl.dy * b - bl.h / 2) / 3) * 3, Math.round(bl.w * b / 3) * 3, Math.round(bl.h / 3) * 3));
      ctx.globalAlpha = 1;
    }
    /* ----- rings: dithered pixel ellipse ----- */
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      if (r.delay > 0) { if (!frozen) r.delay -= dt; continue; }
      if (!frozen) { r.r += 4.0 * dt; r.life -= 0.036 * dt; }
      if (r.life <= 0) { rings.splice(i, 1); continue; }
      ctx.fillStyle = r.color || rgbCss(pet.color);
      const steps = Math.max(18, Math.round(r.r * 1.1));
      for (let s = 0; s < steps; s++) {
        if ((s + (r.r | 0)) % 2 === 0 && r.life < 0.55) continue;
        const a = (s / steps) * Math.PI * 2;
        ctx.globalAlpha = r.life * 0.9;
        ctx.fillRect(r.x - scrollX + Math.cos(a) * r.r - r.w / 2,
                     r.y - scrollY + Math.sin(a) * r.r * 0.58 - r.w / 2, r.w, r.w);
      }
      ctx.globalAlpha = 1;
    }
    /* ----- particles: leaves flutter, bits fall ----- */
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (!frozen) {
        p.vy += p.grav * dt;
        if (p.flutter) { p.vx += Math.sin(now / 130 + p.rot * 6) * 0.05 * dt; p.vx *= 0.985; p.vy = Math.min(p.vy, 1.5); }
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.rot += p.vr * dt; p.life -= p.decay * dt;
      }
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      drawStamp({ ...p, x: p.x - scrollX, y: p.y - scrollY });
    }

    /* ----- shadow ----- */
    const sx = pet.x - scrollX, sy = pet.y - scrollY;
    const heightAbove = Math.max(0, pet.groundY - pet.y);
    const shScale = Math.max(0.45, 1 - heightAbove / 260);
    if (heightAbove < 240 && pet.state !== 'climb') {
      ctx.fillStyle = `rgba(38,50,56,${(0.17 * shScale).toFixed(3)})`;
      const shY = (pet.groundY - scrollY) - 3;
      ctx.fillRect(sx - 42 * shScale, shY, 84 * shScale, 5);
      ctx.fillRect(sx - 28 * shScale, shY - 3, 56 * shScale, 3);
    }

    /* ----- sprite ----- */
    const flashK = flashing ? pet.flashStrength * (0.55 + 0.45 * Math.sin(now / 130)) : 0;
    const P = palette(pet.color, flashK);
    const walking = pet.state === 'walk' && !startled;
    const climbing = pet.state === 'climb' && pet.t / pet.dur >= 0.24;
    sg.clearRect(0, 0, GW, GH);
    drawCham(sg, P, {
      t: now, gait: pet.gait, walking: walking || climbing,
      bob: reduced ? 0 : pet.state === 'idle' ? Math.sin(now / 520) * 0.55
        : walking ? Math.abs(Math.sin(pet.gait)) * -0.8
        : pet.state === 'crouch' ? 1.6 : 0,
      rock: walking ? Math.sin(pet.gait) * 0.9 : 0,
      tailCurl: pet.mood === 'sleepy' ? 1 : pet.state === 'jump' ? 0.25
        : pet.state === 'drag' ? 0.95 : 0.72 + Math.sin(now / 1100) * 0.1,
      eyeA: pet.eyeA, eyeB: pet.eyeB, lidA: pet.lidA, lidB: pet.lidB,
      flash: flashing, aim: pet.state === 'cast',
      mouthOpen: !!(casting && casting.phase !== 'aim' && casting.phase !== 'flash'),
      climb: climbing, dangle: pet.state === 'drag' || pet.state === 'fall',
    });
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(sy));
    if (climbing) ctx.rotate(pet.dir * -1.18);        // body up the wall
    else if (walking && !reduced) ctx.rotate(Math.sin(pet.gait) * 0.035);
    else if (pet.state === 'jump') ctx.rotate(pet.dir * -0.10);
    ctx.scale(pet.dir, 1);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sprite, -W / 2, -H, W, H);
    ctx.restore();

    /* ----- tongue: the skill itself ----- */
    if (casting && casting.phase !== 'aim' && casting.phase !== 'flash') {
      const m = mouthPos();
      let k = 1;
      if (casting.phase === 'extend') k = easeOut(Math.min(1, casting.t / 5));
      else if (casting.phase === 'retract') k = 1 - easeOut(Math.min(1, casting.t / 9));
      const tipX = m.x + (casting.tx - m.x) * k;
      const tipY = m.y + (casting.ty - m.y) * k + Math.sin(k * Math.PI) * -14 * k;
      // tapered pixel tongue with a sticky bulb tip
      const n = Math.max(4, Math.round(Math.hypot(tipX - m.x, tipY - m.y) / 3));
      for (let i = 0; i <= n; i++) {
        const kk = i / n;
        const x = m.x + (tipX - m.x) * kk - scrollX;
        const y = m.y + (tipY - m.y) * kk + Math.sin(kk * Math.PI) * -14 * k - scrollY
          + Math.sin(now / 60 + kk * 9) * 1.6 * kk;
        const w = 8 - kk * 3.6;
        ctx.fillStyle = TONGUE;
        ctx.fillRect(x - w / 2, y - w / 2, w, w * 0.8);
        ctx.fillStyle = TONGUE_D;
        ctx.fillRect(x - w / 2, y + w * 0.14, w, 2);
        ctx.fillStyle = 'rgba(255,214,224,0.8)';
        ctx.fillRect(x - w / 2, y - w / 2, w, 2);
      }
      drawStamp({ x: tipX - scrollX, y: tipY - scrollY, stamp: STAMPS.drop, color: TONGUE, size: 5, rot: 0, life: 1 });
      drawStamp({ x: tipX - scrollX - 4, y: tipY - scrollY - 6, stamp: STAMPS.speck, color: '#ffd6e0', size: 4, rot: 0, life: 1 });
      // grabbed prize rides the tongue back to the mouth
      if (casting.grabbed && casting.phase === 'retract') {
        drawStamp({ x: tipX - scrollX, y: tipY - scrollY + 12, stamp: STAMPS[casting.grabbed.kind],
          color: casting.grabbed.kind === 'leaf' ? '#58b368' : '#ffb020', size: 6,
          rot: Math.sin(now / 90) * 0.4, life: 1 });
      }
    }

    if (now < bubbleUntil) {
      bubble.style.left = Math.max(8, Math.min(innerWidth - 150, sx - 40)) + 'px';
      bubble.style.top = Math.max(8, sy - H - 40) + 'px';
    } else bubble.style.opacity = 0;
  }
  requestAnimationFrame(frame);

  window.__pixelPet = { pet, castSkill, platforms, SKILLS, adoptColor, sampleElementColor, setMood };
})();


/**
 * Pawge pixel prototype — an ink-blob creature, drawn entirely in code.
 * No image assets: body, trail, smears and every skill are pixel ink.
 * One language: liquid ink with weight, wobble, stains and glyphs.
 * Animation: spring liquid body, anticipation/squash/stretch, expressive
 * face (cursor gaze, blink variants, yawn, startle, happy), juicy hits.
 */
(function () {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- palette & sprite ---------- */
  const INK = {
    outline: '#101a30', deep: '#1b2c50', body: '#2e4e82', mid: '#4268a4',
    rim: '#7396c8', hi: '#b4cdec', spec: '#f2f7ff', eye: '#f7faff',
    pupil: '#0c1322', coral: '#ff6b5e', coralD: '#e04a3e',
    wash: 'rgba(34,54,96,',
  };
  const GRID = 28, SCALE = 4, SIZE = GRID * SCALE; // 112px pet

  // pose: {t, squash, lean, curl, lookX, lookY, blink, mood, climb, cast, step, armWave, mouth}
  function drawInk(g, pose) {
    const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };
    const sq = pose.squash || 0;                       // >0 squash, <0 stretch
    const top = 3 + Math.round(sq * 3);
    const rowsN = 22 - Math.round(sq * 4);
    const wide = Math.round(sq * 3);
    const lean = pose.lean || 0;
    // teardrop profile: curling tip -> heavy round base -> soft bottom
    const prof = [3,6,9,12,15,17,19,20,21,22,23,23,24,24,24,24,23,23,22,21,19,16];
    const rowX = [];
    for (let i = 0; i < rowsN; i++) {
      const f = i / (rowsN - 1);
      let w = prof[Math.min(prof.length - 1, Math.round(f * (prof.length - 1)))] + wide;
      // liquid surface: travelling wave, stronger at the base, tip lags behind motion
      const wob = Math.sin(pose.t / 300 + i * 0.6) * (0.25 + f * 0.85);
      const curl = i < 5 ? (pose.curl || 0) * (5 - i) * 0.55 : 0;
      const sway = lean * (1 - f) * 2.2;
      const x = (GRID - w) / 2 + wob + curl + sway;
      rowX.push({ x, w, y: top + i, f });
      // shading bands: outline, shadow side, body, lit belly, base sheen
      px(x, top + i, w, 1, INK.body);
      px(x, top + i, 1, 1, INK.outline);
      px(x + w - 1, top + i, 1, 1, INK.outline);
      if (w > 6) px(x + 1, top + i, 1, 1, INK.rim);                    // rim light, left
      if (w > 8) px(x + w - 3, top + i, 2, 1, INK.deep);               // shadow, right
      if (f > 0.5 && w > 10) px(x + 3, top + i, w - 7, 1, INK.mid);    // lit belly
      if (f > 0.8 && w > 12) px(x + 5, top + i, w - 11, 1, INK.rim);   // sheen pool
      if (f > 0.93 && w > 12) px(x + 7, top + i, w - 15, 1, INK.hi);
    }
    // coral droplet charm at the tip — the one warm signature
    const tip = rowX[0];
    px(tip.x + tip.w / 2 - 1, top - 2, 2, 2, INK.coral);
    px(tip.x + tip.w / 2 - 1, top - 2, 1, 1, '#ffb3ab');
    // glossy highlight streak + speculars
    const hx = 8 + lean, hy = top + 5;
    px(hx, hy, 2, 6, INK.hi); px(hx + 1, hy - 2, 2, 3, INK.hi);
    px(hx, hy, 1, 3, INK.spec); px(hx + 3, hy + 7, 1, 2, INK.hi);
    px(GRID - 8, top + rowsN - 6, 1, 2, INK.rim);                      // bounce light
    // satellite droplet orbiting while casting
    if (pose.cast) {
      const a = pose.t / 120;
      const ox = GRID / 2 + Math.cos(a) * 11, oy = top + 2 + Math.sin(a) * 3;
      px(ox, oy, 3, 4, INK.mid); px(ox, oy, 1, 1, INK.spec); px(ox + 1, oy - 1, 1, 1, INK.coral);
    }
    /* ----- face ----- */
    const ey = top + Math.round(rowsN * 0.38);
    const lx = Math.max(-2, Math.min(2, Math.round(pose.lookX || 0)));
    const ly = Math.max(-1, Math.min(2, Math.round(pose.lookY || 0)));
    const mood = pose.mood || 'normal';
    if (pose.blink || mood === 'sleepy') {
      // closed happy arcs / sleepy lines
      const c = INK.eye;
      if (mood === 'happy' || pose.blink === 2) {
        px(6, ey + 3, 2, 1, c); px(8, ey + 2, 2, 1, c); px(10, ey + 3, 2, 1, c);
        px(16, ey + 3, 2, 1, c); px(18, ey + 2, 2, 1, c); px(20, ey + 3, 2, 1, c);
      } else { px(6, ey + 3, 5, 1, c); px(17, ey + 3, 5, 1, c); }
    } else if (mood === 'surprised') {
      px(6, ey, 5, 7, INK.eye); px(17, ey, 5, 7, INK.eye);
      px(8 + lx, ey + 3 + ly, 2, 2, INK.pupil); px(19 + lx, ey + 3 + ly, 2, 2, INK.pupil);
    } else {
      px(4, ey, 7, 8, INK.eye); px(17, ey, 7, 8, INK.eye);
      px(4, ey, 7, 1, INK.hi); px(17, ey, 7, 1, INK.hi);              // eyelid shade
      px(5 + lx, ey + 1 + ly, 5, 6, INK.pupil); px(18 + lx, ey + 1 + ly, 5, 6, INK.pupil);
      px(6 + lx, ey + 1 + ly, 2, 2, INK.spec); px(19 + lx, ey + 1 + ly, 2, 2, INK.spec);
      px(9 + lx, ey + 4 + ly, 1, 1, INK.hi); px(21 + lx, ey + 4 + ly, 1, 1, INK.hi);
    }
    // mouth by mood
    const my = ey + 8;
    if (mood === 'yawn') { px(12, my - 1, 4, 4, INK.outline); px(13, my + 1, 2, 2, INK.coralD); }
    else if (pose.cast || mood === 'surprised') { px(13, my, 2, 3, INK.outline); }
    else if (mood === 'happy') { px(11, my, 2, 1, INK.hi); px(13, my + 1, 2, 1, INK.hi); px(15, my, 2, 1, INK.hi); }
    else if (mood === 'sleepy') { px(13, my + 1, 2, 1, INK.hi); }
    else { px(12, my, 1, 1, INK.hi); px(13, my + 1, 2, 1, INK.hi); px(15, my, 1, 1, INK.hi); }
    // blush: grows when happy / poked
    const bl = pose.blush || 0;
    px(3, ey + 6, 3 + bl, 2, INK.coral); px(GRID - 6 - bl, ey + 6, 3 + bl, 2, INK.coral);
    px(3, ey + 6, 1, 1, '#ffb3ab'); px(GRID - 4, ey + 6, 1, 1, '#ffb3ab');
    /* ----- pseudopod arms & feet ----- */
    const fy = GRID - 3;
    const armY = ey + 6;
    if (pose.cast) { // both arms raised, flinging
      px(1, armY - 5, 3, 5, INK.body); px(0, armY - 7, 3, 3, INK.mid);
      px(GRID - 4, armY - 5, 3, 5, INK.body); px(GRID - 3, armY - 7, 3, 3, INK.mid);
    } else if (pose.armWave) {
      const wv = Math.sin(pose.t / 90) * 2;
      px(GRID - 4, armY - 6 + wv, 3, 6, INK.body); px(GRID - 3, armY - 8 + wv, 3, 3, INK.mid);
      px(1, armY, 3, 4, INK.body);
    } else if (pose.climb) {
      px(0, armY - 4, 3, 5, INK.body); px(GRID - 3, armY - 1, 3, 5, INK.body);
    } else {
      const sw = pose.step ? Math.sin(pose.t / 140) * 1.5 : Math.sin(pose.t / 600) * 0.7;
      px(0, armY + sw, 4, 5, INK.body); px(GRID - 4, armY - sw, 4, 5, INK.body);
      px(1, armY + 3 + sw, 3, 1, INK.deep); px(GRID - 4, armY + 3 - sw, 3, 1, INK.deep);
    }
    if (pose.climb) { px(5, fy - 4, 6, 4, INK.body); px(17, fy, 6, 3, INK.body); }
    else if (pose.step === 1) { px(3, fy, 7, 3, INK.body); px(18, fy - 2, 6, 3, INK.body); px(3, fy + 2, 7, 1, INK.deep); }
    else if (pose.step === 2) { px(4, fy - 2, 6, 3, INK.body); px(17, fy, 7, 3, INK.body); px(17, fy + 2, 7, 1, INK.deep); }
    else { px(6, fy, 6, 3, INK.body); px(16, fy, 6, 3, INK.body); px(6, fy + 2, 6, 1, INK.deep); px(16, fy + 2, 6, 1, INK.deep); }
  }

  /* ---------- canvas & ink matter ---------- */
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;z-index:50;pointer-events:none;image-rendering:pixelated';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const sprite = document.createElement('canvas'); sprite.width = sprite.height = GRID;
  const sg = sprite.getContext('2d');
  function resize() { canvas.width = innerWidth; canvas.height = innerHeight; }
  addEventListener('resize', resize); resize();

  const particles = [], projectiles = [], rings = [], stains = [], trail = [];
  const STAMPS = {
    drop: ['010', '111', '111', '010'], blob: ['0110', '1111', '1111', '0110'],
    bit: ['11', '11'], speck: ['1'], streak: ['1', '1', '1', '1'],
    glyphA: ['010', '101', '111', '101'], glyphB: ['110', '101', '110', '101'],
    glyphC: ['111', '010', '010', '010'], glyphD: ['101', '101', '111', '001'],
    glyphE: ['011', '010', '010', '011'], glyphF: ['111', '100', '110', '100'],
  };
  const GLYPHS = ['glyphA', 'glyphB', 'glyphC', 'glyphD', 'glyphE', 'glyphF'];
  let hitStop = 0;
  function spawnInk(x, y, kind, n, power, colors, up) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (0.6 + Math.random() * 2.4) * power;
      particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (up == null ? 1.8 : up),
        stamp: kind === 'glyph' ? STAMPS[GLYPHS[i % GLYPHS.length]] : STAMPS[kind],
        color: colors[i % colors.length],
        size: kind === 'glyph' ? 4 : 4 + (Math.random() * 3 | 0),
        rot: (Math.random() - 0.5) * 0.6, vr: (Math.random() - 0.5) * 0.14,
        life: 1, decay: 0.010 + Math.random() * 0.014, grav: 0.14, stretch: kind === 'drop',
      });
    }
  }
  function drawStamp(p) {
    const s = p.size, rows = p.stamp;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0);
    if (p.stretch) { // droplet elongates along velocity — liquid, not confetti
      const sp = Math.min(1.9, 1 + Math.hypot(p.vx || 0, p.vy || 0) * 0.16);
      ctx.rotate(Math.atan2(p.vy || 0, p.vx || 0) + Math.PI / 2 - (p.rot || 0));
      ctx.scale(1 / Math.sqrt(sp), sp);
    }
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    ctx.fillStyle = p.color;
    const ox = -rows[0].length * s / 2, oy = -rows.length * s / 2;
    rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') ctx.fillRect(ox + i * s, oy + j * s, s, s); });
    ctx.restore(); ctx.globalAlpha = 1;
  }
  function addStain(x, y, r, alpha) {
    const blobs = [];
    for (let i = 0; i < 11; i++) blobs.push({
      dx: (Math.random() - 0.5) * r * 1.6, dy: (Math.random() - 0.5) * r * 0.55,
      w: r * (0.35 + Math.random() * 0.65), h: r * (0.16 + Math.random() * 0.3),
    });
    // satellite speckles around the wash
    for (let i = 0; i < 7; i++) blobs.push({
      dx: (Math.random() - 0.5) * r * 2.4, dy: (Math.random() - 0.5) * r * 0.9,
      w: 3 + Math.random() * 5, h: 3 + Math.random() * 4,
    });
    stains.push({ x, y, blobs, alpha, life: 1, bloom: 0.25 }); // blooms outward, then fades
  }

  /* ---------- perception ---------- */
  function platforms() {
    const list = [];
    document.querySelectorAll('[data-platform]').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 60 || r.height < 18) return;
      list.push({ el, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height });
    });
    return list;
  }

  /* ---------- pet & brain ---------- */
  const pet = {
    x: innerWidth - 170, y: 320, vx: 0, vy: 0, dir: -1, state: 'idle', plat: null,
    targetX: 0, t: 0, nextThink: 0, castAt: performance.now() + 9000,
    sq: 0, sqV: 0, curl: 0, curlV: 0, fromX: 0, fromY: 0, toX: 0, toY: 0, dur: 0,
    climbPlat: null, startleUntil: 0, lastTrailX: 0, foot: 0,
    mood: 'normal', moodUntil: 0, blush: 0, lookX: 0, lookY: 0,
    blinkAt: performance.now() + 1800, blinkUntil: 0, blinkKind: 1,
    idleSince: performance.now(), yawnAt: performance.now() + 16000, waveUntil: 0,
    groundY: 320, drag: null, pendingJump: null,
  };
  function impulse(sq, curl) { pet.sqV += sq; if (curl) pet.curlV += curl; }
  const bubble = document.createElement('div');
  bubble.className = 'pixel-bubble'; document.body.appendChild(bubble);
  let bubbleUntil = 0;
  function say(text, ms) { bubble.textContent = text; bubble.style.opacity = 1; bubbleUntil = performance.now() + (ms || 1500); }
  function setMood(m, ms) { pet.mood = m; pet.moodUntil = performance.now() + ms; }

  const SKILLS = {
    splash: { name: 'Ink Splash!', kind: 'drop', colors: [INK.body, INK.mid, INK.rim] },
    ripple: { name: 'Ink Ripple!', kind: 'blob', colors: [INK.mid, INK.rim, INK.hi] },
    glyph: { name: 'Glyph Burst!', kind: 'glyph', colors: [INK.deep, INK.body, INK.coral] },
  };
  let casting = null;
  function castSkill(id) {
    if (casting || reduced || !SKILLS[id] || pet.drag) return;
    const plats = platforms().filter((p) => p !== pet.plat && p.y + p.h > scrollY && p.y < scrollY + innerHeight);
    if (!plats.length) return;
    const target = plats[Math.random() * plats.length | 0];
    pet.dir = (target.x + target.w / 2) > pet.x ? 1 : -1;
    pet.state = 'cast'; pet.t = 0; impulse(0.34, -pet.dir * 0.5); // anticipation crouch
    setMood('normal', 900);
    casting = { id, target, phase: 'windup' };
    say(SKILLS[id].name);
    // droplets lift off the body and spiral inward while charging
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, d = 58 + Math.random() * 40;
      particles.push({
        x: pet.x + Math.cos(a) * d, y: pet.y - SIZE * 0.62 + Math.sin(a) * d * 0.66,
        vx: -Math.cos(a) * 2.6 - Math.sin(a) * 1.4, vy: -Math.sin(a) * 2.0 + Math.cos(a) * 1.1,
        stamp: STAMPS.drop, color: SKILLS[id].colors[i % 3], size: 4,
        rot: 0, vr: 0, life: 0.65, decay: 0.030, grav: -0.03, stretch: true,
      });
    }
  }
  function launchProjectile() {
    const { id, target } = casting;
    impulse(-0.5, pet.dir * 0.7); // release stretch + recoil
    projectiles.push({
      id, x: pet.x + pet.dir * 30, y: pet.y - SIZE * 0.78, t: 0, dur: 32,
      fromX: pet.x + pet.dir * 30, fromY: pet.y - SIZE * 0.78,
      toX: target.x + target.w * (0.3 + Math.random() * 0.4),
      toY: target.y + Math.min(36, target.h / 2), target,
    });
    casting.phase = 'fly';
  }
  function hitTarget(pr) {
    const sk = SKILLS[pr.id];
    hitStop = 4; // micro freeze — the hit lands
    spawnInk(pr.toX, pr.toY, sk.kind, pr.id === 'glyph' ? 22 : 38, 3.1, sk.colors, 2.6);
    spawnInk(pr.toX, pr.toY, 'speck', 22, 3.6, sk.colors);
    spawnInk(pr.toX, pr.toY, 'streak', 8, 3.0, [INK.rim, INK.hi], 2.6);
    if (pr.id === 'ripple') {
      rings.push({ x: pr.toX, y: pr.toY, r: 12, life: 1, w: 6 });
      rings.push({ x: pr.toX, y: pr.toY, r: 5, life: 1, w: 4, delay: 6 });
      rings.push({ x: pr.toX, y: pr.toY, r: 2, life: 1, w: 3, delay: 12 });
    } else {
      rings.push({ x: pr.toX, y: pr.toY, r: 8, life: 0.8, w: 4 });
    }
    addStain(pr.toX, pr.toY + 8, 58, 0.5);
    const el = pr.target.el, prev = el.style.transform;
    el.style.transition = 'transform .13s cubic-bezier(.2,2.2,.4,1)';
    el.style.transform = 'translateY(4px) scale(0.995)';
    setTimeout(() => { el.style.transform = prev; setTimeout(() => { el.style.transition = ''; }, 160); }, 140);
    setMood('happy', 1100); pet.blush = 1;
    casting = null; pet.state = 'idle'; pet.idleSince = performance.now();
    pet.nextThink = performance.now() + 1400;
  }

  function think(now) {
    const plats = platforms(); if (!plats.length) return;
    const visible = plats.filter((p) => p.y + p.h > scrollY && p.y < scrollY + innerHeight);
    const pool = visible.length ? visible : plats;
    const dest = pool[Math.random() * pool.length | 0];
    const destX = dest.x + 56 + Math.random() * Math.max(10, dest.w - 112);
    if (dest === pet.plat) {
      pet.state = 'walk'; pet.targetX = destX; pet.dir = destX > pet.x ? 1 : -1;
    } else if (dest.h > 130 && Math.abs(dest.y - pet.y) > 60 && Math.random() < 0.6) {
      pet.state = 'climb'; pet.climbPlat = dest; pet.t = 0;
      pet.fromX = pet.x; pet.fromY = pet.y;
      pet.toX = pet.x < dest.x + dest.w / 2 ? dest.x - 6 : dest.x + dest.w + 6;
      pet.toY = dest.y; pet.dur = 130;
    } else {
      // anticipation crouch, then jump
      pet.state = 'crouch'; pet.t = 0; impulse(0.3, 0);
      pet.pendingJump = { dest, destX };
      pet.dir = destX > pet.x ? 1 : -1;
    }
    pet.nextThink = now + 2800 + Math.random() * 3400;
  }
  function startJump() {
    const { dest, destX } = pet.pendingJump; pet.pendingJump = null;
    pet.state = 'jump'; pet.t = 0; pet.fromX = pet.x; pet.fromY = pet.y;
    pet.toX = destX; pet.toY = dest.y; pet.plat = dest;
    pet.dur = Math.max(36, Math.min(66, Math.abs(destX - pet.x) / 9));
    impulse(-0.55, -pet.dir * 0.6);
  }
  function land(power) {
    impulse(0.42 * power, pet.dir * 0.3);
    addStain(pet.x, pet.y - 1, 40 * power, 0.32);
    spawnInk(pet.x, pet.y - 8, 'drop', Math.round(12 * power), 1.7, [INK.body, INK.mid, INK.rim], 2.4);
    rings.push({ x: pet.x, y: pet.y - 4, r: 14, life: 0.7, w: 4 });
  }

  /* ---------- interaction ---------- */
  let mouseX = innerWidth / 2, mouseY = innerHeight / 2, lastMouseT = 0;
  addEventListener('pointermove', (e) => {
    mouseX = e.clientX; mouseY = e.clientY; lastMouseT = performance.now();
    if (pet.drag) {
      pet.drag.x = e.clientX + scrollX; pet.drag.y = e.clientY + scrollY;
    }
  }, { passive: true });
  document.addEventListener('pointerdown', (e) => {
    const px = e.clientX + scrollX, py = e.clientY + scrollY;
    if (Math.abs(px - pet.x) < 52 && py > pet.y - SIZE - 6 && py < pet.y + 6 && !reduced) {
      pet.drag = { x: px, y: py, moved: 0, sx: px, sy: py };
      pet.state = 'drag'; setMood('surprised', 600);
    }
  });
  document.addEventListener('pointerup', (e) => {
    if (!pet.drag) return;
    const d = pet.drag; pet.drag = null;
    if (d.moved < 8) { // poke!
      impulse(0.5, (Math.random() - 0.5) * 1.2);
      setMood('happy', 1200); pet.blush = 2; pet.waveUntil = performance.now() + 1300;
      say(['♪', '!', '…♪'][Math.random() * 3 | 0], 900);
      spawnInk(pet.x, pet.y - SIZE * 0.7, 'drop', 10, 1.6, [INK.mid, INK.rim, INK.coral], 2.2);
      pet.state = 'idle'; pet.idleSince = performance.now();
      pet.nextThink = performance.now() + 1600;
    } else { // flung: fall to nearest platform below
      pet.state = 'fall'; pet.vy = 1; pet.vx = pet.vx * 0.6;
      setMood('surprised', 800);
    }
  });

  let lastScrollY = scrollY, lastScrollT = performance.now();
  addEventListener('scroll', () => {
    const now = performance.now(), dy = Math.abs(scrollY - lastScrollY);
    if (dy > 260 && now - lastScrollT < 300 && pet.state !== 'cast' && !pet.drag && !reduced) {
      impulse(-0.6, (Math.random() - 0.5) * 1.6);
      pet.startleUntil = now + 800; setMood('surprised', 800); say('!', 800);
      spawnInk(pet.x, pet.y - SIZE * 0.6, 'drop', 18, 2.3, [INK.body, INK.mid, INK.rim], 3.0);
    }
    lastScrollY = scrollY; lastScrollT = now;
  }, { passive: true });

  document.querySelectorAll('[data-cast]').forEach((b) =>
    b.addEventListener('click', () => castSkill(b.dataset.cast)));

  (function settle() {
    const plats = platforms();
    const h1 = plats.find((p) => p.el.tagName === 'H1') || plats[0];
    if (h1) { pet.plat = h1; pet.x = h1.x + h1.w - 80; pet.y = h1.y; pet.groundY = h1.y; pet.lastTrailX = pet.x; }
  })();

  /* ---------- main loop ---------- */
  let stepPhase = 0, lastNow = performance.now();
  const easeOut = (k) => 1 - Math.pow(1 - k, 3);
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(3, (now - lastNow) / 16.7); lastNow = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const frozen = hitStop > 0; if (frozen) hitStop--;

    if (!reduced && !frozen) {
      /* spring liquid body */
      pet.sqV += (-pet.sq * 0.16 - pet.sqV * 0.16) * dt; pet.sq += pet.sqV * dt;
      pet.sq = Math.max(-1.15, Math.min(1.15, pet.sq));
      pet.curlV += (-pet.curl * 0.10 - pet.curlV * 0.12) * dt; pet.curl += pet.curlV * dt;
      pet.blush = Math.max(0, pet.blush - 0.01 * dt);
      if (now > pet.moodUntil && pet.mood !== 'normal') pet.mood = 'normal';
      /* blink: singles, doubles, slow sleepy */
      if (now > pet.blinkAt) {
        pet.blinkUntil = now + 130; pet.blinkKind = Math.random() < 0.22 ? 2 : 1;
        pet.blinkAt = now + 1600 + Math.random() * 3200;
        if (pet.blinkKind === 2) setTimeout(() => { pet.blinkUntil = performance.now() + 120; }, 240);
      }
      /* gaze: follow cursor when recent, else look around / at target */
      let gx = pet.dir * 1.2, gy = 0.4;
      if (now - lastMouseT < 4000) {
        gx = Math.max(-2, Math.min(2, (mouseX - (pet.x - scrollX)) / 130));
        gy = Math.max(-1, Math.min(2, (mouseY - (pet.y - scrollY - SIZE * 0.55)) / 150));
      } else if (pet.state === 'idle') {
        gx = Math.sin(now / 2600) * 1.8; gy = Math.sin(now / 3400 + 1) * 0.8;
      }
      pet.lookX += (gx - pet.lookX) * 0.12 * dt;
      pet.lookY += (gy - pet.lookY) * 0.12 * dt;

      if (now > pet.nextThink && pet.state === 'idle') think(now);
      if (now > pet.castAt && pet.state !== 'cast' && !pet.drag) {
        const ids = Object.keys(SKILLS);
        castSkill(ids[Math.random() * ids.length | 0]);
        pet.castAt = now + 14000 + Math.random() * 8000;
      }
      /* idle life: breathing, yawn, tiny hop, wave at cursor */
      if (pet.state === 'idle') {
        if (now > pet.yawnAt) {
          setMood('yawn', 1300); impulse(0.18, 0.4);
          pet.yawnAt = now + 20000 + Math.random() * 16000;
          say('…', 1100);
        } else if (now - pet.idleSince > 7000 && Math.random() < 0.004) {
          impulse(-0.4, 0); pet.y -= 1; pet.state = 'hop'; pet.vy = -5.2;
        }
      }
      pet.t += dt;
      if (pet.state === 'walk') {
        stepPhase += 0.17 * dt;
        const sp = 2.1;
        pet.x += pet.dir * sp * dt; pet.vx = pet.dir * sp;
        pet.sq = Math.sin(stepPhase * 2) * 0.3 + pet.sq * 0.4; // liquid waddle over spring
        pet.curlV += -pet.dir * 0.004 * dt;
        if (Math.abs(pet.x - pet.lastTrailX) > 30) {
          pet.foot ^= 1; // alternating ink footprints
          trail.push({ x: pet.x - pet.dir * 16, y: pet.y - 2, w: 17, life: 1, side: pet.foot ? 7 : -7 });
          pet.lastTrailX = pet.x;
        }
        if (Math.abs(pet.x - pet.targetX) < 5) {
          pet.state = 'idle'; pet.idleSince = now; impulse(0.3, pet.dir * 0.4);
        }
        if (pet.plat) { pet.y = pet.plat.y; pet.groundY = pet.plat.y; }
      } else if (pet.state === 'crouch') {
        if (pet.t > 11) startJump();
      } else if (pet.state === 'jump') {
        const k = Math.min(1, pet.t / pet.dur);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        pet.x = pet.fromX + (pet.toX - pet.fromX) * e;
        pet.y = pet.fromY + (pet.toY - pet.fromY) * k - Math.sin(k * Math.PI) * 104;
        if (pet.t % 4 < dt) // droplets detach, then get pulled back in
          particles.push({ x: pet.x + (Math.random() - 0.5) * 34, y: pet.y - 10, vx: -pet.dir * 0.6, vy: 0.8,
            stamp: STAMPS.drop, color: INK.mid, size: 4, rot: 0, vr: 0, life: 0.9, decay: 0.022,
            grav: 0.10, stretch: true, home: true });
        if (k >= 1) { pet.state = 'idle'; pet.idleSince = now; pet.groundY = pet.y; land(1); }
      } else if (pet.state === 'hop') {
        pet.vy += 0.55 * dt; pet.y += pet.vy * dt;
        if (pet.y >= pet.groundY) { pet.y = pet.groundY; pet.state = 'idle'; pet.idleSince = now; land(0.55); }
      } else if (pet.state === 'fall') {
        pet.vy += 0.7 * dt; pet.x += pet.vx * dt; pet.y += pet.vy * dt;
        pet.sq = -0.5 - Math.min(0.4, pet.vy * 0.02);
        const plats = platforms().filter((p) => pet.x > p.x - 10 && pet.x < p.x + p.w + 10 && p.y >= pet.y - 4);
        plats.sort((a, b) => a.y - b.y);
        if (plats.length && pet.y >= plats[0].y) {
          pet.y = plats[0].y; pet.plat = plats[0]; pet.groundY = pet.y;
          pet.state = 'idle'; pet.idleSince = now; land(1.15);
          setMood('happy', 900);
        } else if (pet.y > scrollY + innerHeight + 160) { // safety net
          const p = platforms()[0];
          if (p) { pet.plat = p; pet.x = p.x + p.w / 2; pet.y = p.y; pet.groundY = p.y; pet.state = 'idle'; }
        }
      } else if (pet.state === 'drag' && pet.drag) {
        const d = pet.drag;
        const tx = d.x, ty = d.y + SIZE * 0.55; // held by the body, legs dangle
        pet.vx = (tx - pet.x) * 0.35; pet.vy = (ty - pet.y) * 0.35;
        pet.x += pet.vx * dt; pet.y += pet.vy * dt;
        d.moved = Math.max(d.moved, Math.hypot(d.x - d.sx, d.y - d.sy));
        pet.sq = -0.35 - Math.min(0.55, Math.hypot(pet.vx, pet.vy) * 0.03); // stretch while carried
        pet.curlV += -pet.vx * 0.002 * dt;
        pet.dir = pet.vx >= 0 ? 1 : -1;
        if (Math.random() < 0.25) // dripping while carried
          particles.push({ x: pet.x + (Math.random() - 0.5) * 30, y: pet.y - 6, vx: 0, vy: 1.2,
            stamp: STAMPS.drop, color: INK.mid, size: 4, rot: 0, vr: 0, life: 0.8, decay: 0.028, grav: 0.18, stretch: true });
      } else if (pet.state === 'climb') {
        const k = Math.min(1, pet.t / pet.dur);
        if (k < 0.28) {
          pet.x = pet.fromX + (pet.toX - pet.fromX) * easeOut(k / 0.28); pet.y = pet.fromY;
          stepPhase += 0.17 * dt;
        } else {
          const ck = (k - 0.28) / 0.72;
          pet.x = pet.toX + Math.sin(now / 160) * 2.5; // inchworm sway
          pet.y = pet.fromY + (pet.toY - pet.fromY) * ck;
          pet.sq = -0.25 + Math.sin(now / 150) * 0.45; // stretch-grip-stretch
          if (pet.t % 8 < dt) trail.push({ x: pet.x, y: pet.y - 30, w: 13, life: 0.95, smear: true });
        }
        pet.dir = pet.toX < pet.climbPlat.x + pet.climbPlat.w / 2 ? 1 : -1;
        if (k >= 1) {
          pet.plat = pet.climbPlat; pet.state = 'walk';
          pet.targetX = pet.climbPlat.x + pet.climbPlat.w / 2;
          pet.dir = pet.targetX > pet.x ? 1 : -1;
          pet.x += pet.dir * 38; pet.y = pet.climbPlat.y; pet.groundY = pet.y;
          impulse(0.4, pet.dir * 0.5); land(0.5);
        }
      } else if (pet.state === 'cast' && casting) {
        if (casting.phase === 'windup') pet.sq = 0.5 + Math.sin(now / 80) * 0.16;
        if (casting.phase === 'windup' && pet.t > 28) launchProjectile();
      }
    }

    /* ----- stains: bloom outward, then fade ----- */
    for (let i = stains.length - 1; i >= 0; i--) {
      const s = stains[i];
      if (!frozen) { s.bloom = Math.min(1, s.bloom + 0.045 * dt); s.life -= 0.0055 * dt; }
      if (s.life <= 0) { stains.splice(i, 1); continue; }
      const b = 0.55 + easeOut(s.bloom) * 0.45;
      ctx.fillStyle = INK.wash + (s.alpha * s.life).toFixed(3) + ')';
      s.blobs.forEach((bl) => ctx.fillRect(Math.round((s.x - scrollX + bl.dx * b - bl.w * b / 2) / 4) * 4, Math.round((s.y - scrollY + bl.dy * b - bl.h / 2) / 4) * 4, Math.round(bl.w * b / 4) * 4, Math.round(bl.h / 4) * 4));
    }
    /* ----- footprints / climb smears ----- */
    for (let i = trail.length - 1; i >= 0; i--) {
      const t = trail[i]; if (!frozen) t.life -= 0.0065 * dt;
      if (t.life <= 0) { trail.splice(i, 1); continue; }
      ctx.fillStyle = INK.wash + (0.42 * t.life).toFixed(3) + ')';
      if (t.smear) ctx.fillRect(t.x - scrollX - t.w / 2, t.y - scrollY, t.w, 34);
      else {
        const fx = t.x - scrollX + (t.side || 0) * 0.4;
        ctx.fillRect(fx - t.w / 2, t.y - scrollY - 3, t.w, 5);
        ctx.fillRect(fx - t.w / 4, t.y - scrollY - 6, t.w / 2, 3);
        ctx.fillRect(fx + t.w / 2 + 2, t.y - scrollY - 2, 4, 3); // toe speckle
      }
    }
    /* ----- projectiles: wobbling ink droplet ----- */
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const pr = projectiles[i]; if (!frozen) pr.t += dt;
      const k = Math.min(1, pr.t / pr.dur);
      pr.x = pr.fromX + (pr.toX - pr.fromX) * k;
      pr.y = pr.fromY + (pr.toY - pr.fromY) * k - Math.sin(k * Math.PI) * 54;
      if (!frozen) particles.push({ x: pr.x, y: pr.y + 10, vx: (Math.random() - 0.5) * 0.6, vy: 1.0,
        stamp: STAMPS.drop, color: INK.mid, size: 4, rot: 0, vr: 0, life: 0.55, decay: 0.05, grav: 0.12, stretch: true });
      const wob = 1 + Math.sin(now / 55) * 0.16;
      ctx.save(); ctx.translate(pr.x - scrollX, pr.y - scrollY); ctx.scale(2 - wob, wob); ctx.translate(-(pr.x - scrollX), -(pr.y - scrollY));
      drawStamp({ x: pr.x - scrollX, y: pr.y - scrollY, stamp: STAMPS.blob, color: INK.body, size: 8, rot: 0, life: 1 });
      drawStamp({ x: pr.x - scrollX - 7, y: pr.y - scrollY - 9, stamp: STAMPS.speck, color: INK.spec, size: 5, rot: 0, life: 1 });
      drawStamp({ x: pr.x - scrollX + 6, y: pr.y - scrollY - 12, stamp: STAMPS.speck, color: INK.coral, size: 4, rot: 0, life: 1 });
      ctx.restore();
      if (k >= 1 && !frozen) { projectiles.splice(i, 1); hitTarget(pr); }
    }
    /* ----- ripple rings: dithered pixel ellipse ----- */
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      if (r.delay > 0) { if (!frozen) r.delay -= dt; continue; }
      if (!frozen) { r.r += 4.2 * dt; r.life -= 0.038 * dt; }
      if (r.life <= 0) { rings.splice(i, 1); continue; }
      ctx.fillStyle = INK.mid;
      const steps = Math.max(18, Math.round(r.r * 1.1));
      for (let s = 0; s < steps; s++) {
        if ((s + (r.r | 0)) % 2 === 0 && r.life < 0.55) continue; // dither as it thins
        const a = (s / steps) * Math.PI * 2;
        ctx.globalAlpha = r.life * 0.9;
        ctx.fillRect(r.x - scrollX + Math.cos(a) * r.r - r.w / 2,
                     r.y - scrollY + Math.sin(a) * r.r * 0.58 - r.w / 2, r.w, r.w);
      }
      ctx.globalAlpha = 1;
    }
    /* ----- particles ----- */
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (!frozen) {
        if (p.home) { // jump droplets get reabsorbed
          p.vx += (pet.x - p.x) * 0.012 * dt; p.vy += (pet.y - 30 - p.y) * 0.012 * dt;
        }
        p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        p.rot += p.vr * dt; p.life -= p.decay * dt;
      }
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      drawStamp({ ...p, x: p.x - scrollX, y: p.y - scrollY });
    }

    /* ----- shadow: scales/fades with height, sheen under body ----- */
    const sx = pet.x - scrollX, sy = pet.y - scrollY;
    const heightAbove = Math.max(0, pet.groundY - pet.y);
    const shScale = Math.max(0.45, 1 - heightAbove / 260);
    const shAlpha = 0.24 * shScale;
    ctx.fillStyle = INK.wash + shAlpha.toFixed(3) + ')';
    const shY = (pet.groundY - scrollY) - 4;
    ctx.fillRect(sx - 34 * shScale, shY, 68 * shScale, 7);
    ctx.fillRect(sx - 22 * shScale, shY - 4, 44 * shScale, 4);
    ctx.fillStyle = 'rgba(168,194,228,' + (0.20 * shScale).toFixed(3) + ')';
    ctx.fillRect(sx - 16 * shScale, shY - 1, 32 * shScale, 2); // wet sheen

    /* ----- sprite ----- */
    const blink = now < pet.blinkUntil ? pet.blinkKind : 0;
    sg.clearRect(0, 0, GRID, GRID);
    drawInk(sg, {
      blink, squash: reduced ? 0 : pet.sq, t: now,
      lean: pet.state === 'walk' ? pet.dir * 0.5 : (pet.state === 'drag' ? pet.vx * 0.06 : 0),
      curl: pet.dir * 0.8 + pet.curl,
      lookX: pet.lookX, lookY: pet.lookY,
      mood: now < pet.startleUntil ? 'surprised' : pet.mood,
      blush: pet.blush,
      climb: pet.state === 'climb', cast: pet.state === 'cast',
      armWave: now < pet.waveUntil,
      step: pet.state === 'walk' ? ((stepPhase | 0) % 2) + 1 : 0,
    });
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(sy));
    const roll = pet.state === 'walk' && !reduced ? Math.sin(stepPhase * 2) * 0.045 : 0;
    ctx.rotate(roll);
    ctx.scale(pet.dir, 1);
    ctx.imageSmoothingEnabled = false;
    const bob = pet.state === 'idle' && !reduced ? Math.round(Math.sin(now / 420) * 2.5) : 0;
    ctx.drawImage(sprite, -SIZE / 2, -SIZE + bob, SIZE, SIZE);
    ctx.restore();

    if (now < bubbleUntil) {
      bubble.style.left = (sx - 38) + 'px';
      bubble.style.top = Math.max(8, sy - SIZE - 44) + 'px';
    } else bubble.style.opacity = 0;
  }
  requestAnimationFrame(frame);

  window.__pixelPet = { pet, castSkill, platforms, SKILLS, impulse, setMood };
})();

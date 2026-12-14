/**
 * Pawge pixel prototype — a code-drawn pixel creature.
 * No image assets: the pet, its animation frames and every skill effect
 * are pixel data rendered on canvas. Pet and effects share one language:
 * shaped pixel matter with weight, tumble and shadow.
 */
(function () {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- palette & sprite ---------- */
  const PAL = {
    outline: '#263238', body: '#fff3d6', shade: '#f2ddae', ear: '#2ec4a6',
    earIn: '#ff9d94', scarf: '#ff6b5e', scarfD: '#e05244', cheek: '#ffb3a7',
    eye: '#263238', white: '#ffffff', foot: '#2ec4a6',
  };
  const GRID = 24, SCALE = 5, SIZE = GRID * SCALE; // 120px pet

  // Draw Pico onto a 24x24 pixel grid. pose: {blink, leg, armUp, stretch, squash, look, climb}
  function drawPico(g, pose) {
    const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    const sq = pose.squash || 0;              // -1 stretch .. 1 squash
    const bodyY = 6 + Math.round(sq * 1.5);
    const bodyH = 15 - Math.round(sq * 2);
    const wide = Math.round(sq * 1.5);
    // tail (behind body, wags with leg phase)
    const wag = pose.leg ? 1 : 0;
    px(19, 15 + wag, 3, 2, PAL.ear); px(21, 13 + wag, 2, 3, PAL.ear); px(21, 13 + wag, 2, 1, PAL.outline);
    // ears
    px(5, 2, 4, 5, PAL.ear); px(6, 1, 2, 2, PAL.ear); px(6, 3, 2, 3, PAL.earIn);
    px(15, 2, 4, 5, PAL.ear); px(16, 1, 2, 2, PAL.ear); px(16, 3, 2, 3, PAL.earIn);
    px(5, 2, 4, 1, PAL.outline); px(15, 2, 4, 1, PAL.outline);
    // body: rounded blob by row widths
    const rows = [12, 16, 18, 18, 18, 18, 18, 18, 18, 18, 18, 17, 15, 13, 10];
    for (let i = 0; i < bodyH; i++) {
      const w = (rows[Math.min(i, rows.length - 1)] || 10) + wide * 2;
      const x = Math.round((GRID - w) / 2);
      px(x, bodyY + i, w, 1, i > bodyH - 4 ? PAL.shade : PAL.body);
      px(x, bodyY + i, 1, 1, PAL.outline); px(x + w - 1, bodyY + i, 1, 1, PAL.outline);
    }
    px(6 - wide, bodyY, 12 + wide * 2, 1, PAL.outline);
    // belly patch
    px(9, bodyY + 10, 6, 4, PAL.white);
    // scarf: band + hanging tail that swings
    px(4 - wide, bodyY + 8, 16 + wide * 2, 2, PAL.scarf);
    px(4 - wide, bodyY + 10, 16 + wide * 2, 1, PAL.scarfD);
    const swing = pose.leg ? 1 : 0;
    px(17 + swing, bodyY + 10, 3, 5, PAL.scarf); px(17 + swing, bodyY + 14, 3, 1, PAL.scarfD);
    // arms
    if (pose.armUp) { px(2, bodyY - 1, 3, 4, PAL.body); px(19, bodyY - 1, 3, 4, PAL.body);
      px(2, bodyY - 1, 3, 1, PAL.outline); px(19, bodyY - 1, 3, 1, PAL.outline); }
    else if (pose.climb) { px(2, bodyY + 1, 3, 3, PAL.body); px(19, bodyY + 4, 3, 3, PAL.body); }
    else { px(2, bodyY + 10 + (pose.leg ? 1 : 0), 3, 3, PAL.body); px(19, bodyY + 10 + (pose.leg ? 0 : 1), 3, 3, PAL.body); }
    // face
    const look = pose.look || 0;
    if (pose.blink) { px(7 + look, bodyY + 3, 3, 1, PAL.eye); px(14 + look, bodyY + 3, 3, 1, PAL.eye); }
    else {
      px(7 + look, bodyY + 2, 3, 5, PAL.eye); px(14 + look, bodyY + 2, 3, 5, PAL.eye);
      px(8 + look, bodyY + 2, 1, 2, PAL.white); px(15 + look, bodyY + 2, 1, 2, PAL.white);
    }
    px(4, bodyY + 5, 2, 2, PAL.cheek); px(18, bodyY + 5, 2, 2, PAL.cheek);
    px(11, bodyY + 6, 2, 1, PAL.outline); // mouth
    // feet
    const fy = GRID - 2;
    if (pose.climb) { px(6, fy - 2, 4, 2, PAL.foot); px(14, fy, 4, 2, PAL.foot); }
    else if (pose.leg) { px(5, fy, 5, 2, PAL.foot); px(14, fy - 1, 5, 2, PAL.foot); }
    else { px(6, fy, 5, 2, PAL.foot); px(13, fy, 5, 2, PAL.foot); }
  }

  /* ---------- canvas & particles ---------- */
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;z-index:50;pointer-events:none;image-rendering:pixelated';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const sprite = document.createElement('canvas'); sprite.width = sprite.height = GRID;
  const sg = sprite.getContext('2d');
  function resize() { canvas.width = innerWidth; canvas.height = innerHeight; }
  addEventListener('resize', resize); resize();

  const particles = [], projectiles = [], rings = [];
  // shaped pixel matter: each particle is a tiny pixel stamp with tumble
  const STAMPS = {
    star: ['010','111','010'], leaf: ['011','110','100'], drop: ['010','111','111'],
    spark: ['101','010','101'], petal: ['110','111','011'], bit: ['11','11'],
  };
  function spawnBurst(x, y, kind, colors, n, power) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (0.6 + Math.random() * 1.9) * power;
      particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.4,
        stamp: STAMPS[kind], color: colors[i % colors.length],
        size: 3 + (Math.random() * 3 | 0), rot: Math.random() * 4 | 0,
        vr: (Math.random() - 0.5) * 0.35, life: 1, decay: 0.008 + Math.random() * 0.012,
        grav: kind === 'leaf' || kind === 'petal' ? 0.035 : 0.11,
        sway: kind === 'leaf' || kind === 'petal' ? Math.random() * 6 : 0,
      });
    }
  }
  function drawStamp(p) {
    const s = p.size, rows = p.stamp;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.round(p.rot) * Math.PI / 2);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    // soft pixel shadow
    ctx.fillStyle = 'rgba(38,50,56,.18)';
    rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') ctx.fillRect((i - 1) * s + 3, (j - 1) * s + 4, s, s); });
    ctx.fillStyle = p.color;
    rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') ctx.fillRect((i - 1) * s, (j - 1) * s, s, s); });
    ctx.restore(); ctx.globalAlpha = 1;
  }

  /* ---------- perception: page elements are platforms ---------- */
  function platforms() {
    const els = document.querySelectorAll('[data-platform]');
    const list = [];
    els.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 60 || r.height < 18) return;
      list.push({ el, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height });
    });
    return list;
  }

  /* ---------- pet state & brain ---------- */
  const pet = {
    x: innerWidth - 160, y: 300, vx: 0, vy: 0, dir: -1, state: 'idle',
    plat: null, targetX: 0, t: 0, nextThink: 0, blinkAt: 0, castAt: performance.now() + 9000,
    squash: 0, fromX: 0, fromY: 0, toX: 0, toY: 0, dur: 0, climbPlat: null,
  };
  const bubble = document.createElement('div');
  bubble.className = 'pixel-bubble'; document.body.appendChild(bubble);
  let bubbleUntil = 0;
  function say(text) { bubble.textContent = text; bubble.style.opacity = 1; bubbleUntil = performance.now() + 1500; }

  const SKILLS = {
    spark: { name: 'Spark Star!', stamp: 'star', colors: ['#ffd43b', '#ff6b5e', '#fff3d6'], proj: '#ffd43b' },
    leaf:  { name: 'Leaf Swirl!', stamp: 'leaf', colors: ['#2ec4a6', '#69db7c', '#ffd43b'], proj: '#2ec4a6' },
    drop:  { name: 'Rain Drop!', stamp: 'drop', colors: ['#4dabf7', '#74c0fc', '#e7f5ff'], proj: '#4dabf7' },
  };
  let casting = null;
  function castSkill(id) {
    if (casting || reduced) return;
    const plats = platforms().filter((p) => p !== pet.plat && p.y + p.h > scrollY && p.y < scrollY + innerHeight);
    if (!plats.length) return;
    const target = plats[Math.random() * plats.length | 0];
    pet.dir = (target.x + target.w / 2) > pet.x ? 1 : -1;
    pet.state = 'cast'; pet.t = 0;
    casting = { id, target, phase: 'windup' };
    say(SKILLS[id].name);
    // charge: pixel matter converges on raised paws
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 50;
      particles.push({
        x: pet.x + Math.cos(a) * d, y: pet.y - SIZE + Math.sin(a) * d,
        vx: -Math.cos(a) * 2.4, vy: -Math.sin(a) * 2.4, stamp: STAMPS.bit,
        color: SKILLS[id].colors[i % 3], size: 4, rot: 0, vr: 0, life: 0.55, decay: 0.03, grav: 0, sway: 0,
      });
    }
  }
  function launchProjectile() {
    const { id, target } = casting;
    projectiles.push({
      id, x: pet.x + pet.dir * 30, y: pet.y - SIZE + 10, t: 0, dur: 34,
      fromX: pet.x + pet.dir * 30, fromY: pet.y - SIZE + 10,
      toX: target.x + target.w * (0.3 + Math.random() * 0.4), toY: target.y + Math.min(30, target.h / 2),
      target,
    });
    casting.phase = 'fly';
  }
  function hitTarget(pr) {
    const sk = SKILLS[pr.id];
    spawnBurst(pr.toX, pr.toY, sk.stamp, sk.colors, 26, 2.6);
    spawnBurst(pr.toX, pr.toY, 'bit', sk.colors, 12, 1.6);
    rings.push({ x: pr.toX, y: pr.toY, r: 8, color: sk.proj, life: 1 });
    const el = pr.target.el, prev = el.style.transform;
    el.style.transition = 'transform .12s'; el.style.transform = 'translateY(3px) rotate(-.4deg)';
    setTimeout(() => { el.style.transform = prev; setTimeout(() => { el.style.transition = ''; }, 140); }, 130);
    casting = null; pet.state = 'idle'; pet.nextThink = performance.now() + 1200;
  }

  function think(now) {
    const plats = platforms();
    if (!plats.length) return;
    const visible = plats.filter((p) => p.y + p.h > scrollY && p.y < scrollY + innerHeight);
    const pool = visible.length ? visible : plats;
    const dest = pool[Math.random() * pool.length | 0];
    const destX = dest.x + 50 + Math.random() * Math.max(10, dest.w - 100);
    if (dest === pet.plat) {
      pet.state = 'walk'; pet.targetX = destX; pet.dir = destX > pet.x ? 1 : -1;
    } else if (dest.h > 130 && Math.abs(dest.y - pet.y) > 60 && Math.random() < 0.6) {
      pet.state = 'climb'; pet.climbPlat = dest; pet.t = 0;
      pet.fromX = pet.x; pet.fromY = pet.y;
      pet.toX = pet.x < dest.x + dest.w / 2 ? dest.x - 6 : dest.x + dest.w + 6;
      pet.toY = dest.y; pet.dur = 110;
    } else {
      pet.state = 'jump'; pet.t = 0; pet.fromX = pet.x; pet.fromY = pet.y;
      pet.toX = destX; pet.toY = dest.y; pet.plat = dest;
      pet.dur = Math.max(34, Math.min(64, Math.abs(destX - pet.x) / 9));
      pet.dir = destX > pet.x ? 1 : -1;
    }
    pet.nextThink = now + 2600 + Math.random() * 3200;
  }

  // scroll startle
  let lastScrollY = scrollY, lastScrollT = performance.now();
  addEventListener('scroll', () => {
    const now = performance.now(), dy = Math.abs(scrollY - lastScrollY);
    if (dy > 260 && now - lastScrollT < 300 && pet.state !== 'cast' && !reduced) {
      pet.squash = -0.9; say('!');
      spawnBurst(pet.x, pet.y - SIZE / 2, 'bit', ['#2ec4a6', '#ff6b5e'], 8, 1.4);
    }
    lastScrollY = scrollY; lastScrollT = now;
  }, { passive: true });

  document.querySelectorAll('[data-cast]').forEach((b) =>
    b.addEventListener('click', () => castSkill(b.dataset.cast)));
  document.addEventListener('click', (e) => {
    const px = e.clientX + scrollX, py = e.clientY + scrollY;
    if (Math.abs(px - pet.x) < 52 && py > pet.y - SIZE && py < pet.y) {
      const ids = Object.keys(SKILLS);
      castSkill(ids[Math.random() * ids.length | 0]);
    }
  });

  // settle onto nearest platform at start
  (function settle() {
    const plats = platforms();
    const h1 = plats.find(p=>p.el.tagName==='H1') || plats[0]; if (h1) { pet.plat = h1; pet.x = h1.x + h1.w - 70; pet.y = h1.y; }
  })();

  /* ---------- main loop ---------- */
  let legPhase = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const dt = reduced ? 0 : 1;

    if (!reduced) {
      if (now > pet.nextThink && (pet.state === 'idle')) think(now);
      if (now > pet.castAt && pet.state !== 'cast') {
        const ids = Object.keys(SKILLS);
        castSkill(ids[Math.random() * ids.length | 0]);
        pet.castAt = now + 14000 + Math.random() * 8000;
      }
      pet.t += dt;
      if (pet.state === 'walk') {
        legPhase += 0.22;
        pet.x += pet.dir * 2.1;
        if (Math.abs(pet.x - pet.targetX) < 4) { pet.state = 'idle'; pet.squash = 0.55; }
        if (pet.plat) pet.y = pet.plat.y;
      } else if (pet.state === 'jump') {
        const k = Math.min(1, pet.t / pet.dur);
        pet.x = pet.fromX + (pet.toX - pet.fromX) * k;
        pet.y = pet.fromY + (pet.toY - pet.fromY) * k - Math.sin(k * Math.PI) * 90;
        pet.squash = k < 0.5 ? -0.7 : 0.2;
        if (k >= 1) { pet.state = 'idle'; pet.squash = 0.9; spawnBurst(pet.x, pet.y, 'bit', ['#f2ddae', '#2ec4a6'], 7, 1.1); }
      } else if (pet.state === 'climb') {
        const k = Math.min(1, pet.t / pet.dur);
        // first sidle to the wall, then climb it
        if (k < 0.3) { pet.x = pet.fromX + (pet.toX - pet.fromX) * (k / 0.3); pet.y = pet.fromY; legPhase += 0.22; }
        else { pet.x = pet.toX; pet.y = pet.fromY + (pet.toY - pet.fromY) * ((k - 0.3) / 0.7); legPhase += 0.16; }
        pet.dir = pet.toX < pet.climbPlat.x + pet.climbPlat.w / 2 ? 1 : -1;
        if (k >= 1) {
          pet.plat = pet.climbPlat; pet.state = 'walk';
          pet.targetX = pet.climbPlat.x + pet.climbPlat.w / 2; pet.dir = pet.targetX > pet.x ? 1 : -1;
          pet.x += pet.dir * 30; pet.y = pet.climbPlat.y;
        }
      } else if (pet.state === 'cast' && casting) {
        if (casting.phase === 'windup' && pet.t > 24) launchProjectile();
      }
      pet.squash *= 0.86;
    }

    // projectiles: pixel cluster with square trail
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const pr = projectiles[i]; pr.t++;
      const k = Math.min(1, pr.t / pr.dur);
      pr.x = pr.fromX + (pr.toX - pr.fromX) * k;
      pr.y = pr.fromY + (pr.toY - pr.fromY) * k - Math.sin(k * Math.PI) * 46;
      particles.push({ x: pr.x, y: pr.y, vx: 0, vy: 0.3, stamp: STAMPS.bit, color: SKILLS[pr.id].proj,
        size: 5, rot: 0, vr: 0, life: 0.5, decay: 0.045, grav: 0, sway: 0 });
      drawStamp({ x: pr.x - scrollX, y: pr.y - scrollY, stamp: STAMPS[SKILLS[pr.id].stamp],
        color: SKILLS[pr.id].proj, size: 7, rot: pr.t * 0.12, life: 1 });
      if (k >= 1) { projectiles.splice(i, 1); hitTarget(pr); }
    }
    // rings: expanding square outline
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i]; r.r += 3.4; r.life -= 0.045;
      if (r.life <= 0) { rings.splice(i, 1); continue; }
      ctx.globalAlpha = r.life; ctx.strokeStyle = r.color; ctx.lineWidth = 4;
      ctx.strokeRect(r.x - scrollX - r.r, r.y - scrollY - r.r * 0.62, r.r * 2, r.r * 1.24);
      ctx.globalAlpha = 1;
    }
    // particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.vy += p.grav; p.x += p.vx + (p.sway ? Math.sin(now / 160 + p.sway) * 0.9 : 0);
      p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      drawStamp({ ...p, x: p.x - scrollX, y: p.y - scrollY });
    }

    // pet shadow + sprite
    const sx = pet.x - scrollX, sy = pet.y - scrollY;
    ctx.fillStyle = 'rgba(38,50,56,.20)';
    ctx.fillRect(sx - 30, sy - 4, 60, 7);
    const blink = (now % 3400) > 3260;
    sg.clearRect(0, 0, GRID, GRID);
    drawPico(sg, {
      blink, leg: (legPhase | 0) % 2 === 0 && (pet.state === 'walk' || pet.state === 'climb'),
      armUp: pet.state === 'cast', climb: pet.state === 'climb',
      squash: pet.squash, look: pet.dir,
    });
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(sy));
    ctx.scale(pet.dir, 1);
    ctx.imageSmoothingEnabled = false;
    const bob = pet.state === 'idle' && !reduced ? Math.round(Math.sin(now / 420) * 2) : 0;
    ctx.drawImage(sprite, -SIZE / 2, -SIZE + bob, SIZE, SIZE);
    ctx.restore();

    // bubble follows pet
    if (now < bubbleUntil) {
      bubble.style.left = (sx - 34) + 'px';
      bubble.style.top = (sy - SIZE - 42) + 'px';
    } else bubble.style.opacity = 0;
  }
  requestAnimationFrame(frame);

  // hooks for headless verification / screenshots
  window.__pixelPet = { pet, castSkill, platforms, SKILLS };
})();

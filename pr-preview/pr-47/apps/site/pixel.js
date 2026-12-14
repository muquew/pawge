/**
 * Pawge pixel prototype — an ink-blob creature, drawn entirely in code.
 * No image assets: body, trail, smears and every skill are pixel ink.
 * One language: liquid ink with weight, wobble, stains and glyphs.
 */
(function () {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- palette & sprite ---------- */
  const INK = {
    deep: '#141c2e', body: '#24334f', mid: '#35497a', rim: '#5a72ab',
    hi: '#9db8dd', spec: '#eaf2ff', eye: '#f4f8ff', pupil: '#10182a',
    coral: '#ff6b5e', wash: 'rgba(30,42,68,',
  };
  const GRID = 24, SCALE = 5, SIZE = GRID * SCALE; // 96px pet

  // Ink drop: pointed tip curling at top, heavy round base, liquid wobble.
  // pose: {blink, squash(-1 stretch..1 squash), look, climb, cast, t}
  function drawInk(g, pose) {
    const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x | 0, y | 0, w, h); };
    const sq = pose.squash || 0;
    const top = 2 + Math.round(sq * 2.2);
    const rowsN = 20 - Math.round(sq * 3);
    const wide = Math.round(sq * 2);
    const lean = pose.climb ? 1 : 0;
    // teardrop profile: narrow tip -> wide base -> rounded bottom
    const prof = [3,4,6,8,10,12,14,16,17,18,19,20,20,20,20,20,19,18,16,13];
    for (let i = 0; i < rowsN; i++) {
      const f = i / (rowsN - 1);
      let w = prof[Math.min(prof.length - 1, Math.round(f * (prof.length - 1)))] + wide;
      // liquid wobble: rows breathe sideways, stronger near base
      const wob = Math.round(Math.sin(pose.t / 260 + i * 0.55) * (0.4 + f * 0.9));
      // tip curls toward facing direction
      const curl = i < 4 ? (3 - i) : 0;
      const x = Math.round((GRID - w) / 2) + wob + curl + lean;
      const y = top + i;
      px(x, y, w, 1, INK.body);
      px(x, y, 1, 1, INK.deep); px(x + w - 1, y, 1, 1, INK.deep);
      if (f > 0.55) px(x + 1, y, w - 2, 1, INK.mid);            // lit belly of the drop
      if (f > 0.82) px(x + 2, y, w - 4, 1, INK.rim);            // sheen near base
    }
    // glossy highlight: curved streak upper-left + specular dot
    const hx = 7 + lean, hy = top + 5;
    px(hx, hy, 2, 5, INK.hi); px(hx + 1, hy - 1, 2, 2, INK.hi);
    px(hx, hy, 1, 2, INK.spec); px(hx + 3, hy + 6, 1, 2, INK.hi);
    // satellite droplet orbiting the tip when casting
    if (pose.cast) {
      const a = pose.t / 130;
      px(12 + Math.cos(a) * 8, top - 1 + Math.sin(a) * 2, 2, 3, INK.mid);
      px(12 + Math.cos(a) * 8, top - 1 + Math.sin(a) * 2, 1, 1, INK.spec);
    }
    // face: big paper-white eyes in the ink
    const ey = top + Math.round(rowsN * 0.42), look = pose.look || 0;
    if (pose.blink) {
      px(6 + look, ey + 2, 4, 1, INK.eye); px(14 + look, ey + 2, 4, 1, INK.eye);
    } else if (pose.startle) {
      px(6 + look, ey, 4, 5, INK.eye); px(14 + look, ey, 4, 5, INK.eye);
      px(7 + look, ey + 2, 2, 2, INK.pupil); px(15 + look, ey + 2, 2, 2, INK.pupil);
    } else {
      px(5 + look, ey, 5, 6, INK.eye); px(14 + look, ey, 5, 6, INK.eye);
      px(6 + look, ey + 1, 3, 4, INK.pupil); px(15 + look, ey + 1, 3, 4, INK.pupil);
      px(7 + look, ey + 1, 1, 1, INK.spec); px(15 + look, ey + 1, 1, 1, INK.spec);
    }
    // tiny mouth + coral blush (the one warm note)
    if (pose.cast) px(11, ey + 6, 2, 2, INK.deep);
    else px(11, ey + 6, 2, 1, INK.hi);
    px(4, ey + 5, 2, 1, INK.coral); px(18, ey + 5, 2, 1, INK.coral);
    // pseudopod feet: ink pools that stretch when walking
    const fy = GRID - 2;
    if (pose.climb) { px(5, fy - 3, 5, 3, INK.body); px(15, fy, 5, 2, INK.body); }
    else if (pose.step) { px(4, fy, 6, 2, INK.body); px(15, fy - 1, 5, 2, INK.body); }
    else { px(6, fy, 5, 2, INK.body); px(13, fy, 5, 2, INK.body); }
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
    drop: ['010','111','111'], blob: ['0110','1111','1111','0110'],
    bit: ['11','11'], speck: ['1'],
    glyphA: ['010','101','111','101'], glyphB: ['110','101','110','101'],
    glyphC: ['111','010','010','010'], glyphD: ['101','101','111','001'],
  };
  const GLYPHS = ['glyphA','glyphB','glyphC','glyphD'];
  function spawnInk(x, y, kind, n, power, colors) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (0.5 + Math.random() * 2.0) * power;
      particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.6,
        stamp: kind === 'glyph' ? STAMPS[GLYPHS[i % 4]] : STAMPS[kind],
        color: colors[i % colors.length],
        size: kind === 'glyph' ? 3 : 3 + (Math.random() * 3 | 0),
        rot: 0, vr: (Math.random() - 0.5) * 0.06, life: 1,
        decay: 0.007 + Math.random() * 0.011, grav: 0.13,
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
  function addStain(x, y, r, alpha) {
    // irregular ink wash: cluster of overlapping pixel blobs
    const blobs = [];
    for (let i = 0; i < 9; i++) blobs.push({
      dx: (Math.random() - 0.5) * r * 1.5, dy: (Math.random() - 0.5) * r * 0.55,
      w: r * (0.35 + Math.random() * 0.6), h: r * (0.16 + Math.random() * 0.3),
    });
    stains.push({ x, y, blobs, alpha, life: 1 });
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
    x: innerWidth - 160, y: 300, dir: -1, state: 'idle', plat: null,
    targetX: 0, t: 0, nextThink: 0, castAt: performance.now() + 9000,
    squash: 0, fromX: 0, fromY: 0, toX: 0, toY: 0, dur: 0, climbPlat: null,
    startleUntil: 0, lastTrailX: 0,
  };
  const bubble = document.createElement('div');
  bubble.className = 'pixel-bubble'; document.body.appendChild(bubble);
  let bubbleUntil = 0;
  function say(text) { bubble.textContent = text; bubble.style.opacity = 1; bubbleUntil = performance.now() + 1500; }

  const SKILLS = {
    splash: { name: 'Ink Splash!', kind: 'drop', colors: [INK.body, INK.mid, INK.rim] },
    ripple: { name: 'Ink Ripple!', kind: 'blob', colors: [INK.mid, INK.rim, INK.hi] },
    glyph:  { name: 'Glyph Burst!', kind: 'glyph', colors: [INK.deep, INK.body, INK.coral] },
  };
  let casting = null;
  function castSkill(id) {
    if (casting || reduced || !SKILLS[id]) return;
    const plats = platforms().filter((p) => p !== pet.plat && p.y + p.h > scrollY && p.y < scrollY + innerHeight);
    if (!plats.length) return;
    const target = plats[Math.random() * plats.length | 0];
    pet.dir = (target.x + target.w / 2) > pet.x ? 1 : -1;
    pet.state = 'cast'; pet.t = 0; pet.squash = 0.8;
    casting = { id, target, phase: 'windup' };
    say(SKILLS[id].name);
    // ink droplets lift off the body and orbit while charging
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2, d = 46 + Math.random() * 44;
      particles.push({
        x: pet.x + Math.cos(a) * d, y: pet.y - SIZE * 0.7 + Math.sin(a) * d * 0.7,
        vx: -Math.cos(a) * 2.0, vy: -Math.sin(a) * 1.6 - 0.4, stamp: STAMPS.drop,
        color: SKILLS[id].colors[i % 3], size: 4, rot: 0, vr: 0, life: 0.6, decay: 0.032, grav: -0.02,
      });
    }
  }
  function launchProjectile() {
    const { id, target } = casting;
    pet.squash = -0.8;
    projectiles.push({
      id, x: pet.x, y: pet.y - SIZE * 0.8, t: 0, dur: 34,
      fromX: pet.x, fromY: pet.y - SIZE * 0.8,
      toX: target.x + target.w * (0.3 + Math.random() * 0.4),
      toY: target.y + Math.min(34, target.h / 2), target,
    });
    casting.phase = 'fly';
  }
  function hitTarget(pr) {
    const sk = SKILLS[pr.id];
    spawnInk(pr.toX, pr.toY, sk.kind, pr.id === 'glyph' ? 16 : 26, 2.5, sk.colors);
    spawnInk(pr.toX, pr.toY, 'speck', 18, 3.2, sk.colors);
    if (pr.id === 'ripple') {
      rings.push({ x: pr.toX, y: pr.toY, r: 10, life: 1, w: 5 });
      rings.push({ x: pr.toX, y: pr.toY, r: 4, life: 1, w: 3, delay: 7 });
    }
    addStain(pr.toX, pr.toY + 6, 44, 0.34); // ink wash that fades off the element
    const el = pr.target.el, prev = el.style.transform;
    el.style.transition = 'transform .12s'; el.style.transform = 'translateY(3px)';
    setTimeout(() => { el.style.transform = prev; setTimeout(() => { el.style.transition = ''; }, 140); }, 130);
    casting = null; pet.state = 'idle'; pet.nextThink = performance.now() + 1200;
  }

  function think(now) {
    const plats = platforms(); if (!plats.length) return;
    const visible = plats.filter((p) => p.y + p.h > scrollY && p.y < scrollY + innerHeight);
    const pool = visible.length ? visible : plats;
    const dest = pool[Math.random() * pool.length | 0];
    const destX = dest.x + 50 + Math.random() * Math.max(10, dest.w - 100);
    if (dest === pet.plat) {
      pet.state = 'walk'; pet.targetX = destX; pet.dir = destX > pet.x ? 1 : -1;
    } else if (dest.h > 130 && Math.abs(dest.y - pet.y) > 60 && Math.random() < 0.6) {
      pet.state = 'climb'; pet.climbPlat = dest; pet.t = 0;
      pet.fromX = pet.x; pet.fromY = pet.y;
      pet.toX = pet.x < dest.x + dest.w / 2 ? dest.x - 4 : dest.x + dest.w + 4;
      pet.toY = dest.y; pet.dur = 120;
    } else {
      pet.state = 'jump'; pet.t = 0; pet.fromX = pet.x; pet.fromY = pet.y;
      pet.toX = destX; pet.toY = dest.y; pet.plat = dest;
      pet.dur = Math.max(34, Math.min(64, Math.abs(destX - pet.x) / 9));
      pet.dir = destX > pet.x ? 1 : -1;
    }
    pet.nextThink = now + 2600 + Math.random() * 3200;
  }

  let lastScrollY = scrollY, lastScrollT = performance.now();
  addEventListener('scroll', () => {
    const now = performance.now(), dy = Math.abs(scrollY - lastScrollY);
    if (dy > 260 && now - lastScrollT < 300 && pet.state !== 'cast' && !reduced) {
      pet.squash = -1; pet.startleUntil = now + 700; say('!');
      spawnInk(pet.x, pet.y - SIZE * 0.6, 'drop', 14, 2.0, [INK.body, INK.mid, INK.rim]); // splash
    }
    lastScrollY = scrollY; lastScrollT = now;
  }, { passive: true });

  document.querySelectorAll('[data-cast]').forEach((b) =>
    b.addEventListener('click', () => castSkill(b.dataset.cast)));
  document.addEventListener('click', (e) => {
    const px = e.clientX + scrollX, py = e.clientY + scrollY;
    if (Math.abs(px - pet.x) < 48 && py > pet.y - SIZE && py < pet.y) {
      const ids = Object.keys(SKILLS);
      castSkill(ids[Math.random() * ids.length | 0]);
    }
  });

  (function settle() {
    const plats = platforms();
    const h1 = plats.find((p) => p.el.tagName === 'H1') || plats[0];
    if (h1) { pet.plat = h1; pet.x = h1.x + h1.w - 70; pet.y = h1.y; pet.lastTrailX = pet.x; }
  })();

  /* ---------- main loop ---------- */
  let stepPhase = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!reduced) {
      if (now > pet.nextThink && pet.state === 'idle') think(now);
      if (now > pet.castAt && pet.state !== 'cast') {
        const ids = Object.keys(SKILLS);
        castSkill(ids[Math.random() * ids.length | 0]);
        pet.castAt = now + 14000 + Math.random() * 8000;
      }
      pet.t++;
      if (pet.state === 'walk') {
        stepPhase += 0.16;
        pet.x += pet.dir * 1.9;
        pet.squash = Math.sin(stepPhase * 2) * 0.35; // liquid waddle
        if (Math.abs(pet.x - pet.lastTrailX) > 26) { // fading ink footprints
          trail.push({ x: pet.x - pet.dir * 14, y: pet.y - 2, w: 15, life: 1 });
          pet.lastTrailX = pet.x;
        }
        if (Math.abs(pet.x - pet.targetX) < 4) { pet.state = 'idle'; pet.squash = 0.6; }
        if (pet.plat) pet.y = pet.plat.y;
      } else if (pet.state === 'jump') {
        const k = Math.min(1, pet.t / pet.dur);
        pet.x = pet.fromX + (pet.toX - pet.fromX) * k;
        pet.y = pet.fromY + (pet.toY - pet.fromY) * k - Math.sin(k * Math.PI) * 92;
        pet.squash = k < 0.45 ? -0.85 : 0.15;
        if (pet.t % 5 === 0) // droplets detach and fall behind
          particles.push({ x: pet.x + (Math.random() - 0.5) * 30, y: pet.y - 8, vx: 0, vy: 0.6,
            stamp: STAMPS.drop, color: INK.mid, size: 4, rot: 0, vr: 0, life: 0.8, decay: 0.03, grav: 0.16 });
        if (k >= 1) {
          pet.state = 'idle'; pet.squash = 1;
          addStain(pet.x, pet.y - 1, 34, 0.30); // landing splat
          spawnInk(pet.x, pet.y - 6, 'drop', 10, 1.5, [INK.body, INK.mid]);
        }
      } else if (pet.state === 'climb') {
        const k = Math.min(1, pet.t / pet.dur);
        if (k < 0.3) { pet.x = pet.fromX + (pet.toX - pet.fromX) * (k / 0.3); pet.y = pet.fromY; stepPhase += 0.16; }
        else {
          pet.x = pet.toX; pet.y = pet.fromY + (pet.toY - pet.fromY) * ((k - 0.3) / 0.7);
          pet.squash = Math.sin(now / 180) * 0.4;
          if (pet.t % 9 === 0) trail.push({ x: pet.x, y: pet.y - 26, w: 11, life: 0.9, smear: true });
        }
        pet.dir = pet.toX < pet.climbPlat.x + pet.climbPlat.w / 2 ? 1 : -1;
        if (k >= 1) {
          pet.plat = pet.climbPlat; pet.state = 'walk';
          pet.targetX = pet.climbPlat.x + pet.climbPlat.w / 2;
          pet.dir = pet.targetX > pet.x ? 1 : -1;
          pet.x += pet.dir * 34; pet.y = pet.climbPlat.y; pet.squash = 0.7;
        }
      } else if (pet.state === 'cast' && casting) {
        pet.squash = casting.phase === 'windup' ? 0.55 + Math.sin(now / 90) * 0.2 : pet.squash;
        if (casting.phase === 'windup' && pet.t > 26) launchProjectile();
      }
      if (pet.state !== 'walk' && pet.state !== 'cast') pet.squash *= 0.88;
    }

    // stains (under everything)
    for (let i = stains.length - 1; i >= 0; i--) {
      const s = stains[i]; s.life -= 0.0035;
      if (s.life <= 0) { stains.splice(i, 1); continue; }
      ctx.fillStyle = INK.wash + (s.alpha * s.life).toFixed(3) + ')';
      s.blobs.forEach((b) => ctx.fillRect(s.x - scrollX + b.dx - b.w / 2, s.y - scrollY + b.dy - b.h / 2, b.w, b.h));
    }
    // ink trail / climb smears
    for (let i = trail.length - 1; i >= 0; i--) {
      const t = trail[i]; t.life -= 0.004;
      if (t.life <= 0) { trail.splice(i, 1); continue; }
      ctx.fillStyle = INK.wash + (0.4 * t.life).toFixed(3) + ')';
      if (t.smear) ctx.fillRect(t.x - scrollX - t.w / 2, t.y - scrollY, t.w, 30);
      else { ctx.fillRect(t.x - scrollX - t.w / 2, t.y - scrollY - 3, t.w, 5);
             ctx.fillRect(t.x - scrollX - t.w / 4, t.y - scrollY - 6, t.w / 2, 3); }
    }
    // projectiles: ink droplet with drip trail
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const pr = projectiles[i]; pr.t++;
      const k = Math.min(1, pr.t / pr.dur);
      pr.x = pr.fromX + (pr.toX - pr.fromX) * k;
      pr.y = pr.fromY + (pr.toY - pr.fromY) * k - Math.sin(k * Math.PI) * 48;
      particles.push({ x: pr.x, y: pr.y + 8, vx: 0, vy: 0.9, stamp: STAMPS.drop, color: INK.mid,
        size: 4, rot: 0, vr: 0, life: 0.55, decay: 0.05, grav: 0.1 });
      drawStamp({ x: pr.x - scrollX, y: pr.y - scrollY, stamp: STAMPS.blob, color: INK.body, size: 7, rot: 0, life: 1 });
      drawStamp({ x: pr.x - scrollX - 6, y: pr.y - scrollY - 8, stamp: STAMPS.speck, color: INK.spec, size: 5, rot: 0, life: 1 });
      if (k >= 1) { projectiles.splice(i, 1); hitTarget(pr); }
    }
    // ink ripple rings: square-ish expanding outline, pixel steps
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      if (r.delay > 0) { r.delay--; continue; }
      r.r += 3.6; r.life -= 0.04;
      if (r.life <= 0) { rings.splice(i, 1); continue; }
      ctx.globalAlpha = r.life * 0.85; ctx.strokeStyle = INK.mid; ctx.lineWidth = r.w;
      ctx.strokeRect(r.x - scrollX - r.r, r.y - scrollY - r.r * 0.6, r.r * 2, r.r * 1.2);
      ctx.globalAlpha = 1;
    }
    // particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.vy += p.grav; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      drawStamp({ ...p, x: p.x - scrollX, y: p.y - scrollY });
    }

    // pet shadow + sprite
    const sx = pet.x - scrollX, sy = pet.y - scrollY;
    ctx.fillStyle = INK.wash + '0.22)';
    ctx.fillRect(sx - 28, sy - 4, 56, 7); ctx.fillRect(sx - 18, sy - 8, 36, 4);
    const blink = (now % 3400) > 3260;
    sg.clearRect(0, 0, GRID, GRID);
    drawInk(sg, {
      blink, squash: pet.squash, look: pet.dir, t: now,
      climb: pet.state === 'climb', cast: pet.state === 'cast',
      step: (stepPhase | 0) % 2 === 0 && pet.state === 'walk',
      startle: now < pet.startleUntil,
    });
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(sy));
    ctx.scale(pet.dir, 1);
    ctx.imageSmoothingEnabled = false;
    const bob = pet.state === 'idle' && !reduced ? Math.round(Math.sin(now / 380) * 2) : 0;
    ctx.drawImage(sprite, -SIZE / 2, -SIZE + bob, SIZE, SIZE);
    ctx.restore();

    if (now < bubbleUntil) {
      bubble.style.left = (sx - 36) + 'px';
      bubble.style.top = (sy - SIZE - 40) + 'px';
    } else bubble.style.opacity = 0;
  }
  requestAnimationFrame(frame);

  window.__pixelPet = { pet, castSkill, platforms, SKILLS };
})();

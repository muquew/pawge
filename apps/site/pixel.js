/**
 * Pawge pixel prototype — a chameleon, drawn entirely in code.
 * No image assets. Signature spiral tail, casque crest, independently
 * rotating turret eyes, zygodactyl gripping feet, dorsal spines.
 * Core mechanic: skin color shifts to match the element it stands on.
 * Skills are tongue + skin work: lash, grab-pull, threat color-flash,
 * tongue-swing zipline, leaf-shade umbrella, camouflage color ripple.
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
    const tones = [
      rgbCss(hslRgb(h - 10, s * 0.9, Math.min(0.8, l + 0.24))),   // hi rim
      rgbCss(hslRgb(h - 6, s * 0.95, l + 0.12)),                  // light
      rgbCss(hslRgb(h, s, l)),                                    // body
      rgbCss(hslRgb(h + 4, s, l - 0.08)),                         // mid
      rgbCss(hslRgb(h + 7, s * 1.02, l - 0.16)),                  // deep
      rgbCss(hslRgb(h + 10, Math.min(0.7, s), Math.max(0.14, l - 0.27))), // shadow
    ];
    return {
      tones,
      outline: rgbCss(hslRgb(h, Math.min(0.65, s * 0.85), 0.14)),
      deep: tones[4], body: tones[2], light: tones[1],
      belly: rgbCss(hslRgb(h - 14, s * 0.38, Math.min(0.8, l + 0.26))),
      bellyShade: rgbCss(hslRgb(h - 8, s * 0.5, Math.min(0.62, l + 0.1))),
      bar: rgbCss(hslRgb(barHue, Math.min(0.88, s + 0.22 * fk), l - 0.06 + 0.24 * fk)),
      barDeep: rgbCss(hslRgb(barHue, Math.min(0.9, s + 0.18 * fk), l - 0.15 + 0.2 * fk)),
      stripe: rgbCss(hslRgb(h - 16, s * 0.45, Math.min(0.78, l + 0.17 + 0.08 * fk))),
      spot: rgbCss(hslRgb(h - 20, s * 0.38, Math.min(0.82, l + 0.26 + 0.06 * fk))),
      crest: rgbCss(hslRgb(h + 10 * fk, s, l - 0.09)),
    };
  }
  const NATURAL = hexRgb('#3f9e57');
  const INK = '#263238', CORAL = '#ff6b5e', TONGUE = '#e2547a', TONGUE_D = '#b93a5c';

  /* ---------- sprite ---------- */
  // 76x50 authored grid at 2x: room for scale texture, belly plates and
  // a real spiral tail while staying crisp (integer scaling only).
  const GW = 76, GH = 50, SCALE = 2;
  const W = GW * SCALE, H = GH * SCALE; // 152 x 100 px pet
  const sprite = document.createElement('canvas'); sprite.width = GW; sprite.height = GH;
  const sg = sprite.getContext('2d');
  const hash2 = (x, y) => { let n = (x * 73856093) ^ (y * 19349663); n = (n ^ (n >> 13)) * 1274126177; return ((n ^ (n >> 16)) >>> 0) % 100; };

  function drawCham(g, P, pose) {
    const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const disc = (cx, cy, r, c) => { for (let y = -Math.ceil(r); y <= r; y++) { const w = Math.sqrt(Math.max(0, r * r - y * y)); px(cx - w, cy + y, w * 2 + 1, 1, c); } };
    const seg = (x1, y1, x2, y2, w, c) => {
      const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1)));
      for (let i = 0; i <= n; i++) px(x1 + (x2 - x1) * i / n - w / 2, y1 + (y2 - y1) * i / n - w / 2, w, w, c);
    };
    const bob = pose.bob || 0, rock = pose.rock || 0;
    const by = bob;
    const lean = rock * 0.5;
    const tones = P.tones;
    const ripplePal = pose.ripplePal || null;
    const waveX = pose.ripple == null ? -999 : -8 + pose.ripple * 92;
    // pick a tone, letting the ripple wavefront swap in the ignited palette
    const toneAt = (x, ti) => {
      ti = Math.max(0, Math.min(5, ti));
      if (ripplePal) {
        const d = Math.abs(x - waveX);
        if (d < 9.5 && (d < 6.5 || ((x | 0) + (ti & 1)) % 2 === 0)) return ripplePal.tones[ti];
      }
      return tones[ti];
    };

    /* ----- spiral tail: thick base, clear negative space, banded scales ----- */
    const curl = pose.tailCurl == null ? 0.75 : pose.tailCurl;
    const sway = Math.sin(pose.t / 760) * 1.1;
    const tailPts = [];
    for (let i = 0; i <= 10; i++) {
      const k = i / 10;
      tailPts.push([20 - k * 8.5, 29.5 + by + Math.sin(k * 1.6) * 4.6 + k * 6.4 + sway * k]);
    }
    const tcx = 10.2 + sway * 0.5, tcy = 38.2 + by;
    const turns = 1.02 + curl * 1.18, r0 = 10.3 - curl * 1.7;
    for (let i = 1; i <= 42; i++) {
      const k = i / 42, a = -Math.PI * 0.52 + k * turns * Math.PI * 2;
      const r = r0 * (1 - k * 0.82);
      tailPts.push([tcx + Math.cos(a) * r, tcy + Math.sin(a) * r * 0.94]);
    }
    tailPts.forEach((p, i) => { const w = Math.max(2.2, 6.2 - i * 0.09); px(p[0] - w / 2, p[1] - w / 2 + 0.9, w, w, P.outline); });
    tailPts.forEach((p, i) => {
      const w = Math.max(1.7, 5.5 - i * 0.085);
      const band = (i % 9 === 4 || i % 9 === 5);
      px(p[0] - w / 2, p[1] - w / 2, w, w, band ? P.bar : toneAt(p[0], 2));
      if (w > 3.4) { px(p[0] - w / 2, p[1] - w / 2, w, 1.4, toneAt(p[0], 1)); px(p[0] - w / 2, p[1] + w / 2 - 1.2, w, 1.2, toneAt(p[0], 4)); }
      if (i % 3 === 1 && w > 3) px(p[0] - 0.5, p[1] - 0.5, 1.3, 1.3, band ? P.barDeep : toneAt(p[0], 3));
      if (i % 4 === 2 && w > 4) px(p[0] + w / 4, p[1] - w / 4, 1.2, 1.2, P.spot);
    });

    /* ----- legs: muscled thigh, angled shin, zygodactyl grip + claws ----- */
    const gait = pose.gait || 0;
    const foot = (hipX, phase, far) => {
      const idleStep = (!pose.walking && !pose.dangle && !pose.sit)
        ? Math.pow(Math.max(0, Math.sin(pose.t / 1050 + phase * 2.3 + (far ? 1.7 : 0))), 10) : 0;
      const lift = pose.walking ? Math.max(0, Math.sin(gait + phase)) * 4.2 : idleStep * 2.6;
      const swing = pose.walking ? Math.cos(gait + phase) * 3.6 : idleStep * 1.8;
      const fx = hipX + swing + (pose.climb ? (far ? -2.2 : 2.2) : 0) + (pose.sit ? 2.5 : 0);
      const fy = 45.6 - lift + (pose.dangle ? 3.4 + Math.sin(pose.t / 300 + phase) * 1.8 : 0) - (pose.sit ? 1.2 : 0);
      const front = hipX > 38;
      const kx = hipX + (front ? 5.6 : -5.8) + swing * 0.45, ky = 38.6 + by - lift * 0.5 + (pose.sit ? 1.6 : 0);
      const hy = 33.5 + by + (pose.sit ? 2.2 : 0);
      const ti = far ? 4 : 2, tiD = far ? 5 : 4;
      // outline underlay
      seg(hipX, hy + 1, kx, ky + 1, 7.6, P.outline); seg(kx, ky + 1, fx, fy - 0.4, 5.2, P.outline);
      // thigh with top light and scale ticks
      seg(hipX, hy, kx, ky, 6.6, toneAt(hipX, ti)); disc(hipX, hy + 0.6, 3.4, toneAt(hipX, ti));
      seg(hipX - 0.6, hy - 1.8, kx - 0.6, ky - 1.8, 2.2, toneAt(hipX, ti - 1));
      seg(hipX + 0.8, hy + 2.4, kx + 0.8, ky + 2.4, 2.0, toneAt(hipX, tiD));
      for (let i = 1; i <= 3; i++) {
        const tx = hipX + (kx - hipX) * i / 4, ty = hy + (ky - hy) * i / 4;
        px(tx - 1.6, ty - 0.6, 3.2, 1.1, toneAt(tx, tiD));
        if (!far) px(tx - 0.6, ty - 2.2, 1.2, 1.2, P.spot);
      }
      // shin
      seg(kx, ky, fx, fy - 1.2, 4.2, toneAt(kx, ti)); disc(kx, ky, 2.2, toneAt(kx, ti));
      seg(kx - 0.8, ky, fx - 0.8, fy - 1.6, 1.6, toneAt(kx, ti - 1));
      if (!far) px(kx - 2, ky - 2.4, 3.4, 1.4, toneAt(kx, 0));
      // opposing toe groups wrapping the branch, claw tips
      const cd = toneAt(fx, tiD);
      px(fx - 4.2, fy, 3.8, 2.2, cd); px(fx + 0.8, fy, 4.0, 2.2, cd);
      px(fx - 5.0, fy + 1.6, 2.2, 1.8, cd); px(fx + 3.8, fy + 1.6, 2.2, 1.8, cd);
      px(fx - 5.6, fy + 3.0, 1.4, 1.4, P.outline); px(fx + 5.2, fy + 3.0, 1.4, 1.4, P.outline);
      px(fx - 3.8, fy, 3.2, 1, toneAt(fx, ti - 1)); px(fx + 1.2, fy, 3.4, 1, toneAt(fx, ti - 1));
    };
    foot(50.5, Math.PI, true);   // far front
    foot(26.5, 0, true);         // far hind

    /* ----- body + head: one authored silhouette, textured per pixel ----- */
    const aimDip = pose.aim ? 1.0 : 0;
    const sitDrop = pose.sit ? 2.4 : 0;
    const outline = [
      [17.5, 30], [19, 21], [24, 15.8], [31, 12.8], [39, 11.8], [46, 12.4],
      [51, 14.6],                                    // shoulder into neck dip
      [53.5, 8], [57, 3.6], [61.5, 2.8], [65, 5.6],  // casque helmet, swept peak
      [68, 9.6], [71.5, 12.8], [74, 15.6],           // forehead -> snout
      [74.4, 18.6], [72, 21.4], [69, 22.8],          // nose, mouth, chin
      [65, 27], [59.5, 31.5], [51, 35.4],            // throat pouch -> chest
      [41, 37.8], [31, 37.6], [23.5, 36], [18.5, 33],
    ].map(([x, y]) => [x + (x > 48 ? lean + (pose.aim ? 1.2 : 0) : lean * 0.3),
                       y + by + sitDrop + (x > 62 ? aimDip : 0)]);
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
    const spans = [], colTop = {}, colBot = {};
    for (let y = 2; y <= 42; y++) {
      const s = rowSpan(y + 0.5); spans[y] = s;
      if (s) for (let x = Math.ceil(s[0]); x <= s[1]; x++) {
        if (colTop[x] == null) colTop[x] = y;
        colBot[x] = y;
      }
    }
    const bars = [26.5, 35.5, 44.5];
    for (let y = 2; y <= 42; y++) {
      const span = spans[y]; if (!span) continue;
      const [x0, x1] = span;
      for (let x = Math.floor(x0); x <= x1; x++) {
        const top = colTop[x] == null ? y : colTop[x], bot = colBot[x] == null ? y : colBot[x];
        // selective outline all round
        if (x <= x0 + 0.7 || x >= x1 - 1.3 || y <= top + 0.4 || y >= bot - 0.4) { px(x, y, 1, 1, P.outline); continue; }
        // vertical gradient with dithered tone boundaries
        const t = (y - 3) / 36;
        let ti = Math.round(t * 4.6 + (((x + y) % 2) ? 0.22 : -0.22));
        if (y === top + 1 && x < 52) ti = Math.min(ti, 1);      // rim light on the back
        if (y >= bot - 2) ti = Math.max(ti, 4);                 // underside shade
        // overlapping scale rows: dark lower edge, pale crown speck
        if (y >= 13 && y <= 33 && x < 56) {
          const row = (y / 4) | 0, u = (x + (row % 2) * 2.5) % 5, v = y % 4;
          if (v === 3 && u > 0.4 && u < 4.4) ti += 1;
          else if (v === 0 && u > 1.6 && u < 3.2 && hash2(x, y) < 55) ti -= 1;
        }
        // casque scale plates
        if (x >= 52 && y <= 15 && ((x + y * 2) % 7 === 0)) ti += 1;
        if (x >= 52 && y <= 8 && hash2(x, y) < 22) ti -= 1;
        // fine speckle grain
        const hs = hash2(x * 3, y * 3);
        if (hs < 3) ti -= 1; else if (hs > 97) ti += 1;
        let c = toneAt(x, ti);
        // flank barring with shaded edge + pale spot core (ignites on flash)
        if (y >= 15 && y <= 33 && x < 54) {
          for (const bx of bars) {
            const wob = Math.sin((y - 15) / 18 * Math.PI) * 1.6;
            const half = 2.2 - Math.abs(y - 24) * 0.04;
            const d = Math.abs(x - (bx + wob));
            if (d < half) c = d > half - 1.1 ? P.barDeep : P.bar;
            const sd = ((x - bx - wob) / 1.7) ** 2 + ((y - 24) / 2.6) ** 2;
            if (sd < 1) c = P.spot;
          }
        }
        // pale lateral stripe, broken dashes + dot row beneath
        if (x >= 20 && x <= 52) {
          if (y === 25 && x % 10 !== 9) c = P.stripe;
          if (y === 27 && x % 6 === 2) c = P.stripe;
        }
        // belly plates: pale segmented underside
        if (y >= 34 && x < 56 && !(y === 34 && (x % 2 === 0))) {
          c = (y % 3 === 0 || x % 5 === 0) ? P.bellyShade : P.belly;
          if (y >= bot - 2) c = P.bellyShade;
        }
        // throat pouch blush of barring
        if (x >= 58 && x <= 66 && y >= 24 && y <= 30 && ((x - y) % 5 === 0)) c = P.bar;
        px(x, y, 1, 1, c);
      }
    }
    // dorsal crest: serrated triangles riding the arch, lit edge + dark tip
    for (let i = 0; i < 10; i++) {
      const x = 20.5 + i * 3.3, topY = (colTop[Math.round(x)] == null ? 14 : colTop[Math.round(x)]);
      const hgt = 1.9 + Math.sin(i / 9 * Math.PI) * 1.2 + (pose.flash ? 1.0 : 0)
        + Math.sin(pose.t / 720 + i * 0.9) * 0.28;
      for (let r = 0; r < hgt; r++) {
        const w = Math.max(1.1, 3.4 - r * 1.05);
        px(x + (3.4 - w) / 2, topY - 1 - r, w, 1, r > hgt - 1.5 ? P.outline : P.crest);
      }
      px(x + 0.4, topY - 1, 1, Math.max(1, hgt - 1.3), toneAt(x, 1));
    }
    // gular (throat) crest serration, fans wider on display
    const fan = pose.flash ? 4.2 : 2.6;
    for (let i = 0; i < 7; i++) {
      const x = 57.5 + i * 1.9 + lean, botY = (colBot[Math.round(x)] == null ? 30 : colBot[Math.round(x)]);
      const hgt = fan - Math.abs(i - 3) * 0.45;
      px(x, botY, 1.5, hgt, P.crest); px(x, botY + hgt - 1, 1.5, 1, P.outline);
    }
    // mouth line with a slight grin, jaw shade, nostril; jaw drops to fire
    const mx = 73.4 + lean + (pose.aim ? 1.2 : 0), my = 20.2 + by + sitDrop + aimDip;
    for (let i = 0; i < 8; i++) px(mx - i, my - Math.sin(i / 8 * Math.PI) * 0.9, 1.2, 1.2, P.outline);
    px(mx - 7.5, my + 1.6, 6.5, 1, toneAt(mx - 4, 4));
    if (pose.mouthOpen) { px(mx - 5.6, my + 1, 5.8, 3, '#7c2d3e'); px(mx - 1.4, my + 2, 2.2, 1.8, TONGUE); px(mx - 5.6, my + 3.4, 5.8, 1, P.outline); }
    px(mx - 2.2, my - 3.6, 1.5, 1.5, P.outline);
    px(mx - 8.6, my - 4.4, 1.3, 1.3, P.spot); px(mx - 10.4, my - 2.6, 1.3, 1.3, P.spot);

    /* ----- turret eyes: scaled cones, amber iris, gloss, roaming pupils ----- */
    const eye = (ex, ey, r, look, lid, far) => {
      disc(ex, ey + 0.8, r + 1.1, P.outline);
      disc(ex, ey, r + 0.7, toneAt(ex, far ? 4 : 3));
      // scale ring around the turret
      for (let a = 0; a < Math.PI * 2; a += 0.32) {
        const rx = ex + Math.cos(a) * (r - 0.4), ry = ey + Math.sin(a) * (r - 0.4);
        px(rx, ry, 1.5, 1.5, ((a * 3) | 0) % 2 ? toneAt(ex, far ? 3 : 2) : toneAt(ex, far ? 5 : 4));
      }
      disc(ex - r * 0.28, ey - r * 0.34, r * 0.74, toneAt(ex, far ? 2 : 1));
      disc(ex - r * 0.4, ey - r * 0.5, r * 0.4, toneAt(ex, far ? 1 : 0));
      if (lid > 0.55) {
        px(ex - r * 0.85, ey - 0.4, r * 1.7, 1.6, P.outline);
        px(ex - r * 0.85, ey - 1.8, r * 1.7, 1.2, toneAt(ex, 3));
      } else {
        const pxp = ex + look.x * r * 0.5, pyp = ey + look.y * r * 0.5;
        disc(pxp, pyp, Math.max(1.7, r * 0.46), '#c98a2d');       // amber iris
        disc(pxp, pyp, Math.max(1.15, r * 0.3), '#1c1408');       // pupil
        px(pxp - 1.1, pyp - 1.5, 1.5, 1.5, '#fff8e6');             // gloss
        px(pxp + 0.7, pyp + 0.9, 1, 1, 'rgba(255,248,230,0.75)');
        if (lid > 0.08) px(ex - r, ey - r, r * 2, lid * r * 1.5, toneAt(ex, far ? 4 : 2));
      }
    };
    eye(53.8 + lean * 0.6, 9.4 + by + sitDrop, 2.4, pose.eyeB, pose.lidB, true);  // far turret over casque
    eye(62.4 + lean, 13.6 + by + sitDrop + aimDip * 0.6, 5.4, pose.eyeA, pose.lidA, false);
    // brow ridge highlight above near eye
    for (let i = 0; i < 7; i++) px(57.6 + i * 1.5 + lean, 7.4 - Math.sin(i / 6 * Math.PI) * 1.3 + by + sitDrop, 1.6, 1.2, toneAt(60, 0));

    /* ----- near legs over body ----- */
    foot(52.5, 0, false);
    foot(28.5, Math.PI, false);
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
    sleepAt: performance.now() + 45000, route: null, routeAt: 0, legAfter: null,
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
    swing: { name: 'Tongue Swing!' },
    shade: { name: 'Leaf Shade!' },
    ripple: { name: 'Color Ripple!' },
  };
  let casting = null; // {id, target, tx, ty, phase, t, grabbed}
  function mouthPos() { return { x: pet.x + pet.dir * 66, y: pet.y - 58 }; }
  function castSkill(id) {
    if (casting || reduced || !SKILLS[id] || pet.drag) return;
    if (['climb', 'jump', 'crouch', 'fall'].includes(pet.state)) return;
    pet.route = null; pet.legAfter = null;
    if (id === 'flash' || id === 'ripple') {
      pet.state = 'cast'; pet.t = 0; casting = { id, phase: id, t: 0 };
      say(SKILLS[id].name);
      const m = mouthPos();
      if (id === 'flash') {
        pet.flashUntil = performance.now() + 2100; pet.flashStrength = 1;
        setMood('display', 2100);
        spawn(m.x, m.y, 'leafB', 7, 1.7, ['#58b368', '#8fd07a'], 2.2);
      } else {
        // a wave of ignited color rolls across the skin and off into the
        // element it stands on: dithered rings + a tint stain that blooms
        setMood('happy', 2000);
        for (let i = 0; i < 3; i++) rings.push({
          x: pet.x, y: pet.y - 44, r: 26, w: 6 - i, life: 1, delay: i * 13,
          color: rgbCss(hslRgb(rgbHsl(pet.color)[0] + 150, 0.75, 0.62)),
        });
        addStain(pet.x, pet.y + 4, 74, rgbCss(mix(pet.color, [255, 255, 255], 0.35)), 0.3);
        spawn(pet.x, pet.y - 70, 'leafB', 10, 2.0, ['#58b368', '#8fd07a', CORAL], 2.6);
        if (pet.plat) {
          const el = pet.plat.el, prev = el.style.transform;
          el.style.transition = 'transform .3s cubic-bezier(.2,2,.4,1)';
          el.style.transform = 'scale(1.006)';
          setTimeout(() => { el.style.transform = prev; setTimeout(() => { el.style.transition = ''; }, 320); }, 340);
        }
      }
      return;
    }
    if (id === 'swing') {
      // anchor the tongue on a higher element and pendulum across the page
      const plats = platforms().filter((q) => q !== pet.plat && q.y + q.h > scrollY - 80 && q.y < scrollY + innerHeight);
      const cands = [];
      for (const q of plats) {
        const ax = Math.max(q.x + 26, Math.min(q.x + q.w - 26, pet.x + (Math.random() * 220 - 110)));
        const d = Math.hypot(ax - pet.x, (q.y + 6) - (pet.y - 42));
        if (d > 190 && d < 580) cands.push({ q, ax, d, above: q.y < pet.y - 60 });
      }
      if (!cands.length) { say('…', 700); return; }
      cands.sort((a, b) => (b.above - a.above) || (a.d - b.d));
      const pick = cands[Math.random() * Math.min(3, cands.length) | 0];
      const target = pick.q, ax = pick.ax;
      pet.dir = ax > pet.x ? 1 : -1;
      pet.state = 'cast'; pet.t = 0; setMood('aim', 1400);
      casting = { id, target, phase: 'aim', t: 0, tx: ax, ty: target.y + 6, anchor: { x: ax, y: target.y + 6 } };
      say(SKILLS[id].name);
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
    } else if (c.id === 'shade') {
      el.style.transform = 'translateY(3px) scale(0.996)';
      c.grabbed = { x: c.tx, y: c.ty, kind: 'leaf', big: true };
    } else el.style.transform = 'translateY(4px) scale(0.995)';
    setTimeout(() => { el.style.transform = prev; setTimeout(() => { el.style.transition = ''; }, 170); }, 190);
    setMood('happy', 1100);
  }
  function endCast() {
    casting = null; pet.state = 'idle'; pet.idleSince = performance.now();
    pet.nextThink = performance.now() + 1500;
  }

  /* ---------- locomotion: honest travel, no long hops ----------
   * Wherever it goes, it walks/climbs there. A route to a destination
   * element is planned leg by leg from the current perch:
   *   same element  -> walk along it
   *   dest below    -> walk to the drop point, drop (gravity), replan
   *   dest above    -> walk to its wall, climb the wall, walk on top
   *                    (short jump to the wall only if the wall is just
   *                    past the current edge)
   *   same level    -> walk to the edge, short gap jump (<=165px only),
   *                    otherwise drop down and come up the other side
   * Jumps are capped short-gap legs inside a walked route, with crouch
   * anticipation, an arc, and a landing. Nothing teleports. */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function freshPlat(plat) {
    if (!plat) return null;
    return platforms().find((q) => q.el === plat.el) || null;
  }
  function think(now) {
    const plats = platforms(); if (!plats.length) return;
    const visible = plats.filter((q) => q.y + q.h > scrollY && q.y < scrollY + innerHeight);
    const pool = visible.length ? visible : plats;
    let dest = pool[Math.random() * pool.length | 0];
    if (pool.length > 1 && pet.plat && dest.el === pet.plat.el && Math.random() < 0.7) {
      dest = pool[Math.random() * pool.length | 0];
    }
    const destX = dest.x + 64 + Math.random() * Math.max(10, dest.w - 128);
    pet.route = { dest, destX };
    pet.nextThink = now + 4000 + Math.random() * 4000;
    planLeg();
  }
  function legDone() {
    pet.state = 'idle'; pet.idleSince = performance.now();
    pet.legAfter = null;
    if (pet.route) pet.routeAt = performance.now() + 240; // brief pause, then next leg
    else pet.nextThink = performance.now() + 2600 + Math.random() * 3600;
  }
  function walkLeg(tx, after) {
    pet.state = 'walk'; pet.t = 0;
    pet.targetX = tx; pet.legAfter = after || null;
    pet.dir = tx >= pet.x ? 1 : -1;
    if (Math.abs(tx - pet.x) < 7) finishWalkLeg();
  }
  function finishWalkLeg() {
    const after = pet.legAfter; pet.legAfter = null;
    if (!after) { legDone(); return; }
    if (after.kind === 'drop') doDrop(after.vx);
    else if (after.kind === 'climb') startClimb(after.dest);
    else if (after.kind === 'jump') startCrouch(after);
    else legDone();
  }
  function doDrop(vx) {
    pet.state = 'fall'; pet.t = 0; pet.plat = null;
    pet.vx = vx || 0; pet.vy = 0.6;
    pet.fallFromY = pet.y;
    pet.groundY = pet.y + 320;
  }
  function startCrouch(j) {
    pet.state = 'crouch'; pet.t = 0;
    pet.pendingJump = j;
    pet.dir = j.tx >= pet.x ? 1 : -1;
  }
  function startJump() {
    const j = pet.pendingJump; pet.pendingJump = null;
    pet.state = 'jump'; pet.t = 0;
    pet.fromX = pet.x; pet.fromY = pet.y; pet.toX = j.tx; pet.toY = j.ty;
    pet.jumpAfter = j.after; pet.jumpPlat = j.plat || null;
    const dist = Math.hypot(j.tx - pet.x, j.ty - pet.y);
    pet.dur = clamp(dist / 5.2, 24, 42);
    pet.jumpH = clamp(30 + dist * 0.24, 36, 86);
    pet.plat = null;
  }
  function startClimb(dest) {
    pet.state = 'climb'; pet.t = 0;
    pet.climbPlat = dest;
    pet.fromX = pet.x; pet.fromY = pet.y; pet.toX = pet.x; pet.toY = dest.y;
    pet.dur = clamp(Math.abs(dest.y - pet.y) / 2.0, 36, 460);
    pet.dir = pet.x < dest.x + dest.w / 2 ? 1 : -1; // face the wall
    pet.plat = null;
  }
  function legFeasible(a, b) {
    if (a.el === b.el) return true;
    const overlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    if (b.y > a.y + 46) return overlap > -140;                       // drop down
    if (b.y < a.y - 46) {                                            // climb up
      if (a.y - (b.y + b.h) > 310) return false;                     // wall base too far above us
      const walls = [b.x - 16, b.x + b.w + 16];
      return walls.some((w) => w >= a.x - 175 && w <= a.x + a.w + 175);
    }
    const gap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
    return gap <= 165;                                               // short gap jump
  }
  function nextPerch(cur, dest) {
    if (cur.el === dest.el) return dest;
    const plats = platforms();
    const byEl = new Map(plats.map((q) => [q.el, q]));
    const prev = new Map([[cur.el, null]]);
    const queue = [cur];
    while (queue.length) {
      const a = queue.shift();
      if (a.el === dest.el) break;
      for (const b of plats) {
        if (!prev.has(b.el) && legFeasible(a, b)) { prev.set(b.el, a.el); queue.push(b); }
      }
    }
    if (!prev.has(dest.el)) return dest; // no stepped path: direct leg logic
    let node = dest.el;
    while (prev.get(node) && prev.get(node) !== cur.el) node = prev.get(node);
    return byEl.get(node) || dest;
  }
  function planLeg() {
    if (!pet.route) { legDone(); return; }
    const finalDest = freshPlat(pet.route.dest);
    if (!finalDest) { pet.route = null; legDone(); return; }
    pet.route.dest = finalDest;
    const cur = freshPlat(pet.plat);
    if (!cur) { pet.route = null; legDone(); return; }
    pet.plat = cur;
    const dest = nextPerch(cur, finalDest);
    const destX = dest.el === finalDest.el
      ? clamp(pet.route.destX, dest.x + 44, dest.x + dest.w - 44)
      : clamp(pet.x, dest.x + 44, dest.x + dest.w - 44);
    if (dest.el === finalDest.el) pet.route.destX = destX;
    if (cur.el === dest.el) {
      if (Math.abs(pet.x - destX) < 9) { pet.route = null; legDone(); }
      else walkLeg(destX);
      return;
    }
    const spanLo = cur.x + 36, spanHi = cur.x + cur.w - 36;
    if (dest.y > pet.y + 46) {
      // below: walk to a drop point over/near the destination, then drop
      const dropX = clamp(pet.x, dest.x + 40, dest.x + dest.w - 40);
      const walkTo = clamp(dropX, spanLo, spanHi);
      const vx = clamp((dest.x + dest.w / 2 - walkTo) * 0.0035, -1.9, 1.9);
      if (Math.abs(pet.x - walkTo) > 10) walkLeg(walkTo, { kind: 'drop', vx });
      else doDrop(vx);
      return;
    }
    if (dest.y < pet.y - 46) {
      // above: walk to its wall and climb. Prefer a wall reachable on foot.
      const walls = [dest.x - 16, dest.x + dest.w + 16];
      const walkable = walls.filter((w) => w >= spanLo - 6 && w <= spanHi + 6);
      const wallX = walkable.length
        ? walkable.sort((a, b) => Math.abs(a - pet.x) - Math.abs(b - pet.x))[0]
        : walls.sort((a, b) => Math.abs(a - pet.x) - Math.abs(b - pet.x))[0];
      if (walkable.length) {
        if (Math.abs(pet.x - wallX) > 11) walkLeg(clamp(wallX, spanLo, spanHi), { kind: 'climb', dest });
        else startClimb(dest);
      } else {
        const edgeX = clamp(wallX, spanLo, spanHi);
        const gap = Math.abs(wallX - edgeX);
        if (gap <= 175) {
          // wall just past our edge: walk there, short jump onto the wall, climb
          const jump = { kind: 'jump', tx: wallX, ty: clamp(pet.y - 16, dest.y + 30, dest.y + dest.h + 44), after: 'climb', plat: dest };
          if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, jump);
          else startCrouch(jump);
        } else {
          // too far sideways: drop to a lower perch and come up from there
          const vx = clamp((wallX - edgeX) * 0.0035, -1.9, 1.9);
          if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, { kind: 'drop', vx });
          else doDrop(vx);
        }
      }
      return;
    }
    // same level: short gap jump from the edge, else drop and re-approach
    const destCenter = dest.x + dest.w / 2;
    const edgeX = pet.x < destCenter ? spanHi : spanLo;
    const landX = pet.x < destCenter ? dest.x + 46 : dest.x + dest.w - 46;
    const gap = Math.abs(landX - edgeX);
    if (gap <= 165) {
      const jump = { kind: 'jump', tx: landX, ty: dest.y, after: 'replan', plat: dest };
      if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, jump);
      else startCrouch(jump);
    } else {
      const vx = clamp((destCenter - edgeX) * 0.0035, -1.9, 1.9);
      if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, { kind: 'drop', vx });
      else doDrop(vx);
    }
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
      pet.route = null; pet.legAfter = null; casting = null;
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
      pet.state = 'fall'; pet.vy = 1; pet.vx *= 0.6; pet.fallFromY = pet.y - 30; setMood('surprised', 800);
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
      if (casting && casting.phase === 'shade') { pet.lidA = Math.max(pet.lidA, 0.42); pet.lidB = Math.max(pet.lidB, 0.42); }

      if (!startled && pet.state === 'idle' && pet.route && now > pet.routeAt) planLeg();
      else if (!startled && now > pet.nextThink && pet.state === 'idle' && !pet.route) think(now);
      if (now > pet.castAt && pet.state === 'idle' && !pet.route && !pet.drag) {
        const ids = Object.keys(SKILLS);
        castSkill(ids[Math.random() * ids.length | 0]);
        pet.castAt = now + 15000 + Math.random() * 9000;
      }
      if (pet.state === 'idle' && now > pet.sleepAt && now - lastMouseT > 20000) {
        setMood('sleepy', 6000); pet.sleepAt = now + 60000; say('z z', 2200);
      }
      pet.t += dt;
      if (pet.state === 'walk' && !startled) {
        pet.gait += 0.17 * dt;                        // rocking chameleon gait
        const sp = 2.05 + Math.max(0, Math.sin(pet.gait * 2)) * 0.85;
        pet.x += pet.dir * sp * dt; pet.vx = pet.dir * sp;
        if (pet.plat) { pet.y = pet.plat.y; pet.groundY = pet.plat.y; }
        if ((pet.dir > 0 && pet.x >= pet.targetX) || (pet.dir < 0 && pet.x <= pet.targetX)) {
          pet.x = pet.targetX;
          finishWalkLeg();
        }
      } else if (pet.state === 'crouch') {
        if (pet.t > 13) startJump();
      } else if (pet.state === 'jump') {
        const kk = Math.min(1, pet.t / pet.dur);
        const e = kk < 0.5 ? 2 * kk * kk : 1 - Math.pow(-2 * kk + 2, 2) / 2;
        pet.x = pet.fromX + (pet.toX - pet.fromX) * e;
        pet.y = pet.fromY + (pet.toY - pet.fromY) * kk - Math.sin(kk * Math.PI) * (pet.jumpH || 60);
        if (kk >= 1) {
          pet.groundY = pet.y;
          if (pet.jumpAfter === 'climb' && pet.jumpPlat) {
            spawn(pet.x, pet.y - 8, 'leafB', 5, 1.3, ['#58b368', '#8fd07a'], 1.5);
            startClimb(freshPlat(pet.jumpPlat) || pet.jumpPlat);
          } else {
            pet.plat = freshPlat(pet.jumpPlat) || pet.jumpPlat;
            land(1); legDone();
          }
          pet.jumpAfter = null; pet.jumpPlat = null;
        }
      } else if (pet.state === 'fall') {
        pet.vy = Math.min(13, pet.vy + 0.62 * dt);
        if (pet.route) { // drift honestly toward the destination while dropping
          const dc = pet.route.dest.x + pet.route.dest.w / 2;
          pet.vx += clamp((dc - pet.x) * 0.0006, -0.03, 0.03) * dt;
          pet.vx = clamp(pet.vx, -2.6, 2.6);
        }
        const prevY = pet.y;
        pet.x += pet.vx * dt; pet.y += pet.vy * dt;
        pet.x = clamp(pet.x, 40, document.documentElement.scrollWidth - 40);
        const plats = platforms().filter((q) => pet.x > q.x - 12 && pet.x < q.x + q.w + 12
          && q.y > (pet.fallFromY == null ? -1e9 : pet.fallFromY + 6));
        plats.sort((a, b) => a.y - b.y);
        const ground = plats.find((q) => prevY <= q.y + 2 && pet.y >= q.y);
        if (ground) {
          pet.y = ground.y; pet.plat = ground; pet.groundY = pet.y; pet.vx = 0; pet.vy = 0;
          land(1.1); setMood('happy', 900); legDone();
        } else if (pet.y > document.documentElement.scrollHeight + 240) {
          // safety net only (footer spans the page, so this should not fire):
          // fall onto the lowest element rather than teleporting to the top
          const all = platforms().sort((a, b) => b.y - a.y);
          if (all.length) { pet.plat = all[0]; pet.x = clamp(pet.x, all[0].x + 50, all[0].x + all[0].w - 50); pet.y = all[0].y; pet.groundY = pet.y; pet.route = null; legDone(); adoptColor(); }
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
        pet.gait += 0.15 * dt;                        // deliberate grip-by-grip climb
        pet.x = pet.toX;
        pet.y = pet.fromY + (pet.toY - pet.fromY) * kk + Math.sin(pet.gait * 2) * 1.1;
        if (kk >= 1) {
          const dest = freshPlat(pet.climbPlat) || pet.climbPlat;
          pet.plat = dest; pet.y = dest.y; pet.groundY = dest.y;
          land(0.5);
          // step onto the top on foot — no snap
          const destX = pet.route ? pet.route.destX : dest.x + dest.w / 2;
          walkLeg(clamp(destX, dest.x + 44, dest.x + dest.w - 44));
        }
      } else if (pet.state === 'cast' && casting) {
        casting.t += dt;
        if (casting.phase === 'aim' && casting.t > 16) { casting.phase = 'extend'; casting.t = 0; }
        else if (casting.phase === 'extend' && casting.t >= 5) {
          casting.t = 0;
          if (casting.id === 'swing') {
            // tongue bites the anchor; the element tugs, body leaves the perch
            casting.phase = 'swing';
            const a = casting.anchor;
            casting.R = Math.max(120, Math.hypot(pet.x - a.x, (pet.y - 42) - a.y));
            casting.th0 = Math.atan2(pet.x - a.x, (pet.y - 42) - a.y);
            if (Math.abs(casting.th0) < 0.42) casting.th0 = (casting.th0 < 0 ? -1 : 1) * 0.42;
            hitStop = 3;
            spawn(a.x, a.y, 'leaf', 8, 2.2, ['#58b368', '#8fd07a', '#3e8e4f'], 2.2);
            addStain(a.x, a.y + 8, 36, rgbCss(mix(pet.color, [255, 255, 255], 0.3)), 0.24);
            const el = casting.target.el;
            el.style.transition = 'transform .25s ease-out';
            el.style.transform = 'translateY(4px)';
            casting.tugEl = el;
            setMood('happy', 2400);
          } else { casting.phase = 'hold'; tongueHit(); }
        }
        else if (casting.phase === 'swing') {
          const DUR = 118, kk = Math.min(1, casting.t / DUR);
          const th = casting.th0 * Math.cos(kk * Math.PI);       // pendulum: slow at both ends
          const a = casting.anchor;
          const prevX = pet.x, prevY = pet.y;
          pet.x = a.x + Math.sin(th) * casting.R;
          pet.y = a.y + Math.cos(th) * casting.R + 42;
          pet.vx = (pet.x - prevX) / Math.max(dt, 0.01);
          pet.vy = (pet.y - prevY) / Math.max(dt, 0.01);
          pet.dir = pet.vx >= 0 ? 1 : -1;
          if (kk >= 1) {
            if (casting.tugEl) { casting.tugEl.style.transform = ''; setTimeout(() => { casting && (casting.tugEl.style.transition = ''); }, 260); }
            spawn(a.x, a.y, 'leafB', 7, 1.8, ['#58b368', '#8fd07a'], 1.6);
            casting = null; pet.state = 'fall'; pet.vx *= 1.15; pet.vy = Math.min(pet.vy, 2); pet.fallFromY = pet.y - 30;
            const below = platforms().filter((q) => pet.x > q.x - 12 && pet.x < q.x + q.w + 12 && q.y >= pet.y - 6)
              .sort((p1, p2) => p1.y - p2.y)[0];
            pet.groundY = below ? below.y : pet.y + 220;
            say('♪', 800);
          }
        }
        else if (casting.phase === 'hold' && casting.t > 7) { casting.phase = 'retract'; casting.t = 0; }
        else if (casting.phase === 'retract' && casting.t >= 9) {
          if (casting.id === 'shade') {
            casting.phase = 'shade'; casting.t = 0; setMood('happy', 3200);
            addStain(pet.x, pet.y + 4, 66, 'rgba(38,50,56,0.55)', 0.16); // shade patch on the element
          } else endCast();
        }
        else if (casting.phase === 'shade') {
          if ((casting.t | 0) % 34 === 0) spawn(pet.x + (Math.random() * 90 - 45), pet.y - 118, 'leafB', 1, 0.5, ['#58b368', '#8fd07a'], 0.2);
          if (casting.t > 185) {
            // toss the leaf away; it flutters down and fades
            particles.push({ x: pet.x, y: pet.y - 122, vx: pet.dir * 2.4, vy: -2.6, stamp: STAMPS.leaf,
              color: '#58b368', size: 11, rot: 0.4, vr: 0.05, life: 1.6, decay: 0.008, grav: 0.05, flutter: true });
            endCast();
          }
        }
        else if (casting.phase === 'flash' && casting.t > 96) endCast();
        else if (casting.phase === 'ripple' && casting.t > 118) endCast();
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
    const climbing = pet.state === 'climb';
    const rippling = casting && casting.phase === 'ripple';
    const shading = casting && casting.phase === 'shade';
    const swinging = casting && casting.phase === 'swing';
    sg.clearRect(0, 0, GW, GH);
    drawCham(sg, P, {
      ripple: rippling ? (casting.t % 59) / 59 : null,
      ripplePal: rippling ? palette(hslRgb(rgbHsl(pet.color)[0] + 150, 0.72, 0.52), 0) : null,
      sit: shading,
      t: now, gait: pet.gait, walking: walking || climbing,
      bob: reduced ? 0 : pet.state === 'idle' ? Math.sin(now / 520) * 0.55
        : walking ? Math.abs(Math.sin(pet.gait)) * -0.9
        : pet.state === 'crouch' ? 1.7 : 0,
      rock: walking ? Math.sin(pet.gait) * 1.0
        : pet.state === 'idle' ? Math.sin(now / 1500) * 0.35 : 0,
      tailCurl: pet.mood === 'sleepy' ? 1 : pet.state === 'jump' ? 0.22
        : pet.state === 'drag' || pet.state === 'fall' ? 0.92
        : climbing ? 0.88 + Math.sin(now / 800) * 0.08
        : walking ? 0.62 + Math.sin(pet.gait * 0.5) * 0.14
        : pet.state === 'cast' ? 0.85
        : 0.72 + Math.sin(now / 1350) * 0.17,
      eyeA: pet.eyeA, eyeB: pet.eyeB, lidA: pet.lidA, lidB: pet.lidB,
      flash: flashing, aim: pet.state === 'cast',
      mouthOpen: !!(casting && ['extend', 'hold', 'retract', 'swing', 'shade'].includes(casting.phase)),
      climb: climbing, dangle: pet.state === 'drag' || pet.state === 'fall' || swinging,
    });
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(sy));
    if (climbing) ctx.rotate(pet.dir * -1.18);        // body up the wall
    else if (walking && !reduced) ctx.rotate(Math.sin(pet.gait) * 0.035);
    else if (pet.state === 'jump') ctx.rotate(pet.dir * -0.10);
    else if (swinging) ctx.rotate(Math.max(-0.5, Math.min(0.5, pet.vx * 0.045)));
    ctx.scale(pet.dir, 1);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sprite, -W / 2, -H, W, H);
    ctx.restore();

    /* ----- leaf-shade canopy: a real leaf held overhead by the tongue ----- */
    if (shading) {
      const swayA = Math.sin(now / 640) * 0.06 + pet.dir * -0.1;
      const cxp = sx + pet.dir * 30, cyp = sy - H - 6 + Math.sin(now / 520) * 2;
      // shade pool on the element below
      ctx.fillStyle = 'rgba(38,50,56,0.13)';
      ctx.fillRect(sx - 66, sy - 4, 132, 5); ctx.fillRect(sx - 48, sy - 8, 96, 4);
      ctx.save(); ctx.translate(cxp, cyp); ctx.rotate(swayA);
      const LW = 196, LH = 58;
      for (let ry = 0; ry < LH; ry += 3) {
        const v = ry / LH, half = Math.sin(Math.min(1, v * 1.15) * Math.PI) * LW / 2 * (1 - v * 0.25);
        for (let rx = -half; rx < half; rx += 3) {
          const edge = Math.abs(rx) > half - 7 || ry < 4 || ry > LH - 7;
          const vein = Math.abs(rx) < 3 || (Math.abs(Math.abs(rx) - (LH - ry) * 1.5) < 3 && ry > 8);
          ctx.fillStyle = edge ? '#2f7a44' : vein ? '#8fd07a'
            : ((rx / 3 + ry / 3) | 0) % 2 ? '#58b368' : '#4da65e';
          if (hash2(rx | 0, ry | 0) < 6) ctx.fillStyle = '#3e8e4f';
          ctx.fillRect(rx, ry - LH / 2, 3, 3);
        }
      }
      ctx.fillStyle = '#2f7a44'; ctx.fillRect(-2, LH / 2 - 2, 5, 16); // stem
      ctx.restore();
      // tongue holds the stem
      const m = mouthPos();
      const stemX = cxp, stemY = cyp + LH / 2 + 12;
      const n = 16;
      for (let i = 0; i <= n; i++) {
        const kk = i / n;
        const x = m.x - scrollX + (stemX - (m.x - scrollX)) * kk;
        const y = m.y - scrollY + (stemY - (m.y - scrollY)) * kk + Math.sin(kk * Math.PI) * 7;
        const w = 7 - kk * 2.4;
        ctx.fillStyle = TONGUE; ctx.fillRect(x - w / 2, y - w / 2, w, w * 0.8);
        ctx.fillStyle = TONGUE_D; ctx.fillRect(x - w / 2, y + w * 0.14, w, 2);
      }
    }
    /* ----- tongue: the skill itself ----- */
    if (casting && ['extend', 'hold', 'retract', 'swing'].includes(casting.phase)) {
      const m = mouthPos();
      let k = 1;
      if (casting.phase === 'extend') k = easeOut(Math.min(1, casting.t / 5));
      else if (casting.phase === 'retract') k = 1 - easeOut(Math.min(1, casting.t / 9));
      const sag = casting.phase === 'swing' ? -2 : -14;
      const tipX = m.x + (casting.tx - m.x) * k;
      const tipY = m.y + (casting.ty - m.y) * k + Math.sin(k * Math.PI) * sag * k;
      // tapered pixel tongue with a sticky bulb tip
      const n = Math.max(4, Math.round(Math.hypot(tipX - m.x, tipY - m.y) / 3));
      for (let i = 0; i <= n; i++) {
        const kk = i / n;
        const x = m.x + (tipX - m.x) * kk - scrollX;
        const y = m.y + (tipY - m.y) * kk + Math.sin(kk * Math.PI) * sag * k - scrollY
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
          color: casting.grabbed.kind === 'leaf' ? '#58b368' : '#ffb020', size: casting.grabbed.big ? 11 : 6,
          rot: Math.sin(now / 90) * 0.4, life: 1 });
      }
    }

    if (now < bubbleUntil) {
      bubble.style.left = Math.max(8, Math.min(innerWidth - 150, sx - 40)) + 'px';
      bubble.style.top = Math.max(8, sy - H - 40) + 'px';
    } else bubble.style.opacity = 0;
  }
  requestAnimationFrame(frame);

  window.__pixelPet = { pet, castSkill, platforms, SKILLS, adoptColor, sampleElementColor, setMood, planLeg, think };
})();


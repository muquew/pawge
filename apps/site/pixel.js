/**
 * Pawge pixel prototype — a chameleon, drawn entirely in code.
 * No image assets. Signature spiral tail, casque crest, independently
 * rotating turret eyes, zygodactyl gripping feet, dorsal spines.
 * Core mechanic: skin color shifts to match the element it stands on.
 * Six skills, six verbs, only one tongue: tongue grab, camouflage show,
 * tail-wrap hang, turret-eye search, leaf shade, skin shed.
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
  // 88x56 authored grid at 2x: room for an arched back, sagging belly,
  // tapered hip, casque/snout planes and a big open spiral tail.
  const GW = 88, GH = 56, SCALE = 2;
  const W = GW * SCALE, H = GH * SCALE; // 176 x 112 px pet
  /* ---------- gait: distance-driven, feet plant ----------
   * One gait cycle covers STRIDE world px; phase advances only from
   * actual body travel, so a planted foot's world position is constant
   * (no skating). Duty factor 0.62: deliberate chameleon walk, three
   * feet down most of the time. Swing foot lifts, holds, places ahead;
   * stance foot travels backward relative to the body at ground speed. */
  const STRIDE = 46, DUTY = 0.62;
  const REACH = STRIDE * DUTY / 2 / SCALE; // foot travel ±, grid units
  function gaitStep(u) {
    u = ((u % 1) + 1) % 1;
    if (u < DUTY) return { rel: REACH * (1 - 2 * u / DUTY), lift: 0, planted: true };
    const v = (u - DUTY) / (1 - DUTY);
    const e = v * v * (3 - 2 * v);                       // ease out, hold, place
    const lift = Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.06)), 0.72) * 4.6;
    return { rel: -REACH + 2 * REACH * e, lift, planted: false };
  }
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
    const waveX = pose.ripple == null ? -999 : -10 + pose.ripple * 108;
    const toneAt = (x, ti) => {
      ti = Math.max(0, Math.min(5, ti));
      if (ripplePal) {
        const d = Math.abs(x - waveX);
        if (d < 21 && (d < 15 || ((x | 0) + (ti & 1)) % 2 === 0)) return ripplePal.tones[ti];
      }
      return tones[ti];
    };
    // camo show: pattern phase flips bars/stripe visibility as wave passes
    const patK = pose.pattern == null ? 0 : pose.pattern;

    /* ----- spiral tail: long tapered base sweeping into a big open coil ----- */
    if (!pose.tailHide) {
      const curl = pose.tailCurl == null ? 0.75 : pose.tailCurl;
      const sway = Math.sin(pose.t / 760) * 1.2 + (pose.tailSway || 0);
      const tailPts = [];
      for (let i = 0; i <= 12; i++) {
        const k = i / 12;
        // from hip (27,33) curving down-left, thinning as it goes
        tailPts.push([27 - k * 13.5, 33 + by + Math.sin(k * 1.9) * 5.2 + k * 5.4 + sway * k]);
      }
      const tcx = 12.6 + sway * 0.5, tcy = 43.4 + by;
      const turns = 1.05 + curl * 1.05, r0 = 11.6 - curl * 1.6;
      for (let i = 1; i <= 46; i++) {
        const k = i / 46, a = -Math.PI * 0.46 + k * turns * Math.PI * 2;
        const r = r0 * (1 - k * 0.8);
        tailPts.push([tcx + Math.cos(a) * r, tcy + Math.sin(a) * r * 0.92]);
      }
      tailPts.forEach((p, i) => { const w = Math.max(2.4, 6.7 - i * 0.088); px(p[0] - w / 2, p[1] - w / 2 + 1, w, w, P.outline); });
      tailPts.forEach((p, i) => {
        const w = Math.max(1.8, 5.9 - i * 0.082);
        const band = (i % 10 === 4 || i % 10 === 5);
        px(p[0] - w / 2, p[1] - w / 2, w, w, band ? P.bar : toneAt(p[0], 2));
        if (w > 3.6) { px(p[0] - w / 2, p[1] - w / 2, w, 1.5, toneAt(p[0], 1)); px(p[0] - w / 2, p[1] + w / 2 - 1.3, w, 1.3, toneAt(p[0], 4)); }
        if (i % 3 === 1 && w > 3.2) px(p[0] - 0.6, p[1] - 0.6, 1.4, 1.4, band ? P.barDeep : toneAt(p[0], 3));
        if (i % 4 === 2 && w > 4.4) px(p[0] + w / 4, p[1] - w / 4, 1.3, 1.3, P.spot);
      });
    }

    /* ----- legs UNDER the body: distance-driven gait, feet plant -----
     * Diagonal pairs (near-front + far-hind, far-front + near-hind) with
     * a small lateral-sequence offset so paired feet never lift together.
     * gaitBlend ramps foot targets in/out so starts and stops settle
     * instead of snapping between idle and stride poses. */
    const gait = pose.gait || 0;             // cycles, advanced by travel
    const blend = pose.gaitBlend == null ? (pose.walking ? 1 : 0) : pose.gaitBlend;
    const foot = (hipX, hipY, phaseOff, far, front) => {
      const step = gaitStep(gait + phaseOff);
      const idleStep = (!pose.dangle && !pose.sit && !pose.hang)
        ? Math.pow(Math.max(0, Math.sin(pose.t / 1050 + phaseOff * 6.1 + (far ? 1.7 : 0))), 10) : 0;
      const hangSway = pose.hang ? Math.sin(pose.t / 340 + phaseOff * 6.28) * 3.2 : 0;
      // climb: same cycle, travel axis runs up the wall; lift pulls the
      // foot off the wall surface, planted feet grip (no slide)
      const rel = step.rel * (pose.climb ? 0.92 : 1);
      const lift = step.lift * (pose.climb ? 0.8 : 1);
      const gaitFx = hipX + rel + (far ? -1.6 : 0.8);
      const gaitFy = (far ? 51.1 : 52.4) - lift;
      const idleFx = hipX + idleStep * 1.8 + hangSway + (pose.climb ? (far ? -2.4 : 2.4) : 0) + (pose.sit ? 2.5 : 0);
      const idleFy = 52.4 - idleStep * 2.6
        + (pose.dangle || pose.hang ? 2.6 + Math.sin(pose.t / 300 + phaseOff * 6.28) * 1.9 : 0)
        - (pose.sit ? 1.2 : 0);
      const fx = idleFx + (gaitFx - idleFx) * blend;
      const fy = idleFy + (gaitFy - idleFy) * blend;
      const hy = hipY + by + (pose.sit ? 2.4 : 0);
      // knee bows outward (front knee forward, hind knee back); it rises
      // and folds as the foot lifts, straightens over a planted foot
      const bow = (3.0 + lift * blend * 0.85) * (front ? 1 : -1);
      const kx = (hipX + fx) / 2 + bow;
      const ky = hy + (fy - hy) * 0.46 - lift * blend * 0.42;
      const ti = far ? 4 : 2, tiD = far ? 5 : 4;
      seg(hipX, hy + 1, kx, ky + 1, 8.2, P.outline); seg(kx, ky + 1, fx, fy - 0.4, 5.6, P.outline);
      seg(hipX, hy, kx, ky, 6.2, toneAt(hipX, ti)); disc(hipX, hy + 0.6, 3.2, toneAt(hipX, ti));
      seg(hipX - 0.6, hy - 2, kx - 0.6, ky - 2, 2.4, toneAt(hipX, ti - 1));
      seg(hipX + 0.8, hy + 2.6, kx + 0.8, ky + 2.6, 2.2, toneAt(hipX, tiD));
      for (let i = 1; i <= 3; i++) {
        const tx = hipX + (kx - hipX) * i / 4, ty = hy + (ky - hy) * i / 4;
        px(tx - 1.8, ty - 0.6, 3.6, 1.2, toneAt(tx, tiD));
        if (!far) px(tx - 0.6, ty - 2.4, 1.3, 1.3, P.spot);
      }
      seg(kx, ky, fx, fy - 1.2, 4.6, toneAt(kx, ti)); disc(kx, ky, 2.5, toneAt(kx, ti));
      seg(kx - 0.9, ky, fx - 0.9, fy - 1.6, 1.7, toneAt(kx, ti - 1));
      if (!far) px(kx - 2.2, ky - 2.6, 3.8, 1.5, toneAt(kx, 0));
      // zygodactyl opposing toe groups + claw tips; toes splay flat when
      // planted, curl under while the foot swings through the air
      const cd = toneAt(fx, tiD);
      const curl = step.planted ? 0 : Math.min(1, lift / 3.2) * blend;
      const toeY = fy + curl * 1.1, toeIn = curl * 1.5;
      px(fx - 4.6 + toeIn, toeY, 4.2 - toeIn, 2.4, cd); px(fx + 0.9, toeY, 4.4 - toeIn, 2.4, cd);
      px(fx - 5.4 + toeIn, toeY + 1.8 - curl, 2.4, 1.9, cd); px(fx + 4.2 - toeIn, toeY + 1.8 - curl, 2.4, 1.9, cd);
      px(fx - 6.1 + toeIn * 1.4, toeY + 3.2 - curl * 1.6, 1.5, 1.5, P.outline);
      px(fx + 5.7 - toeIn * 1.4, toeY + 3.2 - curl * 1.6, 1.5, 1.5, P.outline);
      px(fx - 4.2 + toeIn, toeY, 3.6 - toeIn, 1.1, toneAt(fx, ti - 1));
      px(fx + 1.3, toeY, 3.8 - toeIn, 1.1, toneAt(fx, ti - 1));
    };
    foot(56.5, 37.5, 0.50, true, true);    // far front  (diagonal B)
    foot(31.5, 36.5, 0.10, true, false);   // far hind   (diagonal A, offset)

    /* ----- body + head: arched back, sagging belly, tapered hip,
           casque peak / eye turret / snout wedge as distinct planes ----- */
    const aimDip = pose.aim ? 1.1 : 0;
    const sitDrop = pose.sit ? 2.6 : 0;
    const puff = pose.puff || 0; // camo display: throat/body inflates
    const outline = [
      [23.5, 33], [21.5, 26], [24, 19.5],            // tapered rear, diagonal rump
      [30, 14.5], [38, 11.2], [46, 10.2],            // back rising to its arch peak
      [53, 11.6], [57, 15.2],                        // shoulder falls into neck notch
      [58.5, 7], [62, 1.6], [66.5, 2.8], [69.5, 8],  // casque: tall swept-back helmet
      [73.5, 12], [79, 15.2], [84, 18.6],            // forehead plane -> snout wedge
      [85.6, 21.4], [81, 24.8], [75.5, 26.4],        // nose tip, mouth, recessed chin
      [71, 32.5], [64, 38.2],                        // throat pouch swelling to chest
      [55, 41.6], [45, 42.6],                        // belly sag (deepest mid-body)
      [36, 40.4], [28.5, 36.8],                      // belly tucks up to the hip
    ].map(([x, y]) => {
      const headK = x > 56 ? 1 : x > 46 ? 0.5 : 0.22;
      const puffY = puff * (y > 26 ? 2.2 : -1.4) * (x > 30 && x < 72 ? 1 : 0.3);
      return [x + lean * headK + (pose.aim && x > 62 ? 1.3 : 0),
              y + by + sitDrop + puffY + (x > 70 ? aimDip : 0)];
    });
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
    for (let y = 1; y <= 48; y++) {
      const s = rowSpan(y + 0.5); spans[y] = s;
      if (s) for (let x = Math.ceil(s[0]); x <= s[1]; x++) {
        if (colTop[x] == null) colTop[x] = y;
        colBot[x] = y;
      }
    }
    const bars = [33, 43.5, 54];
    for (let y = 1; y <= 48; y++) {
      const span = spans[y]; if (!span) continue;
      const [x0, x1] = span;
      for (let x = Math.floor(x0); x <= x1; x++) {
        const top = colTop[x] == null ? y : colTop[x], bot = colBot[x] == null ? y : colBot[x];
        if (x <= x0 + 0.7 || x >= x1 - 1.3 || y <= top + 0.4 || y >= bot - 0.4) { px(x, y, 1, 1, P.outline); continue; }
        const depth = Math.max(1, bot - top);
        const t = (y - top) / depth;               // shade by local depth, follows taper
        let ti = Math.round(t * 4.4 + (((x + y) % 2) ? 0.22 : -0.22));
        if (y === top + 1 && x < 58) ti = Math.min(ti, 1);
        if (y >= bot - 2) ti = Math.max(ti, 4);
        // head planes: casque facet (dark rear / lit front), snout top facet lit
        if (x >= 58 && y <= 14) ti += (x < 65 - (y - 3) * 0.35) ? 1 : -1;
        if (x >= 72 && y <= 20 && y < top + 4) ti -= 1;
        if (x >= 66 && x < 76 && y >= 22) ti += 1;  // jaw shade plane
        // overlapping scale rows
        if (y >= 13 && y <= 38 && x < 62) {
          const row = (y / 4) | 0, u = (x + (row % 2) * 2.5) % 5, v = y % 4;
          if (v === 3 && u > 0.4 && u < 4.4) ti += 1;
          else if (v === 0 && u > 1.6 && u < 3.2 && hash2(x, y) < 55) ti -= 1;
        }
        if (x >= 58 && y <= 16 && ((x + y * 2) % 7 === 0)) ti += 1;
        if (x >= 58 && y <= 9 && hash2(x, y) < 22) ti -= 1;
        const hs = hash2(x * 3, y * 3);
        if (hs < 3) ti -= 1; else if (hs > 97) ti += 1;
        let c = toneAt(x, ti);
        // flank barring: slanted, following the taper; pattern phase can
        // swap bars for spots mid-camo-show
        if (y >= 15 && y <= 38 && x < 60) {
          for (const bx of bars) {
            const slant = (y - 26) * 0.16;
            const half = 2.5 - Math.abs(y - 26) * 0.05;
            const d = Math.abs(x - (bx + slant));
            if (patK > 0.5) {
              const sd = ((x - bx) / 3.4) ** 2 + ((y - 22) / 3.2) ** 2;
              const sd2 = ((x - bx - 2) / 2.6) ** 2 + ((y - 31) / 2.6) ** 2;
              if (sd < 1 || sd2 < 1) c = P.bar;
            } else if (d < half) c = d > half - 1.2 ? P.barDeep : P.bar;
            const sd = ((x - bx - slant) / 1.8) ** 2 + ((y - 26) / 2.8) ** 2;
            if (sd < 1) c = P.spot;
          }
        }
        // pale lateral stripe along the flank curve + dot row
        if (x >= 24 && x <= 58) {
          const sy = 27 + Math.round(Math.sin((x - 24) / 34 * Math.PI) * 1.6);
          if (y === sy && x % 10 !== 9) c = P.stripe;
          if (y === sy + 2 && x % 6 === 2) c = P.stripe;
        }
        // belly plates: pale segmented underside following the sag
        if (x < 62 && y >= bot - 5 && y > 32 && !(y === bot - 5 && (x % 2 === 0))) {
          c = (y % 3 === 0 || x % 5 === 0) ? P.bellyShade : P.belly;
          if (y >= bot - 2) c = P.bellyShade;
        }
        if (x >= 64 && x <= 73 && y >= 27 && y <= 34 && ((x - y) % 5 === 0)) c = P.bar;
        px(x, y, 1, 1, c);
      }
    }
    // dorsal crest: serrated triangles riding the arch, tallest at the peak
    for (let i = 0; i < 11; i++) {
      const x = 24.5 + i * 3.2, topY = (colTop[Math.round(x)] == null ? 14 : colTop[Math.round(x)]);
      const hgt = 1.8 + Math.sin(i / 10 * Math.PI) * 1.7 + (pose.flash ? 1.1 : 0)
        + Math.sin(pose.t / 720 + i * 0.9) * 0.28;
      for (let r = 0; r < hgt; r++) {
        const w = Math.max(1.1, 3.6 - r * 1.1);
        px(x + (3.6 - w) / 2 - r * 0.35, topY - 1 - r, w, 1, r > hgt - 1.5 ? P.outline : P.crest);
      }
      px(x + 0.4, topY - 1, 1, Math.max(1, hgt - 1.3), toneAt(x, 1));
    }
    // gular (throat) crest serration
    const fan = pose.flash ? 4.6 : 2.8;
    for (let i = 0; i < 7; i++) {
      const x = 63.5 + i * 1.9 + lean, botY = (colBot[Math.round(x)] == null ? 34 : colBot[Math.round(x)]);
      const hgt = fan - Math.abs(i - 3) * 0.45;
      px(x, botY, 1.5, hgt, P.crest); px(x, botY + hgt - 1, 1.5, 1, P.outline);
    }
    // mouth line, jaw shade, nostril
    const mx = 84.2 + lean + (pose.aim ? 1.3 : 0), my = 23.6 + by + sitDrop + aimDip;
    for (let i = 0; i < 9; i++) px(mx - i, my - Math.sin(i / 9 * Math.PI) * 1.0, 1.2, 1.2, P.outline);
    px(mx - 8.5, my + 1.8, 7.5, 1, toneAt(mx - 4, 4));
    if (pose.mouthOpen) { px(mx - 6.4, my + 1, 6.6, 3.2, '#7c2d3e'); px(mx - 1.6, my + 2.2, 2.4, 1.9, TONGUE); px(mx - 6.4, my + 3.6, 6.6, 1, P.outline); }
    px(mx - 2.6, my - 4.2, 1.6, 1.6, P.outline);
    px(mx - 9.6, my - 5, 1.4, 1.4, P.spot); px(mx - 11.6, my - 3, 1.4, 1.4, P.spot);
    // neck crease separates head from torso; jaw plane line under the eye
    for (let i = 0; i < 12; i++) px(57.6 + Math.sin(i / 11 * Math.PI) * 1.6 + lean * 0.5, 15 + i * 1.55 + by + sitDrop, 1.3, 1.5, toneAt(58, 5));
    for (let i = 0; i < 8; i++) px(66 + i * 1.5 + lean, 24.6 - Math.sin(i / 7 * Math.PI) * 1.2 + by + sitDrop, 1.5, 1.2, toneAt(70, 4));

    /* ----- turret eyes: big scaled cones, amber iris, roaming pupils ----- */
    const eye = (ex, ey, r, look, lid, far) => {
      disc(ex, ey + 0.9, r + 1.2, P.outline);
      disc(ex, ey, r + 0.8, toneAt(ex, far ? 4 : 3));
      for (let a = 0; a < Math.PI * 2; a += 0.3) {
        const rx = ex + Math.cos(a) * (r - 0.4), ry = ey + Math.sin(a) * (r - 0.4);
        px(rx, ry, 1.6, 1.6, ((a * 3) | 0) % 2 ? toneAt(ex, far ? 3 : 2) : toneAt(ex, far ? 5 : 4));
      }
      disc(ex - r * 0.28, ey - r * 0.34, r * 0.74, toneAt(ex, far ? 2 : 1));
      disc(ex - r * 0.4, ey - r * 0.5, r * 0.4, toneAt(ex, far ? 1 : 0));
      if (lid > 0.55) {
        px(ex - r * 0.85, ey - 0.4, r * 1.7, 1.7, P.outline);
        px(ex - r * 0.85, ey - 2, r * 1.7, 1.3, toneAt(ex, 3));
      } else {
        const pxp = ex + look.x * r * 0.52, pyp = ey + look.y * r * 0.52;
        disc(pxp, pyp, Math.max(2.3, r * 0.58), P.outline);
        disc(pxp, pyp, Math.max(2.0, r * 0.5), '#d99a35');
        disc(pxp, pyp, Math.max(1.3, r * 0.32), '#1c1408');
        px(pxp - 1.2, pyp - 1.6, 1.6, 1.6, '#fff8e6');
        px(pxp + 0.8, pyp + 1, 1.1, 1.1, 'rgba(255,248,230,0.75)');
        if (lid > 0.08) px(ex - r, ey - r, r * 2, lid * r * 1.5, toneAt(ex, far ? 4 : 2));
      }
    };
    eye(59.5 + lean * 0.6, 9.8 + by + sitDrop, 2.7, pose.eyeB, pose.lidB, true);   // far turret over casque
    eye(68.5 + lean, 14.6 + by + sitDrop + aimDip * 0.6, 6.8, pose.eyeA, pose.lidA, false);
    for (let i = 0; i < 7; i++) px(64.5 + i * 1.6 + lean, 7.8 - Math.sin(i / 6 * Math.PI) * 1.4 + by + sitDrop, 1.7, 1.3, toneAt(68, 0));

    /* ----- near legs over body (front leg raises to hold the leaf) ----- */
    if (pose.armUp) {
      const sx2 = 59 + lean, sy2 = 36 + by + sitDrop;
      const hx = 66 + lean, hy2 = 16 + by + Math.sin(pose.t / 520) * 0.8;
      seg(sx2, sy2 + 1, hx, hy2 + 1, 6.4, P.outline);
      seg(sx2, sy2, hx, hy2, 5.2, toneAt(sx2, 2));
      seg(sx2 - 1, sy2 - 1, hx - 1, hy2, 1.8, toneAt(sx2, 1));
      px(hx - 3.4, hy2 - 1.6, 3.4, 2.6, toneAt(hx, 4));   // gripping toes on the stem
      px(hx + 0.6, hy2 - 1.6, 3.4, 2.6, toneAt(hx, 4));
      px(hx - 1, hy2 - 3, 2.2, 1.8, toneAt(hx, 3));
    } else foot(59.5, 38.5, 0, false, true);      // near front (diagonal A)
    foot(34.5, 37.5, 0.60, false, false);  // near hind  (diagonal B, offset)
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
    gait: 0, gaitBlend: 0, walkV: 0, turnT: 0, turnTo: null,
    fromX: 0, fromY: 0, toX: 0, toY: 0, dur: 0, climbPlat: null,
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

  /* ---------- skills: six distinct verbs, only ONE tongue ----------
   * 舌弹抓取 Tongue Grab   — tongue fires, grabs a prize off an element
   * 变色伪装秀 Camo Show   — hue wave + pattern flip across the skin,
   *                          tint ripple into the element, ends recolored
   * 尾巴卷握 Tail Wrap     — tail coils around an element corner, the
   *                          whole body hangs and swings from it
   * 眼塔搜索 Turret Search — turret eyes scan opposite ways, spotlight
   *                          cone sweeps the page and locks onto a spot
   * 叶伞遮阳 Leaf Shade    — front foot holds a leaf overhead, shade
   *                          pool spreads on the element below
   * 蜕皮闪鳞 Skin Shed     — a shimmering shed skin peels off, drifts
   *                          away and dissolves into scale flakes     */
  const SKILLS = {
    grab:     { name: '舌弹抓取 Tongue Grab!' },
    camo:     { name: '变色伪装秀 Camouflage Show!' },
    tailwrap: { name: '尾巴卷握 Tail Wrap!' },
    search:   { name: '眼塔搜索 Turret Search!' },
    shade:    { name: '叶伞遮阳 Leaf Shade!' },
    shed:     { name: '蜕皮闪鳞 Skin Shed!' },
  };
  let casting = null; // {id, target, tx, ty, phase, t, grabbed, anchor, ...}
  function mouthPos() { return { x: pet.x + pet.dir * 78, y: pet.y - 66 }; }
  function eyePos() { return { x: pet.x + pet.dir * 52, y: pet.y - 80 }; }
  function rearPos() { return { x: pet.x - pet.dir * 62, y: pet.y - 44 }; }
  function visiblePlats() {
    return platforms().filter((p) => p.y + p.h > scrollY && p.y < scrollY + innerHeight);
  }
  function castSkill(id) {
    if (casting || reduced || !SKILLS[id] || pet.drag) return;
    if (['climb', 'jump', 'crouch', 'fall'].includes(pet.state)) return;
    pet.route = null; pet.legAfter = null;
    pet.state = 'cast'; pet.t = 0;
    say(SKILLS[id].name, 2100);

    if (id === 'camo') {
      casting = { id, phase: 'camo', t: 0 };
      pet.flashUntil = performance.now() + 2600; pet.flashStrength = 0.85;
      setMood('display', 2600);
      const hue = rgbHsl(pet.color)[0] + 150;
      for (let i = 0; i < 3; i++) rings.push({
        x: pet.x, y: pet.y - 52, r: 30, w: 7 - i, life: 1, delay: 18 + i * 16,
        color: rgbCss(hslRgb(hue + i * 55, 0.75, 0.62)),
      });
      addStain(pet.x, pet.y + 4, 86, rgbCss(mix(pet.color, [255, 255, 255], 0.35)), 0.3);
      spawn(pet.x, pet.y - 84, 'leafB', 12, 2.0, ['#58b368', '#8fd07a', CORAL], 2.6);
      if (pet.plat) {
        const el = pet.plat.el, prev = el.style.transform;
        el.style.transition = 'transform .3s cubic-bezier(.2,2,.4,1)';
        el.style.transform = 'scale(1.006)';
        setTimeout(() => { el.style.transform = prev; setTimeout(() => { el.style.transition = ''; }, 320); }, 340);
      }
      return;
    }
    if (id === 'shed') {
      casting = { id, phase: 'shed', t: 0 };
      setMood('happy', 2400);
      return;
    }
    if (id === 'shade') {
      // no tongue: it sits up and holds a leaf overhead with its front foot
      casting = { id, phase: 'shade', t: 0 };
      setMood('happy', 3400);
      addStain(pet.x, pet.y + 4, 74, 'rgba(38,50,56,0.55)', 0.16);
      return;
    }
    if (id === 'tailwrap') {
      // coil the tail around the nearest element corner and hang from it
      const plats = visiblePlats();
      const corners = [];
      for (const q of plats) {
        for (const cx of [q.x + 10, q.x + q.w - 10]) {
          const d = Math.hypot(cx - pet.x, q.y - (pet.y - 90));
          if (d > 110 && q.y < pet.y + 40
            && cx > scrollX + 150 && cx < scrollX + innerWidth - 150
            && q.y > scrollY + 84) corners.push({ q, cx, cy: q.y + 8, d });
        }
      }
      corners.sort((a, b) => a.d - b.d);
      const pick = corners[0];
      if (!pick) { pet.state = 'idle'; say('…', 700); return; }
      pet.dir = pick.cx > pet.x ? 1 : -1;
      setMood('aim', 1600);
      casting = {
        id, phase: 'reach', t: 0, target: pick.q,
        anchor: { x: pick.cx, y: pick.cy },
        fromX: pet.x, fromY: pet.y,
      };
      return;
    }
    if (id === 'search') {
      const plats = visiblePlats().filter((p) => p.el.tagName !== 'BUTTON');
      if (!plats.length) { pet.state = 'idle'; return; }
      const target = plats[Math.random() * plats.length | 0];
      const tx = target.x + target.w * (0.25 + Math.random() * 0.5);
      const ty = target.y + Math.min(40, target.h / 2);
      pet.dir = tx > pet.x ? 1 : -1;
      setMood('aim', 2600);
      casting = { id, phase: 'search', t: 0, target, tx, ty };
      return;
    }
    // grab — the one tongue skill
    const plats = visiblePlats().filter((p) => p !== pet.plat);
    if (!plats.length) { pet.state = 'idle'; return; }
    const target = plats[Math.random() * plats.length | 0];
    pet.dir = (target.x + target.w / 2) > pet.x ? 1 : -1;
    setMood('aim', 1400);
    casting = {
      id, target, phase: 'aim', t: 0,
      tx: target.x + target.w * (0.3 + Math.random() * 0.4),
      ty: target.y + Math.min(36, target.h / 2),
    };
  }
  function tongueHit() {
    const c = casting;
    hitStop = 4;
    const cols = ['#58b368', '#8fd07a', '#3e8e4f', rgbCss(pet.color)];
    spawn(c.tx, c.ty, 'leaf', 9, 2.4, cols, 2.4);
    spawn(c.tx, c.ty, 'speck', 8, 2.8, cols);
    addStain(c.tx, c.ty + 8, 44, rgbCss(mix(pet.color, [255, 255, 255], 0.3)), 0.26);
    const el = c.target.el, prev = el.style.transform;
    el.style.transition = 'transform .14s cubic-bezier(.2,2.2,.4,1)';
    const pull = Math.max(-26, Math.min(26, (pet.x - c.tx) * 0.12));
    el.style.transform = `translate(${pull}px, 3px) scale(0.994)`;
    c.grabbed = { x: c.tx, y: c.ty, kind: Math.random() < 0.5 ? 'leaf' : 'star' };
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
    const wantDir = tx >= pet.x ? 1 : -1;
    if (Math.abs(tx - pet.x) >= 7 && wantDir !== pet.dir && pet.state !== 'turn') {
      // turn around on the spot first (feet shuffle, body swings) —
      // never an instant mirror flip
      pet.state = 'turn'; pet.t = 0; pet.turnT = 0;
      pet.turnTo = { tx, after: after || null, dir: wantDir };
      return;
    }
    pet.state = 'walk'; pet.t = 0;
    pet.targetX = tx; pet.legAfter = after || null;
    pet.dir = wantDir;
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
      /* gait blend: feet ease between idle stance and stride targets */
      const gaitTarget = (pet.state === 'walk' || pet.state === 'climb' || pet.state === 'turn') && !startled ? 1 : 0;
      pet.gaitBlend += Math.max(-dt / 10, Math.min(dt / 10, gaitTarget - pet.gaitBlend));
      if (pet.state === 'turn' && !startled) {
        pet.turnT += dt;
        pet.gait += dt * 0.028;                       // shuffling steps in place
        if (pet.turnT >= 7 && pet.turnTo) pet.dir = pet.turnTo.dir;  // flip mid-turn, body edge-on
        if (pet.turnT >= 15 && pet.turnTo) {
          const { tx, after } = pet.turnTo; pet.turnTo = null;
          walkLeg(tx, after);
        }
      } else if (pet.state === 'walk' && !startled) {
        /* deliberate pace with soft start/stop; phase advances from the
         * distance actually travelled, so planted feet never skate */
        const remain = pet.targetX - pet.x;
        const cruise = 1.85;
        const want = Math.min(cruise, Math.max(0.55, Math.abs(remain) / 26));
        pet.walkV += Math.max(-0.09 * dt, Math.min(0.07 * dt, want - pet.walkV));
        let dx = pet.dir * pet.walkV * dt;
        if (Math.abs(dx) >= Math.abs(remain)) dx = remain;   // arrive, no snap
        pet.x += dx; pet.vx = dx / Math.max(dt, 0.01);
        pet.gait += Math.abs(dx) / STRIDE;
        if (pet.plat) { pet.y = pet.plat.y; pet.groundY = pet.plat.y; }
        if (dx === remain) { pet.walkV = Math.min(pet.walkV, 0.6); finishWalkLeg(); }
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
        const prevClimbY = pet.y;
        pet.y = pet.fromY + (pet.toY - pet.fromY) * kk;
        /* grip-by-grip: phase from vertical travel, planted feet hold
         * their spot on the wall; body sways off the wall, not along it */
        pet.gait += Math.abs(pet.y - prevClimbY) / (STRIDE * 0.92);
        pet.x = pet.toX + Math.sin(pet.gait * Math.PI * 2) * 1.3;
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
        const c = casting;
        if (c.phase === 'aim' && c.t > 16) { c.phase = 'extend'; c.t = 0; }
        else if (c.phase === 'extend' && c.t >= 5) { c.phase = 'hold'; c.t = 0; tongueHit(); }
        else if (c.phase === 'hold' && c.t > 15) { c.phase = 'retract'; c.t = 0; }
        else if (c.phase === 'retract' && c.t >= 10) endCast();
        else if (c.phase === 'camo') {
          // hue wave rolls over the skin three times, pattern flips midway,
          // then the skin settles into the element's color (camouflage!)
          if ((c.t | 0) % 26 === 0 && c.t < 120)
            spawn(pet.x + (Math.random() * 110 - 55), pet.y - 96, 'leafB', 2, 1.1, ['#8fd07a', CORAL, '#ffd166'], 1.6);
          if (c.t > 168) { adoptColor(); endCast(); }
        }
        else if (c.phase === 'shed') {
          if (c.t > 14 && (c.t | 0) % 5 === 0)
            spawn(pet.x + (Math.random() * 120 - 60), pet.y - 60 - Math.random() * 40,
              'speck', 2, 0.7, ['#eaf6df', '#cfe8bd', '#ffffff'], 0.4);
          if (c.t > 150) endCast();
        }
        else if (c.phase === 'shade') {
          if ((c.t | 0) % 34 === 0) spawn(pet.x + (Math.random() * 100 - 50), pet.y - 132, 'leafB', 1, 0.5, ['#58b368', '#8fd07a'], 0.2);
          if (c.t > 200) {
            particles.push({ x: pet.x + pet.dir * 44, y: pet.y - 136, vx: pet.dir * 2.4, vy: -2.6, stamp: STAMPS.leaf,
              color: '#58b368', size: 12, rot: 0.4, vr: 0.05, life: 1.6, decay: 0.008, grav: 0.05, flutter: true });
            endCast();
          }
        }
        else if (c.phase === 'search') {
          if (c.t > 150) {
            // found it: highlight stain blooms on the spot, element pulses
            addStain(c.tx, c.ty + 6, 58, 'rgba(255,209,102,0.85)', 0.42);
            spawn(c.tx, c.ty, 'star', 6, 1.6, ['#ffb020', '#ffd166'], 1.8);
            const el = c.target.el, prev = el.style.boxShadow;
            el.style.transition = 'box-shadow .25s';
            el.style.boxShadow = '0 0 0 4px #ffb020';
            setTimeout(() => { el.style.boxShadow = prev; setTimeout(() => { el.style.transition = ''; }, 280); }, 900);
            setMood('happy', 1400); say('找到了！ Found it!', 1300);
            endCast();
          }
        }
        else if (c.phase === 'reach') {
          // tail stretches out and coils around the corner; body crouches
          if (c.t > 34) {
            c.phase = 'hang'; c.t = 0; hitStop = 3;
            const a = c.anchor;
            c.R = Math.max(165, Math.min(255, Math.hypot(c.fromX - a.x, c.fromY - 44 - a.y)));
            c.th0 = Math.atan2(c.fromX - a.x, (c.fromY - 44) - a.y);
            c.th0 = Math.max(-0.82, Math.min(0.82, c.th0));
            if (Math.abs(c.th0) < 0.5) c.th0 = (c.th0 < 0 ? -1 : 1) * 0.5;
            spawn(a.x, a.y, 'leaf', 8, 2.2, ['#58b368', '#8fd07a', '#3e8e4f'], 2.2);
            addStain(a.x, a.y + 10, 40, rgbCss(mix(pet.color, [255, 255, 255], 0.3)), 0.24);
            const el = c.target.el;
            el.style.transition = 'transform .25s ease-out';
            el.style.transform = 'translateY(4px)';
            c.tugEl = el;
            setMood('happy', 2600);
          }
        }
        else if (c.phase === 'hang') {
          // whole body pendulum-swings, hanging by the coiled tail
          const DUR = 150, kk = Math.min(1, c.t / DUR);
          const lift = Math.min(1, c.t / 42);            // tail pulls the body off the perch
          const th = c.th0 * Math.cos(kk * Math.PI * 1.15) * (0.35 + 0.65 * lift);
          const a = c.anchor;
          const hangX = a.x + Math.sin(th) * c.R;
          const hangY = a.y + Math.cos(th) * c.R + 46;
          const prevX = pet.x, prevY = pet.y;
          pet.x = c.fromX + (hangX - c.fromX) * lift;
          pet.y = c.fromY + (hangY - c.fromY) * lift + Math.sin(lift * Math.PI) * 16;
          pet.vx = (pet.x - prevX) / Math.max(dt, 0.01);
          pet.vy = (pet.y - prevY) / Math.max(dt, 0.01);
          pet.dir = pet.vx >= 0 ? 1 : -1;
          if (kk >= 1) {
            if (c.tugEl) { c.tugEl.style.transform = ''; setTimeout(() => { c.tugEl.style.transition = ''; }, 260); }
            spawn(a.x, a.y, 'leafB', 7, 1.8, ['#58b368', '#8fd07a'], 1.6);
            casting = null; pet.state = 'fall'; pet.vx *= 1.1; pet.vy = Math.min(pet.vy, 2);
            pet.fallFromY = pet.y - 30;
            const below = platforms().filter((q) => pet.x > q.x - 12 && pet.x < q.x + q.w + 12 && q.y >= pet.y - 6)
              .sort((p1, p2) => p1.y - p2.y)[0];
            pet.groundY = below ? below.y : pet.y + 220;
            say('♪', 800);
          }
        }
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
    const walking = (pet.state === 'walk' || pet.state === 'turn') && !startled;
    const gaitAng = pet.gait * Math.PI * 2;
    const climbing = pet.state === 'climb';
    const camoing = casting && casting.phase === 'camo';
    const shading = casting && casting.phase === 'shade';
    const hanging = casting && (casting.phase === 'hang' || casting.phase === 'reach');
    const searching = casting && casting.phase === 'search';
    const shedding = casting && casting.phase === 'shed';
    // turret search: eyes scan in opposite directions, then lock on target
    let eyeA = pet.eyeA, eyeB = pet.eyeB;
    if (searching) {
      const k = Math.min(1, casting.t / 150);
      const sweep = Math.sin(casting.t / 13) * (1 - k * 0.75);
      const lockX = Math.max(-1, Math.min(1, (casting.tx - pet.x) / 260)) * pet.dir;
      const lockY = Math.max(-0.8, Math.min(0.8, (casting.ty - (pet.y - 80)) / 220));
      eyeA = { x: sweep + lockX * k * k, y: Math.cos(casting.t / 17) * 0.45 * (1 - k) + lockY * k };
      eyeB = { x: -sweep * 0.9 + lockX * k * k, y: -Math.cos(casting.t / 15) * 0.5 * (1 - k) + lockY * k };
    }
    sg.clearRect(0, 0, GW, GH);
    drawCham(sg, P, {
      ripple: camoing ? (casting.t % 56) / 56 : null,
      ripplePal: camoing
        ? palette(hslRgb(rgbHsl(pet.color)[0] + 90 + (casting.t % 168) * 1.9, 0.74, 0.54), 0.4)
        : null,
      pattern: camoing ? (Math.floor(casting.t / 56) % 2) : 0,
      puff: camoing ? Math.sin(Math.min(1, casting.t / 168) * Math.PI) : 0,
      sit: shading,
      armUp: shading,
      hang: hanging && casting.phase === 'hang',
      tailHide: !!hanging,
      t: now, gait: pet.gait, gaitBlend: pet.gaitBlend, walking: walking || climbing,
      tailSway: walking || climbing ? Math.sin(gaitAng + Math.PI) * 1.7 : 0,
      bob: reduced ? 0 : pet.state === 'idle' ? Math.sin(now / 520) * 0.55
        : walking ? Math.abs(Math.cos(gaitAng)) * -0.8
        : pet.state === 'crouch' ? 1.9
        : casting && casting.phase === 'reach' ? 2.2 : 0,
      rock: walking ? Math.sin(gaitAng) * 1.0
        : searching ? Math.sin(casting.t / 13) * 0.55
        : pet.state === 'idle' ? Math.sin(now / 1500) * 0.35 : 0,
      tailCurl: pet.mood === 'sleepy' ? 1 : pet.state === 'jump' ? 0.22
        : pet.state === 'drag' || pet.state === 'fall' ? 0.92
        : climbing ? 0.88 + Math.sin(now / 800) * 0.08
        : walking ? 0.62 + Math.sin(gaitAng * 0.5) * 0.14
        : pet.state === 'cast' ? 0.85
        : 0.72 + Math.sin(now / 1350) * 0.17,
      eyeA, eyeB, lidA: pet.lidA, lidB: pet.lidB,
      flash: flashing || camoing, aim: pet.state === 'cast',
      mouthOpen: !!(casting && ['extend', 'hold', 'retract'].includes(casting.phase)),
      climb: climbing, dangle: pet.state === 'drag' || pet.state === 'fall',
    });
    // shed skin: snapshot the fresh body, the old skin peels off it
    if (shedding && !casting.shedCanvas) {
      const sc = document.createElement('canvas'); sc.width = GW; sc.height = GH;
      const sctx = sc.getContext('2d');
      sctx.drawImage(sprite, 0, 0);
      sctx.globalCompositeOperation = 'source-atop';
      sctx.fillStyle = 'rgba(196,232,168,0.62)';
      sctx.fillRect(0, 0, GW, GH);
      casting.shedCanvas = sc;
    }
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(sy));
    if (climbing) ctx.rotate(pet.dir * -1.18);        // body up the wall
    else if (walking && !reduced) ctx.rotate(Math.sin(gaitAng) * 0.03);
    else if (pet.state === 'jump') ctx.rotate(pet.dir * -0.10);
    else if (hanging && casting.phase === 'hang') ctx.rotate(Math.max(-0.55, Math.min(0.55, pet.vx * 0.05)) + pet.dir * 0.12);
    const turnSquash = pet.state === 'turn'
      ? Math.max(0.16, Math.abs(Math.cos(Math.min(1, pet.turnT / 15) * Math.PI))) : 1;
    ctx.scale(pet.dir * turnSquash, 1);
    ctx.imageSmoothingEnabled = false;
    if (shedding && casting.shedCanvas) {
      // ghost skin lifts off backwards, crumples and dissolves
      const k = Math.min(1, casting.t / 150);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 0.96 * (1 - k * k * 0.85));
      ctx.translate(-k * 84, -k * 62 + Math.sin(casting.t / 16) * 5);
      ctx.rotate(-k * 0.38);
      const sc2 = 1 + k * 0.12;
      ctx.drawImage(casting.shedCanvas, -W / 2 * sc2, -H * sc2, W * sc2, H * sc2);
      ctx.restore(); ctx.globalAlpha = 1;
    }
    ctx.drawImage(sprite, -W / 2, -H, W, H);
    ctx.restore();
    /* ----- leaf-shade canopy: held overhead by the raised front foot ----- */
    if (shading) {
      const swayA = Math.sin(now / 640) * 0.06 + pet.dir * -0.1;
      const cxp = sx + pet.dir * 42, cyp = Math.max(72, sy - H - 14) + Math.sin(now / 520) * 2;
      ctx.fillStyle = 'rgba(38,50,56,0.15)';
      ctx.fillRect(sx - 76, sy - 4, 152, 5); ctx.fillRect(sx - 56, sy - 8, 112, 4);
      ctx.fillRect(sx - 36, sy - 11, 72, 3);
      ctx.save(); ctx.translate(cxp, cyp); ctx.rotate(swayA);
      const LW = 220, LH = 64;
      for (let ry = 0; ry < LH; ry += 3) {
        const v = ry / LH, half = Math.sin(Math.min(1, v * 1.15) * Math.PI) * LW / 2 * (1 - v * 0.25);
        for (let rx = -half; rx < half; rx += 3) {
          const edge = Math.abs(rx) > half - 10 || ry < 6 || ry > LH - 10;
          const vein = Math.abs(rx) < 3 || (Math.abs(Math.abs(rx) - (LH - ry) * 1.5) < 3 && ry > 8);
          ctx.fillStyle = edge ? '#1f5c33' : vein ? '#8fd07a'
            : ((rx / 3 + ry / 3) | 0) % 2 ? '#58b368' : '#4da65e';
          if (hash2(rx | 0, ry | 0) < 6) ctx.fillStyle = '#3e8e4f';
          ctx.fillRect(rx, ry - LH / 2, 3, 3);
        }
      }
      ctx.fillStyle = '#2f7a44'; ctx.fillRect(-2, LH / 2 - 2, 5, 20); // stem down to the foot
      ctx.restore();
    }
    /* ----- tail wrap: banded tail stretches out and coils the corner ----- */
    if (hanging) {
      const a = casting.anchor;
      const reachK = casting.phase === 'reach' ? easeOut(Math.min(1, casting.t / 34)) : 1;
      const rear = rearPos();
      const tipX = rear.x + (a.x - rear.x) * reachK;
      const tipY = rear.y + (a.y - rear.y) * reachK;
      const sag = Math.sin(reachK * Math.PI) * 44;
      const n = Math.max(6, Math.round(Math.hypot(tipX - rear.x, tipY - rear.y) / 4));
      for (let i = 0; i <= n; i++) {
        const kk = i / n;
        const x = rear.x + (tipX - rear.x) * kk - scrollX;
        const y = rear.y + (tipY - rear.y) * kk + Math.sin(kk * Math.PI) * sag * (casting.phase === 'reach' ? 1 : 0.25) - scrollY
          + Math.sin(now / 90 + kk * 7) * 1.4 * kk;
        const w = 13 - kk * 6.5;
        ctx.fillStyle = (i % 7 === 3 || i % 7 === 4) ? P.barDeep : P.body;
        ctx.fillRect(x - w / 2, y - w / 2, w, w * 0.86);
        ctx.fillStyle = P.light; ctx.fillRect(x - w / 2, y - w / 2, w, 2.4);
        ctx.fillStyle = P.deep; ctx.fillRect(x - w / 2, y + w * 0.28, w, 2.2);
      }
      if (reachK > 0.85) {
        // two tight coils gripping the corner itself
        for (let loop = 0; loop < 2; loop++) {
          const rr = 21 - loop * 7;
          for (let s = 0; s < 26; s++) {
            const ang = (s / 26) * Math.PI * 2 + loop * 0.7;
            const x = a.x - scrollX + Math.cos(ang) * rr;
            const y = a.y - scrollY + Math.sin(ang) * rr * 0.72;
            const w = 8.5 - loop * 2;
            ctx.fillStyle = (s % 7 === 3) ? P.bar : P.body;
            ctx.fillRect(x - w / 2, y - w / 2, w, w * 0.86);
            ctx.fillStyle = P.light; ctx.fillRect(x - w / 2, y - w / 2, w, 2);
          }
        }
      }
    }
    /* ----- turret search: spotlight cone sweeps, then locks ----- */
    if (searching) {
      const e = eyePos();
      const k = Math.min(1, casting.t / 150);
      const sweepA = Math.sin(casting.t / 13) * 0.85 * (1 - k * 0.8);
      const baseA = Math.atan2(casting.ty - e.y, casting.tx - e.x);
      const ang = baseA + sweepA;
      const dist = Math.hypot(casting.tx - e.x, casting.ty - e.y);
      const len = Math.max(320, dist * (0.6 + 0.4 * k));
      const endX = e.x + Math.cos(ang) * len, endY = e.y + Math.sin(ang) * len;
      const spread = 0.16 + 0.1 * (1 - k);
      // dithered warm cone (pixel light, not a glow gradient)
      for (let i = 2; i <= 34; i++) {
        const kk = i / 34;
        const cxp2 = e.x + (endX - e.x) * kk - scrollX;
        const cyp2 = e.y + (endY - e.y) * kk - scrollY;
        const half = Math.tan(spread) * len * kk;
        const pxA = -Math.sin(ang), pyA = Math.cos(ang);
        for (let j = -half; j <= half; j += 7) {
          if (((i + ((j / 7) | 0)) % 3 === 0) && kk > 0.55) continue;
          ctx.fillStyle = `rgba(255,196,64,${(0.5 - kk * 0.28).toFixed(3)})`;
          ctx.fillRect(cxp2 + pxA * j - 3.5, cyp2 + pyA * j - 3.5, 7, 7);
        }
      }
      // lit pool where the cone lands; tightens as it locks
      const poolR = 66 - k * 26;
      ctx.fillStyle = 'rgba(255,196,64,0.55)';
      ctx.fillRect(endX - scrollX - poolR, endY - scrollY - 5, poolR * 2, 10);
      ctx.fillRect(endX - scrollX - poolR * 0.7, endY - scrollY - 11, poolR * 1.4, 6);
      if (k > 0.72) drawStamp({ x: endX - scrollX, y: endY - scrollY - 18, stamp: STAMPS.star, color: '#ffb020', size: 5, rot: Math.sin(now / 120) * 0.3, life: 1 });
    }
    /* ----- tongue: only for Tongue Grab ----- */
    if (casting && ['extend', 'hold', 'retract'].includes(casting.phase)) {
      const m = mouthPos();
      let k = 1;
      if (casting.phase === 'extend') k = easeOut(Math.min(1, casting.t / 5));
      else if (casting.phase === 'retract') k = 1 - easeOut(Math.min(1, casting.t / 10));
      const sag = -14;
      const tipX = m.x + (casting.tx - m.x) * k;
      const tipY = m.y + (casting.ty - m.y) * k + Math.sin(k * Math.PI) * sag * k;
      const n = Math.max(4, Math.round(Math.hypot(tipX - m.x, tipY - m.y) / 3));
      for (let i = 0; i <= n; i++) {
        const kk = i / n;
        const x = m.x + (tipX - m.x) * kk - scrollX;
        const y = m.y + (tipY - m.y) * kk + Math.sin(kk * Math.PI) * sag * k - scrollY
          + Math.sin(now / 60 + kk * 9) * 1.6 * kk;
        const w = 11 - kk * 5;
        ctx.fillStyle = TONGUE;
        ctx.fillRect(x - w / 2, y - w / 2, w, w * 0.8);
        ctx.fillStyle = TONGUE_D;
        ctx.fillRect(x - w / 2, y + w * 0.14, w, 2);
        ctx.fillStyle = 'rgba(255,214,224,0.8)';
        ctx.fillRect(x - w / 2, y - w / 2, w, 2);
      }
      drawStamp({ x: tipX - scrollX, y: tipY - scrollY, stamp: STAMPS.drop, color: TONGUE, size: 5.5, rot: 0, life: 1 });
      drawStamp({ x: tipX - scrollX - 4, y: tipY - scrollY - 6, stamp: STAMPS.speck, color: '#ffd6e0', size: 4, rot: 0, life: 1 });
      if (casting.grabbed && casting.phase === 'retract') {
        drawStamp({ x: tipX - scrollX, y: tipY - scrollY + 13, stamp: STAMPS[casting.grabbed.kind],
          color: casting.grabbed.kind === 'leaf' ? '#58b368' : '#ffb020', size: 7,
          rot: Math.sin(now / 90) * 0.4, life: 1 });
      }
    }

    if (now < bubbleUntil) {
      bubble.style.left = Math.max(8, Math.min(innerWidth - 300, sx - 90)) + 'px';
      bubble.style.top = Math.max(8, sy - H - 40) + 'px';
    } else bubble.style.opacity = 0;
  }
  requestAnimationFrame(frame);

  window.__pixelPet = { pet, castSkill, platforms, SKILLS, adoptColor, sampleElementColor, setMood, planLeg, think, gaitStep, STRIDE, DUTY, walkLeg, startClimb };
})();


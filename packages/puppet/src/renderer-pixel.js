/**
 * Pawge pixel renderer — a chameleon, drawn entirely in code.
 * First-class alongside the SVG puppet renderer: a pet pack declares
 * `renderer: 'pixel'` (see pets/chameleon/petpack.json) and mount()
 * routes it here instead of the SVG puppet + page-world stack. The
 * pixel pet carries its own perception, gait, camouflage, brain and
 * skills because its body is procedural pixels, not authored parts;
 * the public handle shape (castSkill / getState / destroy) matches.
 * No image assets. Signature spiral tail, casque crest, independently
 * rotating turret eyes, zygodactyl gripping feet, dorsal spines.
 * Identity color is green. Camouflage is a cast skill: casting it
 * takes the color of the current surroundings and that color stays
 * resident until the next cast (or resetColor) — walking around
 * never recolors it on its own.
 * Six skills, six verbs, only one tongue: tongue grab, camouflage show,
 * tail-wrap hang, turret-eye search, leaf shade, skin shed.
 * Full state set wired into the brain: idle acts (look / yawn / throat
 * display / stretch / scratch), sit-rest, curled sleep (23:00-06:00
 * local + nap after long idle), startle, poke/drag reactions, land,
 * and drawn expressions (happy / surprised / sleepy / focused /
 * display, blush, mouth shapes, color emotion, throat fan).
 * Locomotion is honest everywhere: it walks/climbs to wherever it
 * goes; jumps only cross short gaps after walking to the takeoff.
 */
import { assessVisibleSurface } from './visible-surface.js';

export function createPixelPet(pack, options = {}) {
  const reduced = options.reducedMotion != null
    ? Boolean(options.reducedMotion)
    : matchMedia('(prefers-reduced-motion: reduce)').matches;
  const autonomy = options.autonomy !== false;
  const skillsOn = options.skills !== false;
  const speechOn = options.speech !== false;
  const fxMode = ['real', 'visual', 'off'].includes(options.skillEffects) ? options.skillEffects : 'real';
  const freqFactor = { low: 0.5, normal: 1, high: 2.5 }[options.skillFrequency] || 1;
  const onSkill = typeof options.onSkill === 'function' ? options.onSkill : null;
  const onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;
  const onCastChange = typeof options.onCastChange === 'function' ? options.onCastChange : null;
  const world = options.world || null;
  const abort = new AbortController();
  const signal = abort.signal;
  let destroyed = false;
  let rafId = 0;
  let nightOverride = null;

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
    // Camouflage must be able to go pale (white card), dark (code block)
    // or near-neutral (ink heading) — only clamp enough to stay readable.
    // Pattern contrast flips direction with lightness so barring/stripe
    // survive on pale and dark skins alike.
    s = Math.max(0.14, Math.min(0.8, s));
    l = Math.max(0.2, Math.min(0.68, l));
    const dir = l > 0.55 ? -1 : 1; // pattern steps away from the base tone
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
      outline: rgbCss(hslRgb(h, Math.min(0.65, Math.max(0.18, s * 0.85)), Math.min(0.3, Math.max(0.1, l - 0.34)))),
      deep: tones[4], body: tones[2], light: tones[1],
      belly: rgbCss(hslRgb(h - 14, s * 0.38, Math.min(0.8, l + 0.26))),
      bellyShade: rgbCss(hslRgb(h - 8, s * 0.5, Math.min(0.62, l + 0.1))),
      bar: rgbCss(hslRgb(barHue, Math.min(0.88, s + 0.1 + 0.22 * fk), l + dir * 0.13 + 0.24 * fk)),
      barDeep: rgbCss(hslRgb(barHue, Math.min(0.9, s + 0.14 + 0.18 * fk), l + dir * 0.22 + 0.2 * fk)),
      stripe: rgbCss(hslRgb(h - 16, Math.max(0.1, s * 0.5), l - dir * 0.14 + 0.08 * fk)),
      spot: rgbCss(hslRgb(h - 20, Math.max(0.08, s * 0.42), l - dir * 0.2 + 0.06 * fk)),
      crest: rgbCss(hslRgb(h + 10 * fk, s, l - 0.09)),
    };
  }
  const NATURAL = hexRgb((pack && pack.palette && pack.palette.body) || '#3f9e57');
  const INK = '#263238', CORAL = '#ff6b5e', TONGUE = '#e2547a', TONGUE_D = '#b93a5c';

  /* ---------- sprite ---------- */
  // 88x56 authored grid at 2x: long low torso (length ~1.5x depth),
  // modest casque, tapered hip and an open spiral tail under the body.
  const GW = 88, GH = 56, SCALE = 2;
  const W = GW * SCALE, H = GH * SCALE; // 176 x 112 px pet
  /* ---------- gait: distance-driven, feet plant ----------
   * One gait cycle covers STRIDE world px; phase advances only from
   * actual body travel, so a planted foot's world position is constant
   * (no skating). Duty factor 0.62: deliberate chameleon walk, three
   * feet down most of the time. Swing foot lifts, holds, places ahead;
   * stance foot travels backward relative to the body at ground speed. */
  const STRIDE = 36, DUTY = 0.62;
  const REACH = STRIDE * DUTY / 2 / SCALE; // foot travel ±, grid units
  function gaitStep(u) {
    u = ((u % 1) + 1) % 1;
    if (u < DUTY) return { rel: REACH * (1 - 2 * u / DUTY), lift: 0, planted: true };
    const v = (u - DUTY) / (1 - DUTY);
    const e = v * v * (3 - 2 * v);                       // ease out, hold, place
    const lift = Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.06)), 0.72) * 3.4;
    return { rel: -REACH + 2 * REACH * e, lift, planted: false };
  }
  const sprite = document.createElement('canvas'); sprite.width = GW; sprite.height = GH;
  const sg = sprite.getContext('2d');
  const hash2 = (x, y) => { let n = (x * 73856093) ^ (y * 19349663); n = (n ^ (n >> 13)) * 1274126177; return ((n ^ (n >> 16)) >>> 0) % 100; };

  /* Anatomy notes (veiled/panther chameleon proportions, side view):
   * laterally compressed body, long and low — torso length ~1.5x its
   * depth, gentle back arch; triangular CASQUE rising modestly above
   * the back line behind the eye; SHORT blunt snout (eye-to-tip shorter
   * than casque-to-eye); conical eye TURRETS with a small central
   * aperture; serrated dorsal crest + gular (throat) crest over an
   * inflatable throat fan; slender limbs, elbow/knee bowed, feet are
   * two fused opposing toe pads (zygodactyl grip); long prehensile tail
   * tapering into an OPEN spiral with a visible hole. */
  function drawCham(g, P, pose) {
    const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const disc = (cx, cy, r, c) => { for (let y = -Math.ceil(r); y <= r; y++) { const w = Math.sqrt(Math.max(0, r * r - y * y)); px(cx - w, cy + y, w * 2 + 1, 1, c); } };
    const seg = (x1, y1, x2, y2, w, c) => {
      const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1)));
      for (let i = 0; i <= n; i++) px(x1 + (x2 - x1) * i / n - w / 2, y1 + (y2 - y1) * i / n - w / 2, w, w, c);
    };
    const bob = pose.bob || 0, rock = pose.rock || 0;
    const sitK = pose.sit === true ? 1 : (pose.sit || 0);   // continuous: smooth sit/stand
    const sleepK = pose.sleep || 0;                          // curled-up amount
    const startleK = pose.startle || 0;                      // inflate + crest flare
    const airK = pose.air || 0;                              // jump/fall leg tuck
    const landK = pose.landK || 0;                           // landing recovery splay
    // Short-legged stance: the whole body/head drops DROP grid units
    // toward the feet, so belly clearance is ~1/4 of body depth (real
    // chameleon proportions) and both leg segments shorten. The tail
    // coil already rests near the ground, so it drops far less and
    // keeps its spiral clear of the sprite edge.
    const DROP = 6;
    const by = bob + DROP;
    const tailBy = bob + 1.5;
    const lean = rock * 0.5 + (pose.headX || 0);
    const tones = P.tones;
    const ripplePal = pose.ripplePal || null;
    const waveX = pose.ripple == null ? -999 : 96 - pose.ripple * 116; // tail -> head
    const toneAt = (x, ti) => {
      ti = Math.max(0, Math.min(5, ti));
      if (ripplePal) {
        const d = x - waveX;
        if (d > -6 && d < 30 && (d < 22 || ((x | 0) + (ti & 1)) % 2 === 0)) return ripplePal.tones[ti];
      }
      return tones[ti];
    };
    const patK = pose.pattern == null ? 0 : pose.pattern;

    /* ----- prehensile tail: thick muscular base at the hip tapering
     * continuously to a fine tip; the distal half rests in an open
     * spiral under/behind the body (visible hole), ringed segments,
     * and the whole tail lags/sways with phase delay along its length
     * so it trails movement instead of moving as a stiff hook. ----- */
    if (!pose.tailHide) {
      const curl = pose.tailCurl == null ? 0.75 : pose.tailCurl;
      const sway = pose.tailSway || 0;
      const tailPts = [];
      // proximal sweep: hip -> back and down in a smooth drooping curve
      for (let i = 0; i <= 22; i++) {
        const k = i / 22, e = k * k * (3 - 2 * k);
        const lag = Math.sin(pose.t / 780 - k * 2.6) * 0.9 * k + sway * k * k;
        tailPts.push([21.5 - e * 13.5 + lag * 0.4,
                      33.8 + tailBy + Math.sin(k * Math.PI * 0.62) * 5.2 + k * 1.6 + lag * 0.55]);
      }
      // distal spiral: open coil tucked under the hip, tip fine inside.
      // curl opens/closes the coil (sleep tight, jump loose).
      const tcx = 11.6 + sway * 0.35, tcy = 45.4 + tailBy;
      const turns = 0.85 + curl * 0.85, r0 = 8.6 - curl * 1.1;
      for (let i = 1; i <= 64; i++) {
        const k = i / 64, a = -Math.PI * 0.78 - k * turns * Math.PI * 2;
        const r = r0 * (1 - k * 0.74);
        const lag = Math.sin(pose.t / 780 - 2.6 - k * 3.4) * (0.5 + k * 1.1) + sway * (0.5 + k * 0.8);
        tailPts.push([tcx + Math.cos(a) * r + lag * 0.45,
                      tcy + Math.sin(a) * r * 0.92 + lag * 0.4]);
      }
      const tailW = (i) => { const k = i / (tailPts.length - 1); return 1.15 + 5.3 * Math.pow(1 - k, 0.78); };
      // outline pass (slightly wider, dropped for a soft underside edge)
      tailPts.forEach((pt, i) => { const w = tailW(i) + 1.5; px(pt[0] - w / 2, pt[1] - w / 2 + 0.55, w, w, P.outline); });
      tailPts.forEach((pt, i) => {
        const k = i / (tailPts.length - 1), w = tailW(i);
        const band = (i % 9 === 4 || i % 9 === 5);
        px(pt[0] - w / 2, pt[1] - w / 2, w, w, band ? P.bar : toneAt(pt[0], 2));
        if (w > 2.6) { // lit top ridge + shaded underside, tapering with the tail
          px(pt[0] - w / 2, pt[1] - w / 2, w, Math.max(1, w * 0.3), toneAt(pt[0], 1));
          px(pt[0] - w / 2, pt[1] + w / 2 - Math.max(1, w * 0.28), w, Math.max(1, w * 0.28), toneAt(pt[0], 4));
        }
        // segmented rings: dark tick across the tail every few segments
        if (i % 6 === 3 && w > 1.9) {
          const q = tailPts[Math.min(tailPts.length - 1, i + 1)];
          const dx = q[0] - pt[0], dy = q[1] - pt[1], m = Math.hypot(dx, dy) || 1;
          seg(pt[0] - dy / m * w * 0.42, pt[1] + dx / m * w * 0.42,
              pt[0] + dy / m * w * 0.42, pt[1] - dx / m * w * 0.42, 1.15, band ? P.barDeep : toneAt(pt[0], 5));
        }
        if (i % 5 === 2 && w > 3.2) px(pt[0] - 0.6, pt[1] - 0.6, 1.3, 1.3, band ? P.barDeep : toneAt(pt[0], 3));
      });
    }

    /* ----- legs UNDER the body: distance-driven gait, feet plant -----
     * Slender upper/lower segments, knee/elbow bowed out; the foot is two
     * fused toe pads opposed like a mitten grip — pads splay flat when
     * planted and curl under in swing. Diagonal pairs, duty 0.62. */
    const gait = pose.gait || 0;
    const blend = pose.gaitBlend == null ? (pose.walking ? 1 : 0) : pose.gaitBlend;
    const foot = (hipX, hipY, phaseOff, far, front) => {
      const step = gaitStep(gait + phaseOff);
      const idleStep = (!pose.dangle && sitK < 0.5 && !pose.hang && sleepK < 0.5)
        ? Math.pow(Math.max(0, Math.sin(pose.t / 1050 + phaseOff * 6.1 + (far ? 1.7 : 0))), 10) : 0;
      const hangSway = pose.hang ? Math.sin(pose.t / 340 + phaseOff * 6.28) * 3.2 : 0;
      const rel = step.rel * (pose.climb ? 0.92 : 1);
      const lift = step.lift * (pose.climb ? 0.8 : 1);
      const gaitFx = hipX + rel + (far ? -1.6 : 0.8);
      const gaitFy = (far ? 51.1 : 52.4) - lift;
      const idleFx = hipX + idleStep * 1.8 + hangSway + (pose.climb ? (far ? -2.4 : 2.4) : 0)
        + sitK * 2.5
        + (front ? 1 : -1) * (landK * 2.4 + startleK * 1.7 + airK * 2.6)  // splay / tuck
        - sleepK * (front ? 2.4 : -1.2);                                  // feet folded in sleep
      const idleFy = 52.4 - idleStep * 2.6
        + (pose.dangle || pose.hang ? 2.6 + Math.sin(pose.t / 300 + phaseOff * 6.28) * 1.9 : 0)
        - sitK * 1.2 - airK * 3.4 - sleepK * 2.5;
      const fx = idleFx + (gaitFx - idleFx) * blend;
      const fy = idleFy + (gaitFy - idleFy) * blend;
      const hy = hipY + by + sitK * 2.4 + sleepK * 3.4;
      const bow = (2.7 + lift * blend * 0.7) * (front ? 1 : -1);
      const kx = (hipX + fx) / 2 + bow;
      const ky = hy + (fy - hy) * 0.44 - lift * blend * 0.42;
      const ti = far ? 4 : 2, tiD = far ? 5 : 4;
      seg(hipX, hy + 0.8, kx, ky + 0.8, 6.0, P.outline); seg(kx, ky + 0.8, fx, fy - 0.2, 4.3, P.outline);
      seg(hipX, hy, kx, ky, 4.6, toneAt(hipX, ti)); disc(hipX, hy + 0.4, 2.5, toneAt(hipX, ti));
      seg(hipX - 0.6, hy - 1.7, kx - 0.6, ky - 1.7, 2.0, toneAt(hipX, ti - 1));
      seg(hipX + 0.8, hy + 2.2, kx + 0.8, ky + 2.2, 1.8, toneAt(hipX, tiD));
      for (let i = 1; i <= 3; i++) {
        const tx = hipX + (kx - hipX) * i / 4, ty = hy + (ky - hy) * i / 4;
        px(tx - 1.6, ty - 0.5, 3.2, 1.1, toneAt(tx, tiD));
      }
      seg(kx, ky, fx, fy - 1.0, 3.4, toneAt(kx, ti)); disc(kx, ky, 1.9, toneAt(kx, ti));
      seg(kx - 0.8, ky, fx - 0.8, fy - 1.4, 1.4, toneAt(kx, ti - 1));
      // fused toe pads: rear bundle (2 toes) vs front bundle (3 toes),
      // groove between them, tiny claw nubs at the outer tips
      const cd = toneAt(fx, tiD);
      const curl = step.planted ? 0 : Math.min(1, lift / 3.2) * blend;
      const toeY = fy + curl * 1.1, toeIn = curl * 1.6;
      px(fx - 4.9 + toeIn, toeY, 4.3 - toeIn, 2.7, cd);
      px(fx + 0.7, toeY, 4.6 - toeIn, 2.7, cd);
      px(fx - 5.6 + toeIn, toeY + 1.9 - curl, 2.6, 2.0, cd);
      px(fx + 4.5 - toeIn, toeY + 1.9 - curl, 2.6, 2.0, cd);
      px(fx - 1.2 + toeIn * 0.4, toeY + 0.6, 1.1, 2.4, P.outline);       // pad groove
      px(fx - 3.4 + toeIn, toeY + 2.6 - curl * 0.8, 1.0, 1.4, P.outline); // toe split
      px(fx + 2.8 - toeIn, toeY + 2.6 - curl * 0.8, 1.0, 1.4, P.outline);
      px(fx - 6.3 + toeIn * 1.4, toeY + 3.4 - curl * 1.6, 1.4, 1.4, P.outline);
      px(fx + 6.0 - toeIn * 1.4, toeY + 3.4 - curl * 1.6, 1.4, 1.4, P.outline);
      px(fx - 4.5 + toeIn, toeY, 3.7 - toeIn, 1.1, toneAt(fx, ti - 1));
      px(fx + 1.1, toeY, 4.0 - toeIn, 1.1, toneAt(fx, ti - 1));
    };
    foot(52, 35, 0.50, true, true);        // far front  (diagonal B)
    foot(23, 34.5, 0.10, true, false);     // far hind   (diagonal A, offset)

    /* ----- body + head silhouette ----- */
    const aimDip = pose.aim ? 1.0 : 0;
    const sitDrop = 2.6 * sitK + 4.4 * sleepK;
    const headDx = -sleepK * 2.6 + startleK * 0.9;   // head tuck (sleep) / throw-up (startle)
    const headDy = sleepK * 3.4 - startleK * 1.7;
    const puff = (pose.puff || 0) + startleK * 0.55;  // display/startle: throat fan + inflate
    const gulp = pose.gulp || 0;            // swallow bulge travelling down throat
    const outline = [
      [18, 35], [15.5, 29], [17.5, 23],              // tapered hip, diagonal rump
      [23, 18.5], [32, 15.8], [42, 15.2],            // long low back, gentle arch
      [50, 16.4], [54, 19],                          // shoulder -> neck notch
      [55, 13.5], [57.5, 8], [61, 5.8],              // casque rear rise to modest peak
      [64.5, 7.8], [66.5, 12],                       // casque front slope
      [70, 15.5], [74, 18],                          // forehead plane
      [77.5, 20], [80, 22], [79.6, 24.8],            // SHORT blunt snout, nose, mouth
      [76.5, 27], [71.5, 28],                        // recessed chin
      [68, 32], [62, 36],                            // throat fan pouch -> chest
      [53, 38.6], [43, 39.4],                        // belly, shallow sag mid-body
      [34, 38.4], [24, 36.8],                        // belly tucks to hip
    ].map(([x, y]) => {
      const headK = x > 54 ? 1 : x > 44 ? 0.5 : 0.2;
      const fanK = (x > 58 && x < 76 && y > 24) ? 1 : 0;
      const puffY = puff * (y > 25 ? 2.6 : -1.5) * (x > 26 && x < 72 ? 1 : 0.3) + puff * fanK * 2.2;
      const gulpY = gulp * fanK * 2.4;
      // sleep curls the head back/down toward the tail; startle throws it up
      const curlX = -sleepK * (x > 54 ? 2.6 : x > 40 ? 0.8 : 0) + startleK * (x > 54 ? 0.9 : 0);
      const curlY = sleepK * (x > 54 ? 3.4 : x > 40 ? 1.4 : -0.8) - startleK * (x > 54 ? 1.7 : 0.4);
      return [x + lean * headK + puff * fanK * 1.2 + curlX,
              y + by + sitDrop + puffY + gulpY + curlY + (x > 68 ? aimDip : 0)];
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
    for (let y = 1; y <= 54; y++) {
      const s = rowSpan(y + 0.5); spans[y] = s;
      if (s) for (let x = Math.ceil(s[0]); x <= s[1]; x++) {
        if (colTop[x] == null) colTop[x] = y;
        colBot[x] = y;
      }
    }
    const bars = [25, 35, 45];
    for (let y = 1; y <= 54; y++) {
      const span = spans[y]; if (!span) continue;
      const [x0, x1] = span;
      for (let x = Math.floor(x0); x <= x1; x++) {
        const top = colTop[x] == null ? y : colTop[x], bot = colBot[x] == null ? y : colBot[x];
        const yy = y - DROP; // body-relative row: pattern/texture follow the drop
        if (x <= x0 + 0.7 || x >= x1 - 1.3 || y <= top + 0.4 || y >= bot - 0.4) { px(x, y, 1, 1, P.outline); continue; }
        const depth = Math.max(1, bot - top);
        const t = (y - top) / depth;
        let ti = Math.round(t * 4.4 + (((x + y) % 2) ? 0.2 : -0.2));
        if (y === top + 1 && x < 55) ti = Math.min(ti, 1);
        if (y >= bot - 2) ti = Math.max(ti, 4);
        // head planes: casque rear facet dark, front facet lit, snout lit
        if (x >= 55 && yy <= 16) ti += (x < 62 - (yy - 6) * 0.3) ? 1 : -1;
        if (x >= 70 && yy <= 21 && y < top + 4) ti -= 1;
        if (x >= 63 && x < 74 && yy >= 24) ti += 1;  // jaw shade plane
        // overlapping scale rows: crescent shadow at each row's lower edge
        if (yy >= 17 && yy <= 37 && x < 56) {
          const row = (yy / 3.5) | 0, u = (x + (row % 2) * 2.2) % 4.4, v = yy % 3.5;
          if (v > 2.4 && u > 0.3 && u < 4.1) ti += 1;
          else if (v < 0.6 && u > 1.4 && u < 3.0 && hash2(x, yy) < 60) ti -= 1;
        }
        if (x >= 55 && yy <= 17 && ((x + yy * 2) % 6 === 0)) ti += 1;
        if (x >= 55 && yy <= 12 && hash2(x, yy) < 24) ti -= 1;
        const hs = hash2(x * 3, y * 3);
        if (hs < 3) ti -= 1; else if (hs > 97) ti += 1;
        let c = toneAt(x, ti);
        // flank barring (slanted) / spots when pattern flips
        if (yy >= 18 && yy <= 37 && x < 56) {
          for (const bx of bars) {
            const slant = (yy - 27) * 0.15;
            const half = 1.9 - Math.abs(yy - 27) * 0.04;
            const d = Math.abs(x - (bx + slant));
            if (patK > 0.5) {
              const sd = ((x - bx) / 3.3) ** 2 + ((yy - 23) / 3.1) ** 2;
              const sd2 = ((x - bx - 2) / 2.5) ** 2 + ((yy - 31) / 2.5) ** 2;
              if (sd < 1 || sd2 < 1) c = P.bar;
            } else if (d < half && hash2(bx | 0, yy) > 14) c = d > half - 1.0 ? P.barDeep : P.bar;
            const sd = ((x - bx - slant) / 1.7) ** 2 + ((yy - 27) / 2.7) ** 2;
            if (sd < 1) c = P.spot;
          }
        }
        // pale lateral stripe + dot row
        if (x >= 18 && x <= 54) {
          const sy = 28 + Math.round(Math.sin((x - 18) / 36 * Math.PI) * 1.5);
          if (yy === sy && x % 10 !== 9) c = P.stripe;
          if (yy === sy + 2 && x % 6 === 2) c = P.stripe;
        }
        // belly plates
        if (x < 58 && y >= bot - 5 && yy > 32 && !(y === bot - 5 && (x % 2 === 0))) {
          c = (yy % 3 === 0 || x % 5 === 0) ? P.bellyShade : P.belly;
          if (y >= bot - 2) c = P.bellyShade;
        }
        // throat fan pleats
        if (x >= 60 && x <= 71 && yy >= 28 && yy <= 36 && ((x - yy) % 4 === 0)) c = P.bar;
        px(x, y, 1, 1, c);
      }
    }
    // dorsal crest: distinct serrated triangles swept back along the spine
    for (let i = 0; i < 11; i++) {
      const x = 18.5 + i * 3.35, topY = (colTop[Math.round(x)] == null ? 17 : colTop[Math.round(x)]);
      const hgt = (2.2 + Math.sin(i / 10 * Math.PI) * 1.8 + (pose.flash ? 1.2 : 0)
        + Math.sin(pose.t / 720 + i * 0.9) * 0.25) * (1 - sleepK * 0.45) + startleK * 1.7;
      for (let r = 0; r < hgt; r++) {
        const w = Math.max(1.0, 3.4 - r * 1.05);
        px(x + (3.4 - w) / 2 - r * 0.45, topY - 1 - r, w, 1, r > hgt - 1.4 ? P.outline : P.crest);
      }
      px(x + 0.3, topY - 1, 1, Math.max(1, hgt - 1.2), toneAt(x, 1));
    }
    // casque ridge: lit crest line peak -> forehead, dark rear edge
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      px(61.5 + k * 9 + lean + headDx, 7.2 + k * k * 9.5 + by + sitDrop + headDy, 1.6, 1.3, toneAt(66, 0));
      px(60.6 - k * 4.6 + lean * 0.8 + headDx, 7.6 + k * 7.5 + by + sitDrop + headDy, 1.4, 1.3, P.outline);
    }
    // throat fan membrane: a pleated dewlap drops under the chin on display
    if (puff > 0.12) {
      for (let x = 59; x <= 72; x++) {
        const botY = colBot[Math.round(x + lean + headDx)] == null ? 35 + by + sitDrop : colBot[Math.round(x + lean + headDx)];
        const depth = puff * Math.max(0, 6.2 - Math.abs(x - 65.5) * 0.62);
        if (depth < 0.8) continue;
        px(x + lean + headDx, botY - 0.5, 1.7, depth, (x % 3 === 0) ? P.barDeep : toneAt(x, 1));
        px(x + lean + headDx, botY + depth - 1.2, 1.7, 1.2, P.outline);
      }
    }
    // gular crest: serrated throat fan edge, flares with puff
    const fan = (pose.flash ? 4.8 : 3.0) + puff * 2.4;
    for (let i = 0; i < 8; i++) {
      const x = 59.5 + i * 1.75 + lean + headDx, botY = (colBot[Math.round(x)] == null ? 35 : colBot[Math.round(x)]);
      const hgt = fan - Math.abs(i - 3.5) * 0.5;
      px(x, botY, 1.5, hgt, P.crest); px(x, botY + hgt - 1, 1.5, 1, P.outline);
    }
    // mouth line (long, chameleon grin), jaw shade, nostril, canthal ridge
    const mx = 79.6 + lean + headDx, my = 24.8 + by + sitDrop + headDy + aimDip;
    for (let i = 0; i < 10; i++) px(mx - i, my - Math.sin(i / 10 * Math.PI) * 1.1, 1.2, 1.2, P.outline);
    px(mx - 9.5, my + 1.7, 8.5, 1, toneAt(mx - 4, 4));
    if (pose.mouthOpen) { px(mx - 7.2, my + 1, 7.4, 3.4, '#7c2d3e'); px(mx - 2.0, my + 2.4, 2.6, 2.0, TONGUE); px(mx - 7.2, my + 3.9, 7.4, 1, P.outline); }
    else if (pose.mouth === 'smile') {
      // open grin + upturned corner: happy
      px(mx - 6.4, my + 0.9, 6.2, 2.2, '#7c2d3e'); px(mx - 4.6, my + 2.2, 3.4, 1.4, TONGUE);
      px(mx - 6.4, my + 3.0, 6.2, 1, P.outline); px(mx - 10.6, my - 1.9, 1.7, 1.7, P.outline); px(mx - 9.6, my - 1.0, 1.5, 1.5, P.outline);
    } else if (pose.mouth === 'o') {
      disc(mx - 3.4, my + 1.7, 2.1, P.outline); disc(mx - 3.4, my + 1.7, 1.45, '#7c2d3e'); px(mx - 4.1, my + 2.2, 1.6, 1.2, TONGUE);
    } else if (pose.mouth === 'yawn') {
      disc(mx - 4.4, my + 2.4, 3.2, P.outline); disc(mx - 4.4, my + 2.4, 2.5, '#7c2d3e');
      px(mx - 6.2, my + 3.8, 3.8, 1.7, TONGUE); px(mx - 7.2, my + 5.6, 6.4, 1.1, P.outline);
    } else if (pose.mouth === 'flat') {
      px(mx - 9.5, my + 0.3, 9.5, 1.4, P.outline);   // focused: set jaw, no grin curve
    }
    // blush: dithered coral cheek patch (happy / poked / shade-napping)
    if (pose.blush) {
      for (let bx2 = 61; bx2 <= 67; bx2++) for (let by2 = 26; by2 <= 28; by2++) {
        if (hash2(bx2 * 3, by2 * 7) < 44) px(bx2 + lean + headDx, by2 + by + sitDrop + headDy, 1.5, 1.3, '#ff9d8a');
      }
    }
    px(mx - 2.4, my - 3.6, 1.6, 1.6, P.outline);
    for (let i = 0; i < 6; i++) px(mx - 3 - i * 1.5, my - 5.2 - i * 0.9, 1.5, 1.2, toneAt(mx, 0));
    // neck crease + jaw plane line
    for (let i = 0; i < 12; i++) px(54.6 + Math.sin(i / 11 * Math.PI) * 1.5 + lean * 0.5 + headDx * 0.5, 18 + i * 1.4 + by + sitDrop + headDy * 0.6, 1.3, 1.5, toneAt(55, 5));
    for (let i = 0; i < 8; i++) px(63 + i * 1.5 + lean + headDx, 25.8 - Math.sin(i / 7 * Math.PI) * 1.2 + by + sitDrop + headDy + aimDip * 0.5, 1.5, 1.2, toneAt(67, 4));

    /* ----- turret eyes, the real anatomy -----
     * Side view shows ONE near turret: a conical, scale-covered dome
     * fused to the head, with only a SMALL central aperture — a dark
     * pupil hole ringed by a scaly eyelid. There is no eyeball: no
     * white, no big amber iris. The turret "rotates" by the aperture
     * travelling within the cone while the concentric scale rings and
     * apex shading follow it. The far turret is mostly occluded by the
     * casque — just a small shadowed cone tip peeking behind it, never
     * a paired second eyeball. Blink/sleep = the aperture closes;
     * surprised = it widens; focused = it constricts under a brow lid. */
    const eye = (ex, ey, r, look, lid, far) => {
      const base = far ? 4 : 3, lit = far ? 2 : 1, hi = far ? 1 : 0, deep = far ? 5 : 4;
      // cone body: outline dropped for a soft underside, then scaled dome
      disc(ex, ey + 0.9, r + 1.1, P.outline);
      disc(ex, ey, r + 0.7, toneAt(ex, base));
      // apex: where the aperture sits; travels inside the cone with gaze
      const ax = ex + look.x * r * 0.36, ay = ey + look.y * r * 0.36;
      // directional shading: lit cap toward the apex, shadow opposite
      disc(ex - r * 0.18 + look.x * r * 0.14, ey - r * 0.3 + look.y * r * 0.14, r * 0.74, toneAt(ex, lit));
      disc(ex - r * 0.34 + look.x * r * 0.1, ey - r * 0.46 + look.y * r * 0.1, r * 0.4, toneAt(ex, hi));
      // scale texture over the whole cone (deterministic granules),
      // denser/darker toward the rim — camouflage tones throughout
      for (let gy = -r; gy <= r; gy += 1.7) {
        for (let gx = -r; gx <= r; gx += 1.7) {
          const d = Math.hypot(gx, gy);
          if (d > r - 0.4 || d < r * 0.34) continue;
          const hsh = hash2(Math.round(ex + gx) * 3, Math.round(ey + gy) * 5);
          if (hsh < 34) px(ex + gx, ey + gy, 1.5, 1.5, toneAt(ex, d > r * 0.72 ? deep : base));
          else if (hsh > 88) px(ex + gx, ey + gy, 1.4, 1.4, toneAt(ex, lit));
        }
      }
      // concentric scale rings around the apex — they move with gaze,
      // which is what makes the turret read as rotating
      for (const rr of [0.58, 0.82]) {
        for (let a = 0; a < Math.PI * 2; a += 0.3) {
          const rx = ax + Math.cos(a) * r * rr, ry = ay + Math.sin(a) * r * rr;
          if (Math.hypot(rx - ex, ry - ey) > r - 0.3) continue;
          if (hash2(Math.round(rx * 2), Math.round(ry * 2)) < 62)
            px(rx, ry, 1.4, 1.4, toneAt(ex, Math.sin(a) > 0.25 ? deep : base));
        }
      }
      // rim scales: bumpy outline of the cone
      for (let a = 0; a < Math.PI * 2; a += 0.26) {
        const rx = ex + Math.cos(a) * (r - 0.2), ry = ey + Math.sin(a) * (r - 0.2);
        px(rx, ry, 1.6, 1.6, ((a * 3) | 0) % 2 ? toneAt(ex, base) : toneAt(ex, deep));
      }
      const pupilK = pose.pupilK || 1;
      if (lid > 0.8) {
        // closed: aperture shut, curved lid seam over the cone apex
        for (let a = Math.PI * 0.1; a <= Math.PI * 0.9; a += 0.14)
          px(ax + Math.cos(a) * r * 0.44, ay + Math.sin(a) * r * 0.3 - r * 0.05, 1.8, 1.8, P.outline);
        px(ax - r * 0.42, ay - r * 0.3, r * 0.84, 1.3, toneAt(ex, base));
      } else {
        // eyelid ring: a circlet of lid scales around the opening.
        // It shrinks as the lid closes (blink = aperture closes).
        const open = Math.max(0.12, 1 - lid * 0.88);
        const ringR = Math.max(far ? 1.05 : 1.5, r * (far ? 0.33 : 0.4) * Math.min(1.18, pupilK) * (0.55 + 0.45 * open));
        for (let a = 0; a < Math.PI * 2; a += 0.24) {
          const rx = ax + Math.cos(a) * ringR, ry = ay + Math.sin(a) * ringR * (0.45 + 0.55 * open);
          px(rx, ry, 1.7, 1.7, ((a * 4) | 0) % 2 ? toneAt(ex, deep) : toneAt(ex, base));
        }
        // the aperture itself: small dark hole, thin amber rim inside
        // the lid ring, black pupil at the centre. Surprised widens it
        // (pupilK), focused constricts it — never a cartoon eyeball.
        const apR = Math.max(far ? 0.5 : 0.9, r * (far ? 0.17 : 0.26) * pupilK * open);
        disc(ax, ay, apR + (far ? 0.35 : 0.7), P.outline);
        if (!far) disc(ax, ay, apR, '#b97e26');            // thin iris rim, near eye only
        disc(ax, ay, Math.max(0.55, apR * 0.68), far ? P.outline : '#160f06'); // pupil hole
        if (!far && r > 4) px(ax - apR * 0.55, ay - apR * 0.7, 1.1, 1.1, '#fff3d6'); // pin glint
        if (lid > 0.08) {
          // droop: lid scales creep down over the top of the aperture
          const droopH = lid * ringR * 1.15;
          for (let gx = -ringR; gx <= ringR; gx += 1.5) {
            const edge = Math.sqrt(Math.max(0, ringR * ringR - gx * gx));
            px(ax + gx, ay - edge - 0.6, 1.6, Math.min(droopH, edge + droopH * 0.4), toneAt(ex, base));
          }
        }
        if (r > 4 && pose.expr === 'focused') {
          // determined slanted brow-lid over the turret
          for (let i = -r; i <= r; i += 1.4) {
            const edgeY = ey - r * 0.98 + ((i + r) / (2 * r)) * r * 0.3;
            px(ex + i, ey - r - 0.6, 1.7, Math.max(1, edgeY - (ey - r - 0.6)), toneAt(ex, base));
            px(ex + i, edgeY, 1.7, 1.2, P.outline);
          }
        }
        if (r > 4 && pose.expr === 'happy') {
          // happy squint: lower lid rises in a ∩ arc under the aperture
          for (let a = Math.PI * 1.08; a <= Math.PI * 1.92; a += 0.13)
            px(ax + Math.cos(a) * ringR * 1.25, ay + Math.sin(a) * ringR * 0.72 + ringR * 0.85, 1.6, 1.6, P.outline);
          px(ax - ringR * 1.1, ay + ringR * 0.95, ringR * 2.2, r * 0.3, toneAt(ex, lit));
        }
      }
    };
    // far turret: small, shadowed, mostly behind the casque slope —
    // only its cone tip peeks out; drawn first so the casque ridge
    // line (below) overlaps its front edge
    eye(54.6 + lean * 0.6 + headDx * 0.8, 11.6 + by + sitDrop + headDy * 0.9, 2.5, pose.eyeB, pose.lidB, true);
    // near turret: the one eye of the side view
    eye(67 + lean + headDx, 18.2 + by + sitDrop + headDy + aimDip * 0.6, 6.6, pose.eyeA, pose.lidA, false);
    for (let i = 0; i < 7; i++) px(62 + i * 1.6 + lean + headDx, 12 - Math.sin(i / 6 * Math.PI) * 1.3 + by + sitDrop + headDy, 1.7, 1.3, toneAt(66, 0));

    /* ----- near legs over body (front leg raises to hold the leaf) ----- */
    if (pose.armUp) {
      const k = pose.armK == null ? 1 : pose.armK;
      const sx2 = 55 + lean, sy2 = 35 + by + sitDrop;
      // one front foot, three verbs: hold the leaf / scratch the casque / stretch forward
      let tx2 = 64 + lean, ty2 = 17 + by;
      if (pose.armMode === 'scratch') { tx2 = 58.5 + lean + Math.sin(pose.t / 52) * 1.7; ty2 = 10.5 + by + sitDrop + Math.cos(pose.t / 52) * 1.3; }
      else if (pose.armMode === 'stretch') { tx2 = 75 + lean; ty2 = 49.5; }
      const hx = sx2 + (tx2 - sx2) * k, hy2 = sy2 + (ty2 - sy2) * k + Math.sin(pose.t / 520) * 0.7 * k;
      const ex2 = (sx2 + hx) / 2 + 4.5 * k, ey2 = (sy2 + hy2) / 2 + 2;
      seg(sx2, sy2 + 0.8, ex2, ey2 + 0.8, 6.2, P.outline); seg(ex2, ey2 + 0.8, hx, hy2 + 0.8, 4.6, P.outline);
      seg(sx2, sy2, ex2, ey2, 4.8, toneAt(sx2, 2)); seg(ex2, ey2, hx, hy2, 3.5, toneAt(sx2, 2));
      seg(sx2 - 1, sy2 - 1, ex2 - 1, ey2 - 1, 1.7, toneAt(sx2, 1));
      px(hx - 3.6, hy2 - 1.8, 3.6, 2.8, toneAt(hx, 4));   // toe pads gripping the stem
      px(hx + 0.8, hy2 - 1.8, 3.6, 2.8, toneAt(hx, 4));
      px(hx - 0.9, hy2 - 3.2, 2.2, 1.9, toneAt(hx, 3));
    } else foot(55, 36, 0, false, true);          // near front (diagonal A)
    foot(26, 35.5, 0.60, false, false);    // near hind  (diagonal B, offset)
  }

  /* ---------- canvas & matter ---------- */
  const canvas = document.createElement('canvas');
  canvas.className = 'pawge-pixel-canvas';
  canvas.setAttribute('data-pawge-ignore', 'true');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;z-index:998;pointer-events:none;image-rendering:pixelated';
  document.body.appendChild(canvas);
  if (!document.getElementById('pawge-pixel-styles')) {
    const style = document.createElement('style');
    style.id = 'pawge-pixel-styles';
    style.textContent = '.pawge-pixel-bubble{position:fixed;z-index:1000;pointer-events:none;font-weight:800;letter-spacing:.02em;font-size:13.5px;line-height:1.25;background:#fff;color:#263238;border:3px solid #263238;padding:6px 12px 7px;box-shadow:4px 4px 0 #263238;opacity:0;transition:opacity .14s ease,transform .18s cubic-bezier(.2,1.6,.4,1);transform:translateY(4px) scale(.92);white-space:nowrap;max-width:calc(100vw - 16px);text-align:center}.pawge-pixel-bubble::after{content:"";position:absolute;left:50%;bottom:-9px;width:10px;height:10px;background:#fff;border-right:3px solid #263238;border-bottom:3px solid #263238;transform:translateX(-50%) rotate(45deg)}';
    (document.head || document.documentElement).appendChild(style);
  }
  const ctx = canvas.getContext('2d');
  function resize() { canvas.width = innerWidth; canvas.height = innerHeight; }
  addEventListener('resize', resize, { signal }); resize();

  const particles = [], stains = [];
  const STAMPS = {
    leaf: ['00011', '00111', '01110', '11100', '11000'],
    leafB: ['010', '111', '010'],
    bit: ['11', '11'], speck: ['1'],
    drop: ['010', '111', '111', '010'],
    star: ['00100', '01110', '11111', '01010', '10001'],
    chip: ['0110', '1111', '1110', '0110'],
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
  const platformSelector = options.platformSelector
    || (pack && pack.platformSelector)
    || '[data-platform], h1, h2, h3, h4, pre, blockquote, article, figure, img, table, button, [role="tab"], nav a, li';
  function platforms() {
    if (world && typeof world.getPlatforms === 'function') {
      return world.getPlatforms();
    }
    const list = [];
    const seen = new Set();
    document.querySelectorAll(platformSelector).forEach((el) => {
      if (seen.has(el) || el.closest('[data-pawge-ignore]')) return;
      if (el.closest('form, [data-pawge-zone]')) return; // never perch on form/privacy areas
      seen.add(el);
      // Visible-surface gate (shared with core perception): stand only
      // on a top a human can see; climb only a visibly solid side.
      // Text glyphs are a perch, never a wall; transparent wrappers
      // are not platforms at all.
      const textStand = /^(H1|H2|H3|H4|PRE|BLOCKQUOTE|LI|BUTTON|A)$/.test(el.tagName)
        || el.getAttribute('role') === 'tab';
      const surface = assessVisibleSurface(el, { textStand });
      if (!surface) return;
      const r = surface.rect;
      if (r.width < 60 || r.height < 18) return;
      list.push({
        el, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height,
        climbLeft: surface.climbLeft, climbRight: surface.climbRight,
        surface: surface.reason,
      });
    });
    // Dedupe coincident tops (figure wrapping its img): keep the
    // tighter surface.
    return list.filter((q, i) => !list.some((o, j) => j !== i
      && Math.abs(o.y - q.y) <= 4 && Math.abs(o.x - q.x) <= 8
      && (o.h < q.h || (o.h === q.h && j < i))));
  }
  function visibleWalls(dest) {
    const walls = [];
    if (dest.climbLeft) walls.push(dest.x - 16);
    if (dest.climbRight) walls.push(dest.x + dest.w + 16);
    return walls;
  }
  function parseColor(css) {
    const m = /rgba?\(([^)]+)\)/.exec(css || ''); if (!m) return null;
    const p = m[1].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.some(Number.isNaN)) return null;
    return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 };
  }
  const over = (fg, bg) => fg.a >= 1 ? fg.rgb : mix(bg, fg.rgb, Math.max(0, Math.min(1, fg.a)));
  // every color stop of a gradient (computed style normalizes to rgb/rgba)
  function gradientColor(bgImage) {
    if (!bgImage || !/gradient\(/.test(bgImage)) return null;
    const stops = [...bgImage.matchAll(/rgba?\([^)]+\)/g)]
      .map((m) => parseColor(m[0])).filter((c) => c && c.a > 0.05);
    if (!stops.length) return null;
    const w = stops.reduce((n, c) => n + c.a, 0);
    return stops.reduce((acc, c) => acc.map((v, i) => v + c.rgb[i] * c.a / w), [0, 0, 0]);
  }
  // dominant color of an image/canvas/video/svg: small offscreen draw,
  // saturation-weighted bucket vote so a colorful subject beats backdrop.
  const imgColorCache = new WeakMap();
  function imageColor(el) {
    const src = el.currentSrc || el.src || '';
    const hit = imgColorCache.get(el);
    if (hit && hit.src === src) return hit.rgb;
    let rgb = null;
    try {
      const c = document.createElement('canvas'); c.width = 24; c.height = 24;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(el, 0, 0, 24, 24);
      const d = g.getImageData(0, 0, 24, 24).data;
      const buckets = new Map(); let tr = 0, tg = 0, tb = 0, tn = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 128) continue;
        const px = [d[i], d[i + 1], d[i + 2]];
        tr += px[0]; tg += px[1]; tb += px[2]; tn++;
        const key = px.map((v) => v >> 5).join(',');
        const sat = rgbHsl(px)[1];
        const b = buckets.get(key) || { w: 0, r: 0, g: 0, b: 0 };
        const wgt = 0.35 + sat; b.w += wgt; b.r += px[0] * wgt; b.g += px[1] * wgt; b.b += px[2] * wgt;
        buckets.set(key, b);
      }
      if (tn) {
        let best = null;
        for (const b of buckets.values()) if (!best || b.w > best.w) best = b;
        const dom = [best.r / best.w, best.g / best.w, best.b / best.w];
        rgb = mix(dom, [tr / tn, tg / tn, tb / tn], 0.35); // dominant, averaged
      }
    } catch (_) { rgb = null; } // tainted / not loaded yet: caller falls back
    if (rgb) imgColorCache.set(el, { src, rgb });
    return rgb;
  }
  // background-image: url(...) loads async; re-adopt once it lands.
  const bgImgCache = new Map();
  function bgImageColor(bgImage) {
    const m = /url\(["']?([^"')]+)["']?\)/.exec(bgImage || '');
    if (!m) return null;
    if (bgImgCache.has(m[1])) return bgImgCache.get(m[1]);
    bgImgCache.set(m[1], null);
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => { bgImgCache.set(m[1], imageColor(im)); };
    im.src = m[1];
    return null;
  }
  /**
   * Dominant color of ANY element it stands on. Candidates compete by
   * coverage x saturation: the element's own surface (bg composited over
   * ancestors, gradient stops, bg image), its border and text, a media
   * child (image average), and saturated descendant accents (a coral
   * button inside a white card tints, never replaces, the card color).
   */
  function sampleElementColor(el) {
    if (!el) return NATURAL.slice();
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const area = Math.max(1, rect.width * rect.height);
    const cands = []; // {rgb, w}
    const add = (rgb, w, src) => { if (rgb && w > 0) cands.push({ rgb, w, src }); };
    // media: the picture IS the surface
    const media = /^(IMG|CANVAS|VIDEO)$/.test(el.tagName) ? el
      : el.querySelector(':scope > img, :scope > canvas, :scope > video, :scope > picture img');
    if (media) {
      const mr = media.getBoundingClientRect();
      add(imageColor(media), 0.25 + 2.2 * Math.min(1, (mr.width * mr.height) / area));
    }
    // own surface: gradient / bg-image over bg color over ancestor chain
    let surface = null;
    const grad = gradientColor(cs.backgroundImage);
    const bgImg = grad ? null : bgImageColor(cs.backgroundImage);
    const ownBg = parseColor(cs.backgroundColor);
    if (grad || bgImg) surface = grad || bgImg;
    if (ownBg && ownBg.a > 0.03) surface = surface ? over({ rgb: surface, a: 0.85 }, ownBg.rgb) : null;
    if (!surface || (ownBg && ownBg.a < 1)) {
      let anc = el.parentElement, under = null;
      while (anc && !under) {
        const acs = getComputedStyle(anc);
        under = gradientColor(acs.backgroundImage) || bgImageColor(acs.backgroundImage);
        const abg = parseColor(acs.backgroundColor);
        if (!under && abg && abg.a > 0.03) under = abg.rgb;
        anc = anc.parentElement;
      }
      under = under || [255, 255, 255];
      surface = surface ? surface : (ownBg && ownBg.a > 0.03 ? over(ownBg, under) : under);
    }
    const surfaceSat = rgbHsl(surface)[1] * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, rgbHsl(surface)[2])));
    const ownSurface = Boolean(grad || bgImg || (ownBg && ownBg.a > 0.5));
    // an inherited backdrop (transparent heading/li) is not the element's
    // own color — its text is. Only an owned surface dominates.
    add(surface, media ? 0.35 : ownSurface ? 1.6 : 0.35, 'surface');
    // border + text: what a heading/button actually shows
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const bw = parseFloat(cs[`border${side}Width`]) || 0;
      const bc = parseColor(cs[`border${side}Color`]);
      if (bw > 0 && bc && bc.a > 0.1) add(over(bc, surface), 0.22 + Math.min(0.5, bw / 6), 'accent');
    }
    const fg = parseColor(cs.color);
    const isTexty = /^(H1|H2|H3|H4|H5|H6|A|BUTTON|LI|BLOCKQUOTE|PRE|TD|TH)$/.test(el.tagName)
      || (el.textContent || '').trim().length > 0;
    if (fg && fg.a > 0.1) add(over(fg, surface), isTexty ? 0.85 : 0.25, 'text');
    // descendant accents, area-weighted (bounded scan)
    let accentW = 0;
    const kids = el.querySelectorAll('*');
    for (let i = 0; i < Math.min(kids.length, 48); i++) {
      const k = kids[i];
      if (k.closest('[data-pawge-ignore]')) continue;
      const kcs = getComputedStyle(k);
      const kr = k.getBoundingClientRect();
      const frac = Math.min(1, (kr.width * kr.height) / area);
      if (frac < 0.01) continue;
      const kGrad = gradientColor(kcs.backgroundImage);
      const kBg = parseColor(kcs.backgroundColor);
      const kCol = kGrad || (kBg && kBg.a > 0.5 ? kBg.rgb : null);
      if (kCol && rgbHsl(kCol)[1] * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, rgbHsl(kCol)[2]))) > 0.18) { add(kCol, 1.6 * Math.sqrt(frac), 'accent'); accentW += frac; }
    }
    // box-shadow color is part of how the element reads (coral quote shadow)
    const shadow = parseColor((cs.boxShadow || '').match(/rgba?\([^)]+\)/)?.[0]);
    if (shadow && shadow.a > 0.1) add(over(shadow, surface), 0.55, 'accent');
    // score: coverage, boosted when saturated and the surface is neutral.
    // Effective saturation fades near white/black, where hue is meaningless
    // (cream paper must not read as saturated amber).
    const effSat = (rgb) => { const [, ss, ll] = rgbHsl(rgb); return ss * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, ll))); };
    let best = null, bestScore = -1;
    for (const c of cands) {
      const sat = effSat(c.rgb);
      const score = c.w * (0.55 + sat) * (surfaceSat < 0.18 && sat > 0.18 ? 1.5 : 1);
      if (score > bestScore) { bestScore = score; best = c; }
    }
    let pick = best ? best.rgb : surface;
    // an accent winner on a neutral surface reads as a tint of that surface
    if (best && best.src === 'accent' && surfaceSat < 0.18 && !media) pick = mix(surface, pick, 0.62);
    const [h, s, l] = rgbHsl(pick);
    const sOut = s < 0.06 ? s : Math.max(0.16, Math.min(0.8, s * (0.15 + 0.85 * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, l))))));
    return hslRgb(h, sOut, Math.max(0.24, Math.min(0.66, l)));
  }

  /* ---------- pet & brain ---------- */
  const pet = {
    x: innerWidth - 190, y: 320, vx: 0, vy: 0, dir: -1, state: 'idle', plat: null,
    targetX: 0, t: 0, nextThink: 0, castAt: performance.now() + 18000, lastSkill: null,
    gait: 0, gaitBlend: 0, walkV: 0, turnT: 0, turnTo: null,
    fromX: 0, fromY: 0, toX: 0, toY: 0, dur: 0, climbPlat: null,
    mood: 'normal', moodUntil: 0, idleSince: performance.now(),
    eyeA: { x: 0.4, y: 0 }, eyeB: { x: -0.5, y: -0.2 },
    eyeBT: 0, lidA: 0, lidB: 0, blinkAt: performance.now() + 2200,
    color: NATURAL.slice(), colorTarget: NATURAL.slice(),
    flashUntil: 0, flashStrength: 1, startleUntil: 0, groundY: 320, drag: null, pendingJump: null,
    sleepAt: 0, route: null, routeAt: 0, legAfter: null, squash: 0,
    act: null, actT: 0, actDur: 0, actAt: performance.now() + 5000, lastAct: null,
    sitUntil: 0, sitK: 0, sleepK: 0, sleepKind: null, sleepUntil: 0, zzzAt: 0,
    pokeT: 0, pokeCount: 0, pokeAt: 0, landT: 0, gazeUntil: 0, gazeDir: 0,
  };
  const bubble = document.createElement('div');
  bubble.className = 'pawge-pixel-bubble'; bubble.setAttribute('data-pawge-ignore', 'true'); document.body.appendChild(bubble);
  let bubbleUntil = 0;
  function say(text, ms) { if (!speechOn) return; bubble.textContent = text; bubble.style.opacity = 1; bubble.style.transform = 'translateY(0) scale(1)'; bubbleUntil = performance.now() + (ms || 1500); }
  function setMood(m, ms) { pet.mood = m; pet.moodUntil = performance.now() + ms; }
  // Camouflage is cast, not ambient: only the camo skill changes the
  // resident color (to the current surroundings); it then persists
  // until the next cast or an explicit reset. Default is green.
  function castCamoColor() { pet.colorTarget = sampleElementColor(pet.plat && pet.plat.el); }
  function resetColor() { pet.colorTarget = NATURAL.slice(); }

  /* ---------- rest / sleep / idle acts ----------
   * Sit-rest between routes; curled sleep at night (23:00-06:00 local,
   * after 12s without interaction) and a nap after 75s untouched.
   * Poke, drag, fast scroll, a cast, or the cursor coming close all
   * wake it (groggy stretch first). Idle acts fill the pauses between
   * routes so standing still still reads alive. */
  let lastInteractT = performance.now();
  const isNight = () => nightOverride != null ? nightOverride : (() => { const h = new Date().getHours(); return h >= 23 || h < 6; })();
  const ACT_DUR = { look: 95, yawn: 105, puff: 120, stretch: 115, scratch: 95 };
  function startAct(name) {
    if (!ACT_DUR[name]) return;
    pet.act = name; pet.actT = 0; pet.actDur = ACT_DUR[name]; pet.lastAct = name;
    if (name === 'puff') setMood('display', 2000);
    if (name === 'yawn') setMood('sleepy', 1750);
  }
  function enterSit(ms) {
    if (pet.state !== 'idle' && pet.state !== 'sit') return;
    pet.state = 'sit'; pet.act = null; pet.route = null;
    pet.sitUntil = performance.now() + (ms || 5200 + Math.random() * 4200);
  }
  function enterSleep(kind, ms) {
    if (pet.state !== 'idle' && pet.state !== 'sit') return;
    pet.state = 'sleep'; pet.act = null; pet.route = null; pet.sleepKind = kind;
    pet.sleepUntil = performance.now() + (ms || (kind === 'night' ? 1e12 : 45000 + Math.random() * 30000));
    pet.zzzAt = 0; setMood('sleepy', 1e9); say('z z', 2000);
  }
  function wake() {
    if (pet.state !== 'sleep' && pet.state !== 'sit') return false;
    const wasSleep = pet.state === 'sleep';
    pet.state = 'idle'; pet.idleSince = performance.now();
    pet.nextThink = performance.now() + 2800;
    pet.actAt = performance.now() + 1000;
    if (wasSleep) { pet.sleepKind = null; setMood('sleepy', 1900); startAct('stretch'); }
    return wasSleep;
  }
  function pokeReact() {
    const now = performance.now();
    if (now - pet.pokeAt > 4200) pet.pokeCount = 0;
    pet.pokeAt = now; pet.pokeCount++; pet.pokeT = 26; pet.act = null;
    pet.eyeA = { x: 0, y: -0.4 }; pet.eyeB = { x: 0, y: -0.4 };
    pet.flashUntil = now + 650; pet.flashStrength = 0.35; pet.squash = Math.max(pet.squash, 0.7);
    pet.state = 'idle'; pet.idleSince = now;
    if (pet.pokeCount >= 3) {
      // poked once too often: throat-fan display, then it walks off
      pet.pokeCount = 0; setMood('display', 2400); say('…！', 1100);
      const plats = visiblePlats().filter((q) => !pet.plat || q.el !== pet.plat.el);
      if (plats.length) {
        plats.sort((a, b) => Math.hypot(b.x + b.w / 2 - pet.x, b.y - pet.y) - Math.hypot(a.x + a.w / 2 - pet.x, a.y - pet.y));
        const dest = plats[0];
        pet.route = { dest, destX: clamp(pet.x, dest.x + 56, dest.x + dest.w - 56) };
        pet.nextThink = now + 1e9; pet.routeAt = now + 650;
      } else pet.nextThink = now + 2400;
    } else {
      setMood('happy', 1500); say(['♪', '!', '…♪'][Math.random() * 3 | 0], 900);
      spawn(pet.x, pet.y - 56, 'leafB', 9, 1.7, ['#58b368', CORAL], 2.2);
      pet.nextThink = Math.max(pet.nextThink, now + 1900);
    }
  }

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
  const getLocale = () => options.locale
    || (document.documentElement.lang && document.documentElement.lang.startsWith('zh') ? 'zh-CN' : 'en');
  const SKILLS = {};
  const SKILL_ALIAS = {};
  for (const s of (pack && Array.isArray(pack.skills) ? pack.skills : [])) {
    const verb = s.verb || s.id;
    SKILLS[verb] = {
      id: s.id,
      verb,
      raw: s,
      getName: () => {
        const loc = getLocale();
        return (s.line && (s.line[loc] || s.line.en))
          || ((s.name && (s.name[loc] || s.name.en)) || verb) + (loc === 'zh-CN' ? '！' : '!');
      },
    };
    SKILL_ALIAS[s.id] = verb;
    SKILL_ALIAS[verb] = verb;
  }

  /* ---------- host DOM touch safety + privacy / modal guards ---------- */
  const activeHostTouches = new Set();
  function canTouchHostEl(el) {
    if (fxMode !== 'real' || reduced || !el || !el.isConnected) return false;
    const ae = document.activeElement;
    if (ae && ae !== document.body && (ae === el || el.contains(ae))) return false;
    try { if (el.matches(':hover, :active')) return false; } catch (_) {}
    if (el.closest('form, [data-pawge-zone], [data-pawge-ignore]')) return false;
    if (el.querySelector && el.querySelector('input, textarea, select, [data-pawge-zone]')) return false;
    return true;
  }
  function touchHostStyle(el, prop, value, transitionCss, restoreDelayMs = 0) {
    if (!canTouchHostEl(el)) return null;
    const origProp = el.style[prop] || '';
    const origTrans = el.style.transition || '';
    let restored = false;
    let timer = 0;
    let transTimer = 0;
    const restore = () => {
      if (restored) return;
      restored = true;
      clearTimeout(timer);
      clearTimeout(transTimer);
      activeHostTouches.delete(entry);
      if (!el.isConnected) return;
      el.style[prop] = origProp;
      transTimer = setTimeout(() => {
        if (!el.isConnected) return;
        el.style.transition = origTrans;
        if (el.style.length === 0) el.removeAttribute('style');
      }, 260);
    };
    const entry = { restore };
    activeHostTouches.add(entry);
    if (transitionCss) el.style.transition = transitionCss;
    el.style[prop] = value;
    if (restoreDelayMs > 0) timer = setTimeout(restore, restoreDelayMs);
    return entry;
  }
  function restoreAllHostTouches() {
    for (const t of [...activeHostTouches]) t.restore();
  }
  function isSensitiveFocused() {
    if (world && typeof world.isSensitiveFocused === 'function') {
      return Boolean(world.isSensitiveFocused());
    }
    const ae = document.activeElement;
    if (!ae || ae === document.body) return false;
    if (ae.matches && ae.matches('input[type="password"], [autocomplete^="cc-"], [data-pawge-zone], [data-pawge-zone] *')) return true;
    const cls = `${ae.name || ''} ${ae.id || ''} ${ae.placeholder || ''}`.toLowerCase();
    return /password|passwd|passcode|cvc|cvv|card|captcha/.test(cls);
  }
  function detectModalOverlay() {
    if (world && typeof world.detectModalOverlay === 'function') {
      return world.detectModalOverlay();
    }
    const dlg = document.querySelector('dialog[open], [aria-modal="true"], [role="dialog"]:not([hidden])');
    if (dlg) {
      const r = dlg.getBoundingClientRect();
      if (r.width >= 120 && r.height >= 80) {
        const z = parseInt(getComputedStyle(dlg).zIndex, 10);
        return { active: true, minZ: Number.isFinite(z) ? z : 1000 };
      }
    }
    return { active: false, minZ: null };
  }
  let privacyYield = false;
  let modalYield = false;
  let lastStateKey = '';
  let lastPlatId = null;

  let casting = null; // {id, target, tx, ty, phase, t, grabbed, anchor, ...}
  let pendingCast = null; // skill waiting for honest approach travel
  function mouthPos() { return { x: pet.x + pet.dir * 71, y: pet.y - 50 }; }
  function eyePos() { return { x: pet.x + pet.dir * 46, y: pet.y - 64 }; }
  function rearPos() { return { x: pet.x - pet.dir * 50, y: pet.y - 40 }; }
  function visiblePlats() {
    return platforms().filter((p) => p.y + p.h > scrollY && p.y < scrollY + innerHeight);
  }
  function emitSkillDone(id, targetPlat = null) {
    const meta = SKILLS[id];
    const targetMaterial = (targetPlat && targetPlat.materialGuess && targetPlat.materialGuess.material)
      || (world && typeof world.getMaterial === 'function' ? world.getMaterial(targetPlat ? targetPlat.el : null) : null)
      || null;
    if (onSkill && meta) {
      try {
        onSkill({
          skillId: meta.id,
          element: meta.raw?.element || meta.verb,
          interaction: meta.verb,
          targetMaterial,
          confidence: 1,
          chained: false,
        });
      } catch (_) {}
    }
  }
  function castSkill(id, autonomous) {
    id = SKILL_ALIAS[id] || id;
    if (!skillsOn || !SKILLS[id] || pet.drag) return false;
    if (isSensitiveFocused() || detectModalOverlay().active) return false;
    if (reduced && autonomous) return false;
    if (autonomous) {
      if (casting || pendingCast) return false;
      if (['climb', 'jump', 'crouch', 'fall', 'turn'].includes(pet.state)) return false;
    } else {
      lastInteractT = performance.now();
      if (casting || pendingCast) {
        casting = null; pendingCast = null; markActiveBtn(null); restoreAllHostTouches();
        if (pet.state === 'cast') pet.state = 'idle';
      }
      if (['climb', 'jump', 'fall'].includes(pet.state)) {
        pendingCast = id;
        markActiveBtn(id);
        return true;
      }
      if (['turn', 'crouch', 'walk'].includes(pet.state)) {
        pet.turnTo = null; pet.pendingJump = null; pet.route = null; pet.legAfter = null;
        pet.state = 'idle';
      }
    }
    if (pet.state === 'sleep' || pet.state === 'sit') wake();  // an explicit cast wakes it
    pet.act = null;
    if (fxMode === 'off') {
      say(SKILLS[id].getName(), 1550);
      emitSkillDone(id, pet.plat);
      return true;
    }
    if (reduced) {
      // reduced motion: manual camo/say runs gently without DOM/ballistic travel
      if (id === 'camo') { castCamoColor(); pet.color = pet.colorTarget.slice(); }
      say(SKILLS[id].getName(), 1550);
      emitSkillDone(id, pet.plat);
      return true;
    }
    // Ranged where nature is ranged: the tongue is a ballistic snipe and
    // turret eyes search at distance, so grab/search cast from wherever
    // the pet stands — no approach walk. Contact skills (tail wrap here;
    // camo/shade/shed are on its own body/element) still travel honestly
    // to their target first, then cast.
    if (id === 'tailwrap') {
      const dest = pickApproachDest(id);
      if (dest) {
        pendingCast = id;
        markActiveBtn(id);
        pet.route = { dest: dest.plat, destX: dest.x };
        pet.nextThink = performance.now() + 1e9;
        planLeg();
        return true;
      }
    }
    beginCast(id);
    return Boolean(casting);
  }
  function pickApproachDest(id) {
    const plats = visiblePlats();
    if (!plats.length || !pet.plat) return null;
    const cur = freshPlat(pet.plat) || pet.plat;
    // prefer a neighbouring element at a similar height, close by
    const cands = plats.filter((q) => q.el !== cur.el)
      .map((q) => ({ q, d: Math.hypot(q.x + q.w / 2 - pet.x, (q.y - pet.y) * 1.6) }))
      .filter((c) => c.d < 760)
      .sort((a, b) => a.d - b.d);
    if (!cands.length) return null;
    const pick = cands[Math.random() < 0.7 ? 0 : Math.min(1, cands.length - 1)].q;
    // stand on the near edge of the destination, facing back at the page;
    // if already close (same/adjacent perch), no travel needed
    const nearX = clamp(pet.x, pick.x + 56, pick.x + pick.w - 56);
    const dist = Math.hypot(nearX - pet.x, pick.y - pet.y);
    if (dist < 120 && Math.abs(pick.y - pet.y) < 90) return null;
    return { plat: pick, x: nearX };
  }
  function markActiveBtn(id) {
    if (onCastChange) onCastChange(id);
  }
  function beginCast(id) {
    pet.route = null; pet.legAfter = null;
    markActiveBtn(id);
    pet.state = 'cast'; pet.t = 0;
    say(SKILLS[id].getName(), 1650);

    if (id === 'camo') {
      castCamoColor();
      casting = { id, phase: 'camo', t: 0 };
      pet.flashUntil = performance.now() + 2600; pet.flashStrength = 0.12;
      setMood('display', 2600);
      return;
    }
    if (id === 'shed') {
      casting = { id, phase: 'shed', t: 0, shedCanvas: null };
      setMood('happy', 2400);
      return;
    }
    if (id === 'shade') {
      // no tongue: it sits up and holds a leaf overhead with its front foot
      casting = { id, phase: 'shade', t: 0 };
      setMood('happy', 3400);
      
      return;
    }
    if (id === 'tailwrap') {
      // coil the tail around the nearest element corner and hang from it
      const plats = visiblePlats().length ? visiblePlats() : platforms();
      const corners = [];
      for (const q of plats) {
        const cornerXs = [];
        if (q.climbLeft) cornerXs.push(q.x + 10);
        if (q.climbRight) cornerXs.push(q.x + q.w - 10);
        for (const cx of cornerXs) {
          const d = Math.hypot(cx - pet.x, q.y - (pet.y - 78));
          if (d > 80 && d < 340 && q.y < pet.y + 60
            && cx > scrollX + 110 && cx < scrollX + innerWidth - 110
            && q.y > scrollY + 64 && q.y < scrollY + innerHeight - 60) corners.push({ q, cx, cy: q.y + 8, d });
        }
      }
      corners.sort((a, b) => (a.d + Math.abs(a.cx - (scrollX + innerWidth / 2)) * 0.55) - (b.d + Math.abs(b.cx - (scrollX + innerWidth / 2)) * 0.55));
      const pick = corners[0];
      if (!pick) { pet.state = 'idle'; markActiveBtn(null); say('…', 700); return; }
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
      // turret eyes work at range: lock onto a spot a few hundred px
      // away (prefer ~400px, on another element), never the perch underfoot
      const basePlats = visiblePlats().length ? visiblePlats() : platforms();
      const plats = basePlats.filter((p) => p.el.tagName !== 'BUTTON');
      if (!plats.length) { pet.state = 'idle'; markActiveBtn(null); return; }
      const cands = plats.map((q) => {
        const side = (q.x + q.w / 2) >= pet.x ? 1 : -1;
        const tx = clamp(pet.x + side * 400, q.x + 40, q.x + q.w - 40);
        const ty = q.y + Math.min(40, q.h / 2);
        return { q, tx, ty, d: Math.hypot(tx - (pet.x + side * 46), ty - (pet.y - 64)) };
      }).filter((c) => c.tx > scrollX + 44 && c.tx < scrollX + innerWidth - 44);
      const far = cands.filter((c) => c.d > 240 && c.d < 680)
        .sort((a, b) => (Math.abs(a.d - 410) + (pet.plat && a.q.el === pet.plat.el ? 160 : 0))
          - (Math.abs(b.d - 410) + (pet.plat && b.q.el === pet.plat.el ? 160 : 0)));
      const pick = far[0] || cands.sort((a, b) => b.d - a.d)[0];
      if (!pick) { pet.state = 'idle'; markActiveBtn(null); return; }
      pet.dir = pick.tx > pet.x ? 1 : -1;
      setMood('aim', 2600);
      casting = { id, phase: 'search', t: 0, target: pick.q, tx: pick.tx, ty: pick.ty };
      return;
    }
    // grab — the one tongue skill, and it snipes: a real chameleon
    // tongue shoots ~1.5-2x body length, so the prize is picked a few
    // hundred px away (prefer ~460px from the mouth) on another element
    // and taken from a standstill, no approach walk.
    const allPlats = visiblePlats().length ? visiblePlats() : platforms();
    const plats = allPlats.filter((p) => !pet.plat || p.el !== pet.plat.el);
    if (!plats.length) { pet.state = 'idle'; markActiveBtn(null); return; }
    const cands = plats.map((q) => {
      const side = (q.x + q.w / 2) >= pet.x ? 1 : -1;
      const tx = clamp(pet.x + side * 460, q.x + 26, q.x + q.w - 26);
      const ty = q.y + Math.min(30, q.h / 2);
      return { q, tx, ty, d: Math.hypot(tx - (pet.x + side * 71), ty - (pet.y - 50)) };
    }).filter((c) => c.tx > scrollX + 36 && c.tx < scrollX + innerWidth - 36);
    const far = cands.filter((c) => c.d > 280 && c.d < 700)
      .sort((a, b) => Math.abs(a.d - 470) - Math.abs(b.d - 470));
    const pick = far[0] || cands.sort((a, b) => b.d - a.d)[0];
    if (!pick) { pet.state = 'idle'; markActiveBtn(null); return; }
    pet.dir = pick.tx > pet.x ? 1 : -1;
    setMood('aim', 1400);
    casting = { id, target: pick.q, phase: 'aim', t: 0, tx: pick.tx, ty: pick.ty };
  }
  function tongueHit() {
    const c = casting;
    hitStop = 4;
    const cols = ['#58b368', '#8fd07a', '#3e8e4f', rgbCss(pet.color)];
    spawn(c.tx, c.ty, 'leaf', 4, 1.7, cols, 2.0);
    spawn(c.tx, c.ty, 'chip', 4, 1.9, cols);
    const pull = Math.max(-26, Math.min(26, (pet.x - c.tx) * 0.12));
    touchHostStyle(c.target.el, 'transform', `translate(${pull}px, 3px) scale(0.994)`,
      'transform .14s cubic-bezier(.2,2.2,.4,1)', 190);
    c.grabbed = { x: c.tx, y: c.ty, kind: 'chip', color: rgbCss(sampleElementColor(c.target.el)) };
    setMood('happy', 1100);
  }
  function endCast() {
    const doneId = casting ? casting.id : null;
    const donePlat = casting ? casting.target : null;
    casting = null; pet.state = 'idle'; pet.idleSince = performance.now();
    markActiveBtn(null);
    pet.nextThink = performance.now() + 2400;
    pet.actAt = performance.now() + 1600 + Math.random() * 2200;
    if (doneId) emitSkillDone(doneId, donePlat);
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
  const insetOf = (w, maxPad = 44) => Math.min(maxPad, Math.max(8, w * 0.28));
  function freshPlat(plat) {
    if (!plat) return null;
    return platforms().find((q) => q.el === plat.el) || null;
  }
  function think(now) {
    const plats = platforms(); if (!plats.length) return;
    const visible = plats.filter((q) => q.y + q.h > scrollY && q.y < scrollY + innerHeight);
    const cur = freshPlat(pet.plat);
    const reachable = (visible.length ? visible : plats)
      .filter((q) => !cur || q.el === cur.el || nextPerch(cur, q));
    const pool = reachable.length ? reachable : (cur ? [cur] : plats);
    let dest = pool[Math.random() * pool.length | 0];
    if (pool.length > 1 && pet.plat && dest.el === pet.plat.el && Math.random() < 0.7) {
      dest = pool[Math.random() * pool.length | 0];
    }
    const tPad = insetOf(dest.w, 64);
    const destX = dest.x + tPad + Math.random() * Math.max(4, dest.w - tPad * 2);
    pet.route = { dest, destX };
    pet.nextThink = now + 4000 + Math.random() * 4000;
    planLeg();
  }
  function legDone() {
    pet.state = 'idle'; pet.idleSince = performance.now();
    pet.legAfter = null;
    if (pet.route) pet.routeAt = performance.now() + 240; // brief pause, then next leg
    else {
      pet.nextThink = performance.now() + 3400 + Math.random() * 3800;
      pet.actAt = performance.now() + 2000 + Math.random() * 2600; // idle act in the pause
    }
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
    pet.y = clamp(pet.y, dest.y, dest.y + dest.h);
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
    if (b.y < a.y - 46) {                                            // up
      // Short jump straight onto the top (text tops included).
      const spanGap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
      if (a.y - b.y <= 165 && spanGap <= 165) return true;
      // Or climb a visibly solid wall whose bottom edge is within a
      // short latch jump — never the wall's extension into air.
      if (a.y - (b.y + b.h) > 165) return false;
      return visibleWalls(b).some((w) => w >= a.x - 175 && w <= a.x + a.w + 175);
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
    if (!prev.has(dest.el)) return null; // no honest path: caller stays/chooses else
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
    if (!dest) { pet.route = null; legDone(); return; }
    const dPad = insetOf(dest.w, 44);
    const destX = dest.el === finalDest.el
      ? clamp(pet.route.destX, dest.x + dPad, dest.x + dest.w - dPad)
      : clamp(pet.x, dest.x + dPad, dest.x + dest.w - dPad);
    if (dest.el === finalDest.el) pet.route.destX = destX;
    if (cur.el === dest.el) {
      if (Math.abs(pet.x - destX) < 9) { pet.route = null; legDone(); }
      else walkLeg(destX);
      return;
    }
    const cPad = insetOf(cur.w, 36);
    const spanLo = cur.x + cPad, spanHi = cur.x + cur.w - cPad;
    if (dest.y > pet.y + 46) {
      // below: walk to a drop point over/near the destination, then drop
      const dropPad = insetOf(dest.w, 40);
      const dropX = clamp(pet.x, dest.x + dropPad, dest.x + dest.w - dropPad);
      const walkTo = clamp(dropX, spanLo, spanHi);
      const vx = clamp((dest.x + dest.w / 2 - walkTo) * 0.0035, -1.9, 1.9);
      if (Math.abs(pet.x - walkTo) > 10) walkLeg(walkTo, { kind: 'drop', vx });
      else doDrop(vx);
      return;
    }
    if (dest.y < pet.y - 46) {
      // Above. Options, in order: short jump onto the top; climb a
      // visibly solid wall (latch-jumping to its bottom edge first if
      // floating). A text top has no wall — jump or nothing.
      const walls = visibleWalls(dest);
      const bottomGap = pet.y - (dest.y + dest.h);
      const spanGap = Math.max(dest.x - (cur.x + cur.w), cur.x - (dest.x + dest.w));
      if ((!walls.length || bottomGap > 165) && pet.y - dest.y <= 165 && spanGap <= 165) {
        const landPad = insetOf(dest.w, 46);
        const landX = clamp(pet.x, dest.x + landPad, dest.x + dest.w - landPad);
        const edgeX = clamp(landX, spanLo, spanHi);
        const jump = { kind: 'jump', tx: landX, ty: dest.y, after: 'replan', plat: dest };
        if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, jump);
        else startCrouch(jump);
        return;
      }
      if (!walls.length || bottomGap > 165) { pet.route = null; legDone(); return; }
      const walkable = walls.filter((w) => w >= spanLo - 6 && w <= spanHi + 6);
      const wallX = walkable.length
        ? walkable.sort((a, b) => Math.abs(a - pet.x) - Math.abs(b - pet.x))[0]
        : walls.sort((a, b) => Math.abs(a - pet.x) - Math.abs(b - pet.x))[0];
      if (walkable.length) {
        if (bottomGap > 10) {
          // floating wall: walk under its bottom corner, short jump
          // latch onto the visible side, then climb it
          const jump = { kind: 'jump', tx: wallX, ty: dest.y + dest.h - 10, after: 'climb', plat: dest };
          const edgeX = clamp(wallX, spanLo, spanHi);
          if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, jump);
          else startCrouch(jump);
        } else if (Math.abs(pet.x - wallX) > 11) walkLeg(clamp(wallX, spanLo, spanHi), { kind: 'climb', dest });
        else startClimb(dest);
      } else {
        const edgeX = clamp(wallX, spanLo, spanHi);
        const gap = Math.abs(wallX - edgeX);
        if (gap <= 175) {
          // wall just past our edge: walk there, short jump onto the
          // visible wall segment, climb
          const jump = { kind: 'jump', tx: wallX, ty: clamp(pet.y - 16, dest.y + 30, dest.y + dest.h - 8), after: 'climb', plat: dest };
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
    pet.squash = Math.min(1, 0.55 * power);
    pet.landT = 22;   // landing beat: body drops, feet splay, then it recovers
  }

  /* ---------- interaction ---------- */
  let mouseX = innerWidth / 2, mouseY = innerHeight / 2, lastMouseT = 0;
  addEventListener('pointermove', (e) => {
    mouseX = e.clientX; mouseY = e.clientY; lastMouseT = performance.now();
    lastInteractT = lastMouseT;
    if (pet.drag) { pet.drag.x = e.clientX + scrollX; pet.drag.y = e.clientY + scrollY; }
    else if (pet.state === 'sleep' && !reduced
        && Math.hypot(mouseX - (pet.x - scrollX), mouseY - (pet.y - scrollY - 50)) < 150) wake();
  }, { passive: true, signal });
  document.addEventListener('pointerdown', (e) => {
    lastInteractT = performance.now();
    const px = e.clientX + scrollX, py = e.clientY + scrollY;
    if (Math.abs(px - pet.x) < 58 && py > pet.y - H - 4 && py < pet.y + 6 && !reduced) {
      pet.route = null; pet.legAfter = null; casting = null; pendingCast = null; markActiveBtn(null);
      restoreAllHostTouches();
      pet.act = null; pet.sleepKind = null;
      pet.drag = { x: px, y: py, moved: 0, sx: px, sy: py };
      pet.state = 'drag'; pet.flashUntil = performance.now() + 500; pet.flashStrength = 0.3; setMood('surprised', 600);
    }
  }, { signal });
  document.addEventListener('pointerup', () => {
    if (!pet.drag) return;
    const d = pet.drag; pet.drag = null;
    lastInteractT = performance.now();
    if (d.moved < 8) pokeReact();   // poke: blush, squash-hop, happy (3rd poke: display + walk off)
    else {
      pet.state = 'fall'; pet.vy = 1; pet.vx *= 0.6; pet.fallFromY = pet.y - 30; setMood('surprised', 800);
    }
  }, { signal });
  let lastScrollY = scrollY, lastScrollT = performance.now();
  addEventListener('scroll', () => {
    const now = performance.now(), dy = Math.abs(scrollY - lastScrollY);
    lastInteractT = now;
    if (dy > 260 && now - lastScrollT < 300 && pet.state !== 'cast' && !pet.drag && !reduced) {
      if (pet.state === 'sleep' || pet.state === 'sit') wake();
      pet.act = null;
      pet.startleUntil = now + 1100; pet.flashUntil = now + 700; pet.flashStrength = 0.5;
      pet.gazeUntil = now + 950; pet.gazeDir = scrollY > lastScrollY ? 1 : -1;
      setMood('surprised', 900); say('!', 800);
      spawn(pet.x, pet.y - 46, 'leafB', 12, 2.2, ['#58b368', '#8fd07a'], 2.8);
    }
    lastScrollY = scrollY; lastScrollT = now;
  }, { passive: true, signal });

  (function settle() {
    const plats = platforms();
    const spawnEl = options.spawnSelector ? document.querySelector(options.spawnSelector) : null;
    const h1 = plats.find((p) => spawnEl && p.el === spawnEl)
      || plats.find((p) => p.el.tagName === 'H1') || plats[0];
    if (h1) {
      pet.plat = h1;
      const cx = h1.w > 190 ? Math.min(h1.x + h1.w - 96, innerWidth - 104) : (h1.x + h1.w * 0.5);
      pet.x = clamp(cx, h1.x + Math.min(44, h1.w * 0.4), h1.x + h1.w - Math.min(44, h1.w * 0.4));
      pet.y = h1.y; pet.groundY = h1.y; pet.color = NATURAL.slice(); pet.colorTarget = NATURAL.slice();
    }
    if (reduced && isNight()) { pet.state = 'sleep'; pet.sleepKind = 'night'; pet.sleepK = 1; }
  })();

  /* ---------- main loop ---------- */
  let lastNow = performance.now();
  const easeOut = (k) => 1 - Math.pow(1 - k, 3);
  function frame(now) {
    if (destroyed) return;
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(3, (now - lastNow) / 16.7); lastNow = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const modal = detectModalOverlay();
    modalYield = modal.active;
    privacyYield = !modalYield && isSensitiveFocused();
    canvas.style.opacity = modalYield ? '0.28' : '1';
    canvas.style.zIndex = modalYield ? String(Math.max(1, modal.minZ - 1)) : '998';
    if ((privacyYield || modalYield) && (casting || pendingCast || pet.route)) {
      casting = null; pendingCast = null; pet.route = null; pet.legAfter = null;
      markActiveBtn(null); restoreAllHostTouches();
      if (pet.state !== 'drag' && pet.state !== 'fall' && pet.state !== 'sleep') pet.state = 'idle';
    }
    const frozen = hitStop > 0; if (frozen) hitStop--;
    const curPlatId = pet.plat ? (pet.plat.id || null) : null;
    if (curPlatId !== lastPlatId) {
      lastPlatId = curPlatId;
      if (world && typeof world.onActivePlatformChange === 'function') {
        try { world.onActivePlatformChange(curPlatId); } catch (_) {}
      }
    }
    if (onStateChange) {
      const sk = `${modalYield ? 'yielding_modal' : privacyYield ? 'yielding_form' : pet.state}|${curPlatId || (pet.plat ? 1 : 0)}`;
      if (sk !== lastStateKey) {
        lastStateKey = sk;
        try {
          onStateChange({
            mode: modalYield ? 'yielding_modal' : privacyYield ? 'yielding_form' : pet.state,
            brainState: modalYield ? 'yielding_modal' : privacyYield ? 'yielding_form' : pet.state,
            x: pet.x, y: pet.y, dir: pet.dir, mood: pet.mood,
            platformId: curPlatId,
            platformEl: pet.plat ? pet.plat.el : null,
          });
        } catch (_) {}
      }
    }
    const flashing = now < pet.flashUntil;
    const startled = now < pet.startleUntil;

    if (!reduced && !frozen && !privacyYield && !modalYield) {
      /* skin glides toward the resident color: green by default,
       * changed only by casting camouflage, then persistent */
      const k = 1 - Math.pow(0.94, dt);
      pet.color = mix(pet.color, pet.colorTarget, k);
      if (now > pet.moodUntil && pet.mood !== 'normal' && pet.state !== 'sleep') pet.mood = 'normal';
      if (pet.pokeT > 0) pet.pokeT -= dt;
      if (pet.landT > 0) pet.landT -= dt;
      /* sit / sleep posture eases in and out, never snaps */
      const sitTarget = (pet.state === 'sit' || (casting && casting.phase === 'shade')) ? 1 : 0;
      pet.sitK += Math.max(-dt / 13, Math.min(dt / 13, sitTarget - pet.sitK));
      const sleepTarget = pet.state === 'sleep' ? 1 : 0;
      pet.sleepK += Math.max(-dt / 26, Math.min(dt / 26, sleepTarget - pet.sleepK));
      /* blink: lids close over turrets, sometimes one at a time */
      if (pet.state !== 'sleep' && now > pet.blinkAt) {
        pet.blinkAt = now + 2000 + Math.random() * 3400;
        pet.lidA = 1; if (Math.random() < 0.6) pet.lidB = 1;
      }
      pet.lidA = Math.max(0, pet.lidA - 0.14 * dt);
      pet.lidB = Math.max(0, pet.lidB - 0.11 * dt);
      /* gaze: near turret tracks cursor/target; far turret wanders —
       * unless the cursor is close (both converge, curious), it is
       * falling/climbing (look where it is going), or startled by a
       * scroll (look the way the page jumped) */
      let gx = pet.dir * 0.55, gy = 0.1;
      const mouseDist = Math.hypot(mouseX - (pet.x - scrollX), mouseY - (pet.y - scrollY - 52));
      if (casting && casting.tx != null) {
        gx = Math.max(-1, Math.min(1, (casting.tx - pet.x) / 220)) * pet.dir;
        gy = Math.max(-0.8, Math.min(0.8, (casting.ty - (pet.y - 50)) / 200));
      } else if (now < pet.gazeUntil) {
        gx = 0.25; gy = pet.gazeDir * 0.8;
      } else if (pet.state === 'fall' || pet.state === 'jump') {
        gx = 0.72; gy = 0.78;
      } else if (pet.state === 'climb') {
        gx = 0.45; gy = -0.82;
      } else if (pet.state === 'turn' && pet.turnTo) {
        gx = 0.85; gy = 0;
      } else if (now - lastMouseT < 4500) {
        gx = Math.max(-1, Math.min(1, (mouseX - (pet.x - scrollX)) / 200)) * pet.dir;
        gy = Math.max(-0.8, Math.min(0.8, (mouseY - (pet.y - scrollY - 52)) / 190));
      }
      pet.eyeA.x += (gx - pet.eyeA.x) * 0.16 * dt;
      pet.eyeA.y += (gy - pet.eyeA.y) * 0.16 * dt;
      if (mouseDist < 300 && now - lastMouseT < 4500 && pet.state !== 'sleep') {
        pet.eyeB.x += (gx - pet.eyeB.x) * 0.13 * dt;   // both turrets on you
        pet.eyeB.y += (gy - pet.eyeB.y) * 0.13 * dt;
        pet.eyeBT = now + 1400;
      } else if (now > pet.eyeBT) {
        pet.eyeBT = now + 900 + Math.random() * 2200;
        pet.eyeB = { x: (Math.random() * 2 - 1) * 0.9, y: (Math.random() * 2 - 1) * 0.7 };
      }

      /* ----- rest / sleep / idle-act brain ----- */
      if (pet.act && pet.state === 'idle') {
        pet.actT += dt;
        if (pet.actT >= pet.actDur) { pet.act = null; pet.actAt = now + 6000 + Math.random() * 7000; }
      }
      const idleish = pet.state === 'idle' || pet.state === 'sit';
      if (idleish && !pet.route && !pendingCast && !casting && !startled) {
        if (isNight() && now - lastInteractT > 12000) enterSleep('night');
        else if (now - lastInteractT > 75000 && now > pet.sleepAt) enterSleep('nap');
      }
      if (pet.state === 'sit' && now > pet.sitUntil) {
        pet.state = 'idle'; pet.idleSince = now;
        pet.nextThink = now + 900 + Math.random() * 1800;
        pet.actAt = now + 1500;
      }
      if (pet.state === 'sleep') {
        if (now > pet.zzzAt) { say('z z', 1900); pet.zzzAt = now + 4200; }
        if (pet.sleepKind === 'nap' && now > pet.sleepUntil) { pet.sleepAt = now + 90000; wake(); }
        else if (pet.sleepKind === 'night' && !isNight()) wake();   // morning stretch
      }
      if (pet.state === 'idle' && !pet.route && !pendingCast && !pet.act && !startled
          && pet.landT <= 0 && now > pet.actAt && now - lastInteractT < 70000) {
        const acts = ['look', 'yawn', 'puff', 'stretch', 'scratch'].filter((a) => a !== pet.lastAct);
        startAct(acts[Math.random() * acts.length | 0]);
      }

      if (pendingCast && pet.state === 'idle' && !pet.route && !startled) {
        const id = pendingCast; pendingCast = null; beginCast(id);
      }
      else if (!startled && pet.state === 'idle' && pet.route && now > pet.routeAt && pet.landT <= 0) planLeg();
      else if (autonomy && !startled && now > pet.nextThink && pet.state === 'idle' && !pet.route && !pet.act && pet.landT <= 0) {
        const hour = new Date().getHours();
        const sitP = isNight() ? 0.5 : hour >= 21 ? 0.45 : 0.32;
        if (!pendingCast && Math.random() < sitP) enterSit();
        else think(now);
      }
      if (autonomy && skillsOn && now > pet.castAt && pet.state === 'idle' && !pet.route && !pet.act && !pet.drag && !document.hidden
          && pet.y > scrollY + 90 && pet.y < scrollY + innerHeight - 30) {
        const ids = Object.keys(SKILLS).filter((i) => i !== pet.lastSkill);
        const pickId = ids[Math.random() * ids.length | 0];
        pet.lastSkill = pickId;
        castSkill(pickId, true);
        pet.castAt = now + (26000 + Math.random() * 14000) / freqFactor;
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
          if (all.length) { pet.plat = all[0]; pet.x = clamp(pet.x, all[0].x + 50, all[0].x + all[0].w - 50); pet.y = all[0].y; pet.groundY = pet.y; pet.route = null; legDone(); }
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
        if (c.phase === 'aim' && c.t > 22) { c.phase = 'extend'; c.t = 0; }
        else if (c.phase === 'extend' && c.t >= 6) { c.phase = 'hold'; c.t = 0; tongueHit(); }
        else if (c.phase === 'hold' && c.t > 16) { c.phase = 'retract'; c.t = 0; }
        else if (c.phase === 'retract' && c.t >= 13) { c.phase = 'gulp'; c.t = 0; c.grabbed = null; setMood('happy', 1300); }
        else if (c.phase === 'gulp' && c.t > 20) endCast();
        else if (c.phase === 'camo') {
          // hue wave rolls tail->head three times, pattern flips behind it,
          // throat fan displays; then skin settles into the element color
          if (c.t > 176) { endCast(); } // color stays resident until next cast/reset
        }
        else if (c.phase === 'shed') {
          // 0-20 shiver/crack, 20-104 shell peels back, 104-168 drift+dissolve
          if (c.t > 24 && c.t < 120 && (c.t | 0) % 4 === 0)
            spawn(pet.x + (Math.random() * 120 - 60), pet.y - 34 - Math.random() * 56,
              'chip', 2, 0.8, ['#dff0c8', '#b9dc9a', '#f4f9e8'], 0.1);
          if (c.t > 168) {
            spawn(pet.x - pet.dir * 70, pet.y - 80, 'chip', 10, 1.5, ['#dff0c8', '#b9dc9a', '#8fd07a'], 0.6);
            setMood('happy', 1600); endCast();
          }
        }
        else if (c.phase === 'shade') {
          if (c.t > 40 && (c.t | 0) % 42 === 0) spawn(pet.x + (Math.random() * 90 - 45), pet.y - 112, 'leafB', 1, 0.5, ['#58b368', '#8fd07a'], 0.2);
          if (c.t > 196) {
            particles.push({ x: pet.x + pet.dir * 40, y: pet.y - 116, vx: pet.dir * 2.2, vy: -2.4, stamp: STAMPS.leaf,
              color: '#58b368', size: 11, rot: 0.4, vr: 0.05, life: 1.6, decay: 0.008, grav: 0.05, flutter: true });
            endCast();
          }
        }
        else if (c.phase === 'search') {
          if (c.t > 112) { c.phase = 'lock'; c.t = 0; hitStop = 3; }
        }
        else if (c.phase === 'lock') {
          if (c.t > 42) {
            addStain(c.tx, c.ty + 6, 54, 'rgba(255,209,102,0.8)', 0.36);
            spawn(c.tx, c.ty, 'chip', 5, 1.4, ['#ffb020', '#ffd166'], 1.6);
            touchHostStyle(c.target.el, 'boxShadow', '0 0 0 3px #d99a35, 0 10px 24px rgba(217,154,53,.35)',
              'box-shadow .25s', 900);
            setMood('happy', 1400); say(getLocale() === 'zh-CN' ? '找到了！' : 'Found it!', 1300);
            endCast();
          }
        }
        else if (c.phase === 'reach') {
          // tail uncurls, stretches out and coils around the corner
          if (c.t > 38) {
            c.phase = 'grip'; c.t = 0;
            const a = c.anchor;
            spawn(a.x, a.y, 'leaf', 6, 1.9, ['#58b368', '#8fd07a', '#3e8e4f'], 2.0);
            addStain(a.x, a.y + 10, 40, rgbCss(mix(pet.color, [255, 255, 255], 0.3)), 0.22);
            c.tugTouch = touchHostStyle(c.target.el, 'transform', 'translateY(4px)', 'transform .25s ease-out', 0);
          }
        }
        else if (c.phase === 'grip') {
          // coil squeezes, element tugs, then the tail takes the weight
          if (c.t > 16) {
            c.phase = 'hang'; c.t = 0; hitStop = 3;
            const a = c.anchor;
            c.R = Math.max(150, Math.min(255, Math.hypot(c.fromX - a.x, c.fromY - 40 - a.y), scrollY + innerHeight - 70 - a.y));
            c.th0 = Math.atan2(c.fromX - a.x, (c.fromY - 40) - a.y);
            c.th0 = Math.max(-0.82, Math.min(0.82, c.th0));
            if (Math.abs(c.th0) < 0.5) c.th0 = (c.th0 < 0 ? -1 : 1) * 0.5;
            setMood('happy', 2600);
          }
        }
        else if (c.phase === 'hang') {
          // whole body pendulum-swings, hanging by the coiled tail
          const DUR = 190, kk = Math.min(1, c.t / DUR);
          const liftRaw = Math.min(1, c.t / 46);
          const lift = liftRaw * liftRaw * (3 - 2 * liftRaw);
          const th = c.th0 * Math.cos(kk * Math.PI * 1.15) * (0.35 + 0.65 * lift);
          const a = c.anchor;
          const hangX = a.x + Math.sin(th) * c.R;
          const hangY = a.y + Math.cos(th) * c.R + 42;
          const prevX = pet.x, prevY = pet.y;
          pet.x = c.fromX + (hangX - c.fromX) * lift;
          pet.y = c.fromY + (hangY - c.fromY) * lift + Math.sin(lift * Math.PI) * 14;
          pet.vx = (pet.x - prevX) / Math.max(dt, 0.01);
          pet.vy = (pet.y - prevY) / Math.max(dt, 0.01);
          pet.dir = pet.vx >= 0 ? 1 : -1;
          if (kk >= 1) {
            if (c.tugTouch) c.tugTouch.restore();
            spawn(a.x, a.y, 'leafB', 7, 1.8, ['#58b368', '#8fd07a'], 1.6);
            casting = null; pet.state = 'fall'; pet.vx *= 1.1; pet.vy = Math.min(pet.vy, 2);
            markActiveBtn(null);
            emitSkillDone('tailwrap', c.target);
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
    const walking = (pet.state === 'walk' || pet.state === 'turn') && !startled;
    const gaitAng = pet.gait * Math.PI * 2;
    const climbing = pet.state === 'climb';
    const camoing = casting && casting.phase === 'camo';
    const shading = casting && casting.phase === 'shade';
    const hanging = casting && ['hang', 'reach', 'grip'].includes(casting.phase);
    const searching = casting && ['search', 'lock'].includes(casting.phase);
    const shedding = casting && casting.phase === 'shed';
    const sleeping = pet.state === 'sleep';
    const actK = pet.act && pet.state === 'idle'
      ? Math.sin(Math.min(1, pet.actT / pet.actDur) * Math.PI) : 0;
    const startleK = startled ? Math.min(1, (pet.startleUntil - now) / 650) : 0;
    const landK = pet.landT > 0 ? pet.landT / 22 : 0;
    const pokeK = pet.pokeT > 0 ? Math.sin(Math.min(1, pet.pokeT / 26) * Math.PI) : 0;
    /* expression: mood/state -> face. Every setMood in the brain and
     * every skill phase lands here, so feelings are drawn, not stored. */
    let expr = 'normal';
    if (sleeping || pet.sleepK > 0.5) expr = 'sleepy';
    else if (startled || pet.mood === 'surprised'
        || pet.state === 'drag' || (pet.state === 'fall' && pet.vy > 6.5)) expr = 'surprised';
    else if (pet.mood === 'happy' || shading || shedding || pokeK > 0.25) expr = 'happy';
    else if (pet.mood === 'display' || pet.act === 'puff') expr = 'display';
    else if (pet.mood === 'aim' || searching || pet.state === 'crouch'
        || (casting && ['aim', 'extend', 'hold', 'reach', 'grip'].includes(casting.phase))) expr = 'focused';
    else if (pet.mood === 'sleepy' || pet.act === 'yawn') expr = 'sleepy';
    const mouth = expr === 'happy' ? 'smile'
      : expr === 'surprised' ? 'o'
      : pet.act === 'yawn' && actK > 0.25 ? 'yawn'
      : expr === 'focused' ? 'flat' : null;
    const blush = expr === 'happy' || shading;
    const pupilK = expr === 'surprised' ? 1.35 : expr === 'focused' ? 0.72
      : expr === 'happy' ? 0.9 : expr === 'sleepy' ? 0.85 : 1;
    /* color emotion: skin saturation/lightness follows the feeling,
     * on top of camouflage (sleep pales, happy/display saturate) */
    const flashK = flashing ? pet.flashStrength * (0.55 + 0.45 * Math.sin(now / 130)) : 0;
    const freshK = (casting && casting.phase === 'shed') ? Math.min(1, Math.max(0, (casting.t - 18) / 60)) : 0;
    let baseCol = freshK ? hslRgb(rgbHsl(pet.color)[0], Math.min(0.85, rgbHsl(pet.color)[1] + 0.22 * freshK), Math.min(0.6, rgbHsl(pet.color)[2] + 0.05 * freshK)) : pet.color;
    {
      const [eh, es, el] = rgbHsl(baseCol);
      if (sleeping || pet.sleepK > 0.3) baseCol = hslRgb(eh, es * (1 - 0.45 * pet.sleepK), el - 0.045 * pet.sleepK);
      else if (expr === 'happy') baseCol = hslRgb(eh, Math.min(0.88, es + 0.08), el + 0.015);
      else if (expr === 'display') baseCol = hslRgb(eh, Math.min(0.9, es + 0.12), el + 0.02);
      else if (expr === 'surprised') baseCol = hslRgb(eh, es, el + 0.03);
    }
    const P = palette(baseCol, flashK);
    // turret search: eyes scan in opposite directions, then lock on target
    let eyeA = pet.eyeA, eyeB = pet.eyeB;
    if (searching) {
      const locking = casting.phase === 'lock';
      const k = locking ? 1 : Math.min(1, casting.t / 112);
      const sweep = Math.sin(casting.t / 11) * (1 - k * 0.8);
      const lockX = Math.max(-1, Math.min(1, (casting.tx - pet.x) / 260)) * pet.dir;
      const lockY = Math.max(-0.8, Math.min(0.8, (casting.ty - (pet.y - 66)) / 220));
      eyeA = { x: sweep + lockX * k * k, y: Math.cos(casting.t / 15) * 0.5 * (1 - k) + lockY * k };
      eyeB = { x: -sweep * 0.92 + lockX * k * k, y: -Math.cos(casting.t / 13) * 0.55 * (1 - k) + lockY * k };
    }
    if (casting && ['aim', 'extend', 'hold'].includes(casting.phase)) {
      // both turrets lock onto the tongue target during anticipation
      const lx = Math.max(-1, Math.min(1, (casting.tx - pet.x) / 240)) * pet.dir;
      const ly = Math.max(-0.8, Math.min(0.8, (casting.ty - (pet.y - 66)) / 200));
      eyeA = { x: lx, y: ly }; eyeB = { x: lx * 0.9, y: ly };
    }
    if (pet.act === 'look' && pet.state === 'idle') {
      // idle look-around: turrets sweep opposite ways, then converge
      const sweep = Math.sin(pet.actT / 13) * (1 - Math.min(1, pet.actT / pet.actDur) * 0.75);
      eyeA = { x: sweep, y: Math.cos(pet.actT / 17) * 0.45 };
      eyeB = { x: -sweep * 0.9, y: -Math.cos(pet.actT / 15) * 0.5 };
    }
    /* lids: blink base + droop by feeling (sleep shut, sleepy/sit/shade
     * half-mast, yawn squeezes shut at the peak) */
    let lidA = pet.lidA, lidB = pet.lidB;
    if (sleeping || privacyYield) { lidA = lidB = 1; }
    else {
      const droop = shading ? 0.42
        : pet.act === 'yawn' ? actK * 0.78
        : expr === 'sleepy' ? 0.6
        : pet.state === 'sit' ? 0.3 + Math.sin(now / 2600) * 0.12
        : expr === 'happy' ? 0.16 : 0;
      lidA = Math.max(lidA, droop); lidB = Math.max(lidB, droop * 0.92);
    }
    const aimK = casting && casting.phase === 'aim' ? Math.min(1, casting.t / 22) : 0;
    const gulpK = casting && casting.phase === 'gulp' ? Math.sin(Math.min(1, casting.t / 20) * Math.PI) : 0;
    const shiverK = shedding && casting.t < 24 ? Math.sin(casting.t * 2.4) * (1 - casting.t / 24) : 0;
    const lockK = casting && casting.phase === 'lock' ? Math.min(1, casting.t / 10) : 0;
    const armAct = pet.act === 'scratch' || pet.act === 'stretch';
    sg.clearRect(0, 0, GW, GH);
    drawCham(sg, P, {
      headX: -aimK * 1.6 + lockK * 1.8 + shiverK * 0.7
        + (pet.act === 'stretch' ? actK * 2.3 : 0)
        + (pet.act === 'yawn' ? -actK * 1.3 : 0)
        + (pet.act === 'look' ? Math.sin(pet.actT / 16) * 1.3 * actK : 0)
        + pokeK * 1.1,
      gulp: gulpK,
      armK: shading ? Math.min(1, casting.t / 22)
        : armAct ? Math.min(1, pet.actT / 16) * Math.min(1, (pet.actDur - pet.actT) / 14 + 0.25) : 1,
      armMode: shading ? 'leaf' : pet.act,
      ripple: camoing ? (casting.t % 58) / 58 : null,
      ripplePal: camoing
        ? palette(hslRgb(rgbHsl(pet.color)[0] + [0, 24, -20][Math.floor(casting.t / 58) % 3], 0.45, 0.5), 0.2)
        : null,
      pattern: camoing ? (Math.floor(casting.t / 58) % 2) : 0,
      puff: camoing ? Math.sin(Math.min(1, casting.t / 176) * Math.PI)
        : pet.act === 'puff' ? actK * 0.95
        : expr === 'display' ? 0.55
        : sleeping ? 0.1 + Math.sin(now / 1500) * 0.07 : 0,
      sit: pet.sitK,
      sleep: pet.sleepK,
      startle: startleK,
      air: pet.state === 'jump' ? 0.75 : pet.state === 'fall' ? Math.min(1, pet.vy / 11) : 0,
      landK,
      expr, mouth, blush, pupilK,
      armUp: shading || armAct,
      hang: hanging && casting.phase === 'hang',
      tailHide: !!hanging,
      t: now, gait: pet.gait, gaitBlend: pet.gaitBlend, walking: walking || climbing,
      tailSway: walking || climbing ? Math.sin(gaitAng + Math.PI) * 1.7
        : sleeping ? Math.sin(now / 2100) * 0.5
        : pet.act === 'stretch' ? -actK * 2.2 : 0,
      bob: reduced ? 0
        : sleeping ? Math.sin(now / 1500) * 0.7
        : landK > 0 ? landK * 2.1
        : pokeK > 0 ? -pokeK * 1.7
        : pet.act === 'yawn' ? actK * 1.15
        : pet.act === 'stretch' ? actK * 1.5
        : pet.state === 'sit' ? Math.sin(now / 760) * 0.35
        : pet.state === 'idle' ? Math.sin(now / 520) * 0.55 + (expr === 'happy' ? Math.abs(Math.sin(now / 190)) * -0.55 : 0)
        : walking ? Math.abs(Math.cos(gaitAng)) * -0.8
        : pet.state === 'crouch' ? 1.9
        : aimK ? aimK * 1.7
        : casting && casting.phase === 'extend' ? -0.9
        : gulpK ? -gulpK * 0.7
        : casting && ['reach', 'grip'].includes(casting.phase) ? 2.2 : 0,
      rock: walking ? Math.sin(gaitAng) * 1.0
        : searching ? Math.sin(casting.t / 13) * 0.55
        : pet.act === 'look' ? Math.sin(pet.actT / 16) * 0.8
        : pokeK > 0 ? Math.sin(pet.pokeT / 4.2) * pokeK * 1.1
        : pet.state === 'idle' || pet.state === 'sit' ? Math.sin(now / 1500) * 0.35 : 0,
      tailCurl: sleeping ? 1
        : pet.state === 'sit' ? 0.92
        : startled ? 0.98
        : pet.act === 'stretch' ? 0.3
        : pet.act === 'yawn' ? 0.9
        : pet.state === 'crouch' ? 0.95
        : pet.state === 'jump' ? 0.22
        : pet.state === 'drag' || pet.state === 'fall' ? 0.92
        : climbing ? 0.88 + Math.sin(now / 800) * 0.08
        : walking ? 0.62 + Math.sin(gaitAng * 0.5) * 0.14
        : pet.state === 'cast' ? 0.85
        : 0.72 + Math.sin(now / 1350) * 0.17,
      eyeA, eyeB, lidA, lidB,
      flash: flashing || camoing, aim: pet.state === 'cast',
      mouthOpen: !!(casting && ['extend', 'hold', 'retract'].includes(casting.phase) || (casting && casting.phase === 'aim' && casting.t > 14)),
      climb: climbing, dangle: pet.state === 'drag' || pet.state === 'fall',
    });
    // shed skin: snapshot the fresh body, the old skin peels off it
    if (shedding && !casting.shedCanvas) {
      const sc = document.createElement('canvas'); sc.width = GW; sc.height = GH;
      const sctx = sc.getContext('2d');
      sctx.drawImage(sprite, 0, 0);
      sctx.globalCompositeOperation = 'source-atop';
      sctx.fillStyle = 'rgba(232,244,214,0.88)';
      sctx.fillRect(0, 0, GW, GH);
      // scale-chip speckle so the shell reads as skin, not a ghost
      sctx.fillStyle = 'rgba(120,170,95,0.55)';
      for (let i = 0; i < 260; i++) sctx.fillRect((hash2(i, 7) / 100) * GW, (hash2(i, 13) / 100) * GH, 1.6, 1.2);
      casting.shedCanvas = sc;
      const oc = document.createElement('canvas'); oc.width = GW; oc.height = GH;
      const octx = oc.getContext('2d');
      octx.drawImage(sprite, 0, 0);
      octx.globalCompositeOperation = 'source-in';
      octx.fillStyle = 'rgba(38,56,40,0.95)';
      octx.fillRect(0, 0, GW, GH);
      casting.shedOutline = oc;
    }
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(sy));
    if (climbing) ctx.rotate(pet.dir * -1.18);        // body up the wall
    else if (walking && !reduced) ctx.rotate(Math.sin(gaitAng) * 0.03);
    else if (pet.state === 'jump') ctx.rotate(pet.dir * -0.10);
    else if (hanging && casting.phase === 'hang') ctx.rotate(Math.max(-0.55, Math.min(0.55, pet.vx * 0.05)) + pet.dir * 0.12);
    const turnSquash = pet.state === 'turn'
      ? Math.max(0.16, Math.abs(Math.cos(Math.min(1, pet.turnT / 15) * Math.PI))) : 1;
    if (!frozen) pet.squash = Math.max(0, (pet.squash || 0) - 0.045 * dt);
    const sq = Math.sin(Math.min(1, pet.squash || 0) * Math.PI);
    ctx.scale(pet.dir * turnSquash * (1 + 0.07 * sq), 1 - 0.09 * sq);
    ctx.imageSmoothingEnabled = false;
    if (shedding && casting.shedCanvas && casting.t > 18) {
      // old skin peels off backwards in an arc, crumples, dissolves;
      // dark silhouette edge keeps it readable on pale backgrounds
      const k = Math.min(1, (casting.t - 18) / 150);
      const peel = Math.min(1, k * 1.6);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 0.92 * (1 - Math.max(0, k - 0.45) * 1.7));
      ctx.translate(-peel * 74, -Math.sin(peel * Math.PI * 0.72) * 46 + Math.sin(casting.t / 15) * 4 * k);
      ctx.rotate(-peel * 0.42);
      const scX = 1 - k * 0.34, scY = 1 + peel * 0.06 - k * 0.2;
      for (const [dx, dy] of [[-4, 0], [4, 0], [0, -4], [0, 4], [-3, -3], [3, 3]])
        ctx.drawImage(casting.shedOutline, -W / 2 * scX + dx, -H * scY + dy, W * scX, H * scY);
      ctx.drawImage(casting.shedCanvas, -W / 2 * scX, -H * scY, W * scX, H * scY);
      ctx.restore(); ctx.globalAlpha = 1;
    }
    ctx.drawImage(sprite, -W / 2, -H, W, H);
    ctx.restore();
    /* ----- leaf-shade canopy: a real leaf, held by the raised foot ----- */
    if (shading) {
      const unfurl = Math.min(1, casting.t / 24);
      const grow = unfurl < 1 ? (1 + 2.7 * Math.pow(unfurl - 1, 3) + 1.7 * Math.pow(unfurl - 1, 2)) : 1; // easeOutBack
      const swayA = Math.sin(now / 640) * 0.045 + pet.dir * -0.16;
      const cxp = sx + pet.dir * 40, cyp = Math.max(76, sy - H - 4) + Math.sin(now / 520) * 2;
      // dithered shade pool on the element below
      ctx.fillStyle = 'rgba(38,50,56,0.22)';
      for (let ry = 0; ry < 3; ry++) for (let rx = -72; rx < 72; rx += 6) {
        if (Math.abs(rx) > 72 - ry * 16) continue;
        if (((rx / 6 + ry) | 0) % 2 === 0) ctx.fillRect(sx + rx, sy - 5 + ry * 3, 6, 3);
      }
      ctx.save(); ctx.translate(cxp, cyp); ctx.rotate(swayA); ctx.scale(pet.dir * grow, grow);
      const LW = 148, LH = 56;
      for (let ry = 0; ry < LH; ry += 3) {
        const v = ry / LH;                       // 0 tip-top .. 1 stem-bottom
        const half = Math.pow(Math.sin(Math.pow(v, 0.62) * Math.PI * 0.94), 0.72) * LW / 2;
        const curl = Math.pow(Math.abs(v - 0.45), 2) * 26;  // leaf cups upward at edges
        for (let rx = -half; rx < half; rx += 3) {
          const edgeK = Math.abs(rx) / Math.max(1, half);
          const y = ry - LH / 2 - edgeK * edgeK * 13 + curl * 0.3;
          const edge = edgeK > 0.93 || ry < 5 || ry > LH - 8;
          const vein = Math.abs(rx) < 3 || (Math.abs(Math.abs(rx) - (LH - ry) * 1.35) < 3 && ry > 10);
          ctx.fillStyle = edge ? '#1f5c33' : vein ? '#9bd984'
            : ((rx / 3 + ry / 3) | 0) % 2 ? '#58b368' : '#4da65e';
          if (hash2(rx | 0, ry | 0) < 7) ctx.fillStyle = '#3e8e4f';
          if (hash2(rx | 0, (ry + 40) | 0) < 4) ctx.fillStyle = '#7cc46f';
          ctx.fillRect(rx, y, 3, 3);
        }
      }
      ctx.fillStyle = '#2f7a44'; ctx.fillRect(-2.5, LH / 2 - 4, 5, 24); // stem down to the raised foot
      ctx.fillStyle = '#58b368'; ctx.fillRect(-2.5, LH / 2 - 4, 2, 24);
      ctx.restore();
    }
    /* ----- tail wrap: banded tail stretches out and coils the corner ----- */
    if (hanging) {
      const a = casting.anchor;
      const reachK = casting.phase === 'reach' ? easeOut(Math.min(1, casting.t / 38)) : 1;
      const gripK = casting.phase === 'grip' ? Math.min(1, casting.t / 16) : casting.phase === 'hang' ? 1 : 0;
      const rear = rearPos();
      const tipX = rear.x + (a.x - rear.x) * reachK;
      const tipY = rear.y + (a.y - rear.y) * reachK;
      const sag = Math.sin(reachK * Math.PI) * 58;
      const n = Math.max(6, Math.round(Math.hypot(tipX - rear.x, tipY - rear.y) / 4));
      const tube = (x, y, w, i) => {
        ctx.fillStyle = P.outline; ctx.fillRect(x - w / 2 - 1, y - w / 2 - 1, w + 2, w * 0.86 + 2);
        ctx.fillStyle = (i % 7 === 3 || i % 7 === 4) ? P.bar : P.body;
        ctx.fillRect(x - w / 2, y - w / 2, w, w * 0.86);
        ctx.fillStyle = P.light; ctx.fillRect(x - w / 2, y - w / 2, w, 2.2);
        ctx.fillStyle = P.deep; ctx.fillRect(x - w / 2, y + w * 0.3, w, 2);
      };
      for (let i = 0; i <= n; i++) {
        const kk = i / n;
        const x = rear.x + (tipX - rear.x) * kk - scrollX;
        const y = rear.y + (tipY - rear.y) * kk + Math.sin(kk * Math.PI) * sag * (casting.phase === 'reach' ? 1 : 0.22) - scrollY
          + Math.sin(now / 90 + kk * 7) * 1.3 * kk;
        tube(x, y, 11.5 - kk * 8, i);
      }
      if (reachK > 0.8) {
        // coil wraps the corner: grows during reach, squeezes on grip
        const coilK = Math.min(1, (reachK - 0.8) / 0.2) * 0.7 + gripK * 0.3;
        // one continuous spiral: radius and tube width shrink together
        // so the coil visibly wraps and the fine tip tucks inside
        const steps = Math.round(52 * coilK);
        for (let st = 0; st < steps; st++) {
          const kk2 = st / 52;
          const ang = -Math.PI / 2 - kk2 * Math.PI * 4.1;
          const rr = (29 - kk2 * 19) * (1 - gripK * 0.16);
          const x = a.x - scrollX + Math.cos(ang) * rr;
          const y = a.y - scrollY + Math.sin(ang) * rr * 0.74;
          tube(x, y, 8.5 - kk2 * 5.2, st + 7);
        }
      }
    }
    /* ----- turret search: eyes scan apart, sight-lines converge ----- */
    if (searching) {
      const e = eyePos();
      const locking = casting.phase === 'lock';
      const k = locking ? 1 : Math.min(1, casting.t / 112);
      const sweep = Math.sin(casting.t / 11) * 130 * (1 - k * 0.85);
      const fx = casting.tx + sweep * 0.55, fy = casting.ty + Math.cos(casting.t / 14) * 30 * (1 - k);
      // no sight-lines: the turret eyes themselves do the searching
      // focus brackets tighten onto the found spot
      const br = locking ? 34 - Math.min(1, casting.t / 12) * 9 : 50 - k * 14;
      const bx = (locking ? casting.tx : fx) - scrollX, byy = (locking ? casting.ty : fy) - scrollY;
      const L = 20, T = 6;
      ctx.fillStyle = '#263238';
      for (const [cx2, cy2, dx, dy] of [[-1, -1, 1, 1], [1, -1, -1, 1], [-1, 1, 1, -1], [1, 1, -1, -1]]) {
        ctx.fillRect(bx + cx2 * br - (dx < 0 ? L : 0) - 2, byy + cy2 * br - T / 2 - 2, L + 4, T + 4);
        ctx.fillRect(bx + cx2 * br - T / 2 - 2, byy + cy2 * br - (dy < 0 ? L : 0) - 2, T + 4, L + 4);
      }
      ctx.fillStyle = '#ffb020';
      for (const [cx2, cy2, dx, dy] of [[-1, -1, 1, 1], [1, -1, -1, 1], [-1, 1, 1, -1], [1, 1, -1, -1]]) {
        ctx.fillRect(bx + cx2 * br - (dx < 0 ? L : 0), byy + cy2 * br - T / 2, L, T);
        ctx.fillRect(bx + cx2 * br - T / 2, byy + cy2 * br - (dy < 0 ? L : 0), T, L);
      }
      if (locking) drawStamp({ x: bx, y: byy - 26, stamp: STAMPS.star, color: '#ffb020', size: 5, rot: Math.sin(now / 120) * 0.3, life: 1 });
    }
    /* ----- camo show: color ripple ring spreads over the element ----- */
    if (camoing) {
      const wave = (casting.t % 58) / 58;
      const rr = 30 + wave * 120;
      ctx.fillStyle = rgbCss(mix(pet.color, [255,255,255], 0.25));
      for (let a = 0; a < Math.PI * 2; a += 0.16) {
        if (((a * 10) | 0) % 2) continue;
        ctx.globalAlpha = 0.5 * (1 - wave);
        ctx.fillRect(sx + Math.cos(a) * rr - 3, sy - 4 + Math.sin(a) * rr * 0.22 - 2, 6, 4);
      }
      ctx.globalAlpha = 1;
    }
    if (casting && casting.phase === 'aim') {
      const pulse = 1 + Math.sin(now / 90) * 0.15;
      drawStamp({ x: casting.tx - scrollX, y: casting.ty - scrollY - 8, stamp: STAMPS.chip,
        color: rgbCss(sampleElementColor(casting.target.el)), size: 8 * pulse, rot: 0.2, life: 1 });
    }
    /* ----- tongue: only for Tongue Grab ----- */
    if (casting && ['extend', 'hold', 'retract'].includes(casting.phase)) {
      const m = mouthPos();
      let k = 1;
      if (casting.phase === 'extend') { const u = Math.min(1, casting.t / 6); k = 1 - Math.pow(1 - u, 2.4); }
      else if (casting.phase === 'retract') { const u = Math.min(1, casting.t / 13); k = 1 - (u * u * (3 - 2 * u)); }
      const tipX = m.x + (casting.tx - m.x) * k;
      const tipY = m.y + (casting.ty - m.y) * k - Math.sin(k * Math.PI) * 10;
      const n = Math.max(4, Math.round(Math.hypot(tipX - m.x, tipY - m.y) / 3));
      for (let i = 0; i <= n; i++) {
        const kk = i / n;
        const x = m.x + (tipX - m.x) * kk - scrollX;
        const y = m.y + (tipY - m.y) * kk - Math.sin(kk * Math.PI) * 10 * k - scrollY
          + Math.sin(now / 55 + kk * 9) * 1.5 * kk;
        const w = 10.5 - kk * 6;
        ctx.fillStyle = TONGUE_D; ctx.fillRect(x - w / 2 - 1, y - w / 2 - 0.5, w + 2, w * 0.8 + 1.5);
        ctx.fillStyle = TONGUE; ctx.fillRect(x - w / 2, y - w / 2, w, w * 0.8);
        ctx.fillStyle = 'rgba(255,214,224,0.85)'; ctx.fillRect(x - w / 2, y - w / 2, w, 2.2);
        ctx.fillStyle = TONGUE_D; ctx.fillRect(x - w / 2, y + w * 0.16, w, 2);
      }
      // sticky club tip
      drawStamp({ x: tipX - scrollX, y: tipY - scrollY, stamp: STAMPS.drop, color: TONGUE, size: 7, rot: 0, life: 1 });
      drawStamp({ x: tipX - scrollX - 5, y: tipY - scrollY - 8, stamp: STAMPS.speck, color: '#ffd6e0', size: 4, rot: 0, life: 1 });
      if (casting.grabbed && casting.phase !== 'extend') {
        const swing = casting.phase === 'retract' ? Math.sin(casting.t / 3.2) * 7 : 0;
        drawStamp({ x: tipX - scrollX + swing, y: tipY - scrollY + 18, stamp: STAMPS[casting.grabbed.kind],
          color: casting.grabbed.color || '#ffb020', size: 10,
          rot: Math.sin(now / 90) * 0.4, life: 1 });
      }
    }

    if (now < bubbleUntil) {
      const bw = bubble.offsetWidth || 220;
      bubble.style.left = Math.max(8, Math.min(innerWidth - bw - 8, sx - bw / 2)) + 'px';
      const lift = (casting && casting.phase === 'shade') ? 74 : 34;
      bubble.style.top = (sy - H - lift < 64 ? Math.max(8, sy - 118) : sy - H - lift) + 'px';
    } else { bubble.style.opacity = 0; bubble.style.transform = 'translateY(4px) scale(.92)'; }
  }
  rafId = requestAnimationFrame(frame);

  return {
    pack,
    pet,
    skills: Object.keys(SKILLS),
    castSkill: (id) => castSkill(id, false),
    startAct,
    setMood,
    enterSit,
    enterSleep,
    wake,
    poke: pokeReact,
    say,
    platforms,
    sampleElementColor,
    resetColor,
    isNight,
    getState() {
      return {
        mode: modalYield ? 'yielding_modal' : privacyYield ? 'yielding_form' : pet.state,
        x: pet.x, y: pet.y, dir: pet.dir,
        mood: pet.mood, casting: casting ? casting.id : null,
        platformId: pet.plat ? (pet.plat.id || null) : null,
        platformEl: pet.plat ? pet.plat.el : null,
        color: pet.color.map(Math.round),
        colorTarget: pet.colorTarget.map(Math.round),
      };
    },
    goToElement(el) {
      const dest = platforms().find((q) => q.el === el)
        || platforms().find((q) => el && q.el.contains(el));
      if (!dest || pet.drag || isSensitiveFocused() || detectModalOverlay().active) return false;
      if (casting || pendingCast) {
        casting = null; pendingCast = null; markActiveBtn(null); restoreAllHostTouches();
        if (pet.state === 'cast') pet.state = 'idle';
      }
      if (pet.state === 'sleep' || pet.state === 'sit') wake();
      pet.act = null;
      const pad = Math.min(56, Math.max(12, dest.w * 0.25));
      pet.route = { dest, destX: clamp(pet.x, dest.x + pad, dest.x + dest.w - pad) };
      pet.nextThink = performance.now() + 1e9;
      planLeg();
      return true;
    },
    setDayNight(mode) {
      nightOverride = mode === 'night' ? true : mode === 'day' ? false : null;
      if (nightOverride === true && (pet.state === 'idle' || pet.state === 'sit')) enterSleep('night');
      if (nightOverride === false) wake();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      restoreAllHostTouches();
      abort.abort();
      cancelAnimationFrame(rafId);
      canvas.remove();
      bubble.remove();
    },
  };
}


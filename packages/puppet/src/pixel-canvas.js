/**
 * Pawge Pixel Puppet Renderer — 纯 Canvas 2D 程序化像素绘制与色彩内核
 * 只负责画图、色盘派生、表情/微表情渲染与画布特效，零 DOM 感知、零寻路、零大脑。
 */

export const PIXEL_GW = 88;
export const PIXEL_GH = 56;
export const PIXEL_SCALE = 2;
export const PIXEL_W = PIXEL_GW * PIXEL_SCALE; // 176
export const PIXEL_H = PIXEL_GH * PIXEL_SCALE; // 112
export const PIXEL_STRIDE = 36;
const DUTY = 0.62;
const REACH = PIXEL_STRIDE * DUTY / 2 / PIXEL_SCALE;

export const TONGUE_COLOR = '#e2547a';
export const TONGUE_DARK = '#b93a5c';

export const pixHexRgb = (h) => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
export const pixRgbCss = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
export const pixMix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

export function pixRgbHsl(c) {
  const [r, g, b] = c.map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  let h = 0;
  const l = (mx + mn) / 2;
  const d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, s, l];
}

export function pixHslRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  const f = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
}

export function derivePixelPalette(base, flashK = 0) {
  let [h, s, l] = pixRgbHsl(base);
  s = Math.max(0.14, Math.min(0.8, s));
  l = Math.max(0.2, Math.min(0.68, l));
  const dir = l > 0.55 ? -1 : 1;
  const fk = flashK || 0;
  const barHue = h + 150 * fk;
  const tones = [
    pixRgbCss(pixHslRgb(h - 10, s * 0.9, Math.min(0.8, l + 0.24))),
    pixRgbCss(pixHslRgb(h - 6, s * 0.95, l + 0.12)),
    pixRgbCss(pixHslRgb(h, s, l)),
    pixRgbCss(pixHslRgb(h + 4, s, l - 0.08)),
    pixRgbCss(pixHslRgb(h + 7, s * 1.02, l - 0.16)),
    pixRgbCss(pixHslRgb(h + 10, Math.min(0.7, s), Math.max(0.14, l - 0.27))),
  ];
  return {
    tones,
    outline: pixRgbCss(pixHslRgb(h, Math.min(0.65, Math.max(0.18, s * 0.85)), Math.min(0.3, Math.max(0.1, l - 0.34)))),
    deep: tones[4],
    body: tones[2],
    light: tones[1],
    belly: pixRgbCss(pixHslRgb(h - 14, s * 0.38, Math.min(0.8, l + 0.26))),
    bellyShade: pixRgbCss(pixHslRgb(h - 8, s * 0.5, Math.min(0.62, l + 0.1))),
    bar: pixRgbCss(pixHslRgb(barHue, Math.min(0.88, s + 0.1 + 0.22 * fk), l + dir * 0.13 + 0.24 * fk)),
    barDeep: pixRgbCss(pixHslRgb(barHue, Math.min(0.9, s + 0.14 + 0.18 * fk), l + dir * 0.22 + 0.2 * fk)),
    stripe: pixRgbCss(pixHslRgb(h - 16, Math.max(0.1, s * 0.5), l - dir * 0.14 + 0.08 * fk)),
    spot: pixRgbCss(pixHslRgb(h - 20, Math.max(0.08, s * 0.42), l - dir * 0.2 + 0.06 * fk)),
    crest: pixRgbCss(pixHslRgb(h + 10 * fk, s, l - 0.09)),
  };
}

function gaitStep(u) {
  u = ((u % 1) + 1) % 1;
  if (u < DUTY) return { rel: REACH * (1 - 2 * u / DUTY), lift: 0, planted: true };
  const v = (u - DUTY) / (1 - DUTY);
  const e = v * v * (3 - 2 * v);
  const lift = Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.06)), 0.72) * 3.4;
  return { rel: -REACH + 2 * REACH * e, lift, planted: false };
}

const pixHash2 = (x, y) => {
  let n = (x * 73856093) ^ (y * 19349663);
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) % 100;
};

export const PIXEL_STAMPS = {
  leaf: ['00011', '00111', '01110', '11100', '11000'],
  leafB: ['010', '111', '010'],
  bit: ['11', '11'],
  speck: ['1'],
  drop: ['010', '111', '111', '010'],
  star: ['00100', '01110', '11111', '01010', '10001'],
  chip: ['0110', '1111', '1110', '0110'],
};

/**
 * 在离线精灵画布 g 上按骨架与表情姿态绘制变色龙（支持 13 种扩展表情）
 */
export function drawPixelChameleon(g, P, pose) {
  if (!g) return;
  const px = (x, y, w, h, c) => {
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  const disc = (cx, cy, r, c) => {
    for (let y = -Math.ceil(r); y <= r; y++) {
      const w = Math.sqrt(Math.max(0, r * r - y * y));
      px(cx - w, cy + y, w * 2 + 1, 1, c);
    }
  };
  const seg = (x1, y1, x2, y2, w, c) => {
    const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1)));
    for (let i = 0; i <= n; i++) {
      px(x1 + (x2 - x1) * i / n - w / 2, y1 + (y2 - y1) * i / n - w / 2, w, w, c);
    }
  };

  const bob = pose.bob || 0;
  const rock = pose.rock || 0;
  const sitK = pose.sit === true ? 1 : (pose.sit || 0);
  const sleepK = pose.sleep || 0;
  const startleK = pose.startle || 0;
  const airK = pose.air || 0;
  const landK = pose.landK || 0;
  const DROP = 6;
  const by = bob + DROP;
  const tailBy = bob + 1.5;
  const lean = rock * 0.5 + (pose.headX || 0);
  const tones = P.tones;
  const ripplePal = pose.ripplePal || null;
  const waveX = pose.ripple == null ? -999 : 96 - pose.ripple * 116;
  const toneAt = (x, ti) => {
    ti = Math.max(0, Math.min(5, ti));
    if (ripplePal) {
      const d = x - waveX;
      if (d > -6 && d < 30 && (d < 22 || ((x | 0) + (ti & 1)) % 2 === 0)) return ripplePal.tones[ti];
    }
    return tones[ti];
  };
  const patK = pose.pattern == null ? 0 : pose.pattern;

  if (!pose.tailHide) {
    const curl = pose.tailCurl == null ? 0.75 : pose.tailCurl;
    const sway = pose.tailSway || 0;
    const tailPts = [];
    for (let i = 0; i <= 22; i++) {
      const k = i / 22;
      const e = k * k * (3 - 2 * k);
      const lag = Math.sin(pose.t / 780 - k * 2.6) * 0.9 * k + sway * k * k;
      tailPts.push([
        21.5 - e * 13.5 + lag * 0.4,
        33.8 + tailBy + Math.sin(k * Math.PI * 0.62) * 5.2 + k * 1.6 + lag * 0.55,
      ]);
    }
    const tcx = 11.6 + sway * 0.35;
    const tcy = 45.4 + tailBy;
    const turns = 0.85 + curl * 0.85;
    const r0 = 8.6 - curl * 1.1;
    for (let i = 1; i <= 64; i++) {
      const k = i / 64;
      const a = -Math.PI * 0.78 - k * turns * Math.PI * 2;
      const r = r0 * (1 - k * 0.74);
      const lag = Math.sin(pose.t / 780 - 2.6 - k * 3.4) * (0.5 + k * 1.1) + sway * (0.5 + k * 0.8);
      tailPts.push([
        tcx + Math.cos(a) * r + lag * 0.45,
        tcy + Math.sin(a) * r * 0.92 + lag * 0.4,
      ]);
    }
    const tailW = (i) => {
      const k = i / (tailPts.length - 1);
      return 1.15 + 5.3 * Math.pow(1 - k, 0.78);
    };
    tailPts.forEach((pt, i) => {
      const w = tailW(i) + 1.5;
      px(pt[0] - w / 2, pt[1] - w / 2 + 0.55, w, w, P.outline);
    });
    tailPts.forEach((pt, i) => {
      const w = tailW(i);
      const band = (i % 9 === 4 || i % 9 === 5);
      px(pt[0] - w / 2, pt[1] - w / 2, w, w, band ? P.bar : toneAt(pt[0], 2));
      if (w > 2.6) {
        px(pt[0] - w / 2, pt[1] - w / 2, w, Math.max(1, w * 0.3), toneAt(pt[0], 1));
        px(pt[0] - w / 2, pt[1] + w / 2 - Math.max(1, w * 0.28), w, Math.max(1, w * 0.28), toneAt(pt[0], 4));
      }
      if (i % 6 === 3 && w > 1.9) {
        const q = tailPts[Math.min(tailPts.length - 1, i + 1)];
        const dx = q[0] - pt[0];
        const dy = q[1] - pt[1];
        const m = Math.hypot(dx, dy) || 1;
        seg(
          pt[0] - dy / m * w * 0.42, pt[1] + dx / m * w * 0.42,
          pt[0] + dy / m * w * 0.42, pt[1] - dx / m * w * 0.42,
          1.15, band ? P.barDeep : toneAt(pt[0], 5),
        );
      }
      if (i % 5 === 2 && w > 3.2) px(pt[0] - 0.6, pt[1] - 0.6, 1.3, 1.3, band ? P.barDeep : toneAt(pt[0], 3));
    });
  }

  const gait = pose.gait || 0;
  const blend = pose.gaitBlend == null ? (pose.walking ? 1 : 0) : pose.gaitBlend;
  const foot = (hipX, hipY, phaseOff, far, front) => {
    const step = gaitStep(gait + phaseOff);
    const idleStep = (!pose.dangle && sitK < 0.5 && !pose.hang && sleepK < 0.5)
      ? Math.pow(Math.max(0, Math.sin(pose.t / 1050 + phaseOff * 6.1 + (far ? 1.7 : 0))), 10)
      : 0;
    const hangSway = pose.hang ? Math.sin(pose.t / 340 + phaseOff * 6.28) * 3.2 : 0;
    const rel = step.rel * (pose.climb ? 0.92 : 1);
    const lift = step.lift * (pose.climb ? 0.8 : 1);
    const gaitFx = hipX + rel + (far ? -1.6 : 0.8);
    const gaitFy = (far ? 51.1 : 52.4) - lift;
    const idleFx = hipX + idleStep * 1.8 + hangSway + (pose.climb ? (far ? -2.4 : 2.4) : 0)
      + sitK * 2.5
      + (front ? 1 : -1) * (landK * 2.4 + startleK * 1.7 + airK * 2.6)
      - sleepK * (front ? 2.4 : -1.2);
    const idleFy = 52.4 - idleStep * 2.6
      + (pose.dangle || pose.hang ? 2.6 + Math.sin(pose.t / 300 + phaseOff * 6.28) * 1.9 : 0)
      - sitK * 1.2 - airK * 3.4 - sleepK * 2.5;
    const fx = idleFx + (gaitFx - idleFx) * blend;
    const fy = idleFy + (gaitFy - idleFy) * blend;
    const hy = hipY + by + sitK * 2.4 + sleepK * 3.4;
    const bow = (2.7 + lift * blend * 0.7) * (front ? 1 : -1);
    const kx = (hipX + fx) / 2 + bow;
    const ky = hy + (fy - hy) * 0.44 - lift * blend * 0.42;
    const ti = far ? 4 : 2;
    const tiD = far ? 5 : 4;
    seg(hipX, hy + 0.8, kx, ky + 0.8, 6.0, P.outline);
    seg(kx, ky + 0.8, fx, fy - 0.2, 4.3, P.outline);
    seg(hipX, hy, kx, ky, 4.6, toneAt(hipX, ti));
    disc(hipX, hy + 0.4, 2.5, toneAt(hipX, ti));
    seg(hipX - 0.6, hy - 1.7, kx - 0.6, ky - 1.7, 2.0, toneAt(hipX, ti - 1));
    seg(hipX + 0.8, hy + 2.2, kx + 0.8, ky + 2.2, 1.8, toneAt(hipX, tiD));
    for (let i = 1; i <= 3; i++) {
      const tx = hipX + (kx - hipX) * i / 4;
      const ty = hy + (ky - hy) * i / 4;
      px(tx - 0.5, ty - 0.5, 1.1, 1.1, toneAt(hipX, tiD));
    }
    seg(kx, ky, fx, fy, 3.3, toneAt(hipX, ti));
    seg(kx - 0.4, ky - 1.0, fx - 0.4, fy - 1.0, 1.4, toneAt(hipX, ti - 1));
    disc(kx, ky, 2.0, toneAt(hipX, ti));
    const curlToe = (!step.planted && blend > 0.3) ? 1.5 : 0;
    const toeD = far ? 5 : 4;
    const toeL = far ? 3 : 2;
    px(fx - 4.3, fy - 1.5 - curlToe * 0.3, 4.0, 2.6, P.outline);
    px(fx - 3.9, fy - 1.2 - curlToe * 0.3, 3.3, 2.0, toneAt(fx, toeD));
    px(fx - 3.5, fy - 1.2 - curlToe * 0.3, 1.7, 1.0, toneAt(fx, toeL));
    px(fx + 0.2, fy - 1.5 - curlToe * 0.3, 4.0, 2.6, P.outline);
    px(fx + 0.6, fy - 1.2 - curlToe * 0.3, 3.3, 2.0, toneAt(fx, toeD));
    px(fx + 1.0, fy - 1.2 - curlToe * 0.3, 1.7, 1.0, toneAt(fx, toeL));
    px(fx - 1.2, fy - 2.3, 2.4, 1.8, toneAt(fx, ti));
  };

  if (!pose.armUp) foot(57, 34, 0.50, true, true);
  foot(28, 34, 0.10, true, false);

  const puff = pose.puff || 0;
  const gulp = pose.gulp || 0;
  const aimDip = pose.aimDip || 0;
  const headDx = pose.headX || 0;
  const headDy = pose.headY || 0;
  const sitDrop = sitK * 2.6;
  const outline = [
    [16, 33], [15, 29], [16.5, 24],
    [22, 18.8], [30, 15.8], [39, 14.5], [46, 15.0],
    [50, 16.4], [54, 19],
    [55, 13.5], [57.5, 8], [61, 5.8],
    [64.5, 7.8], [66.5, 12],
    [70, 15.5], [74, 18],
    [77.5, 20], [80, 22], [79.6, 24.8],
    [76.5, 27], [71.5, 28],
    [68, 32], [62, 36],
    [53, 38.6], [43, 39.4],
    [34, 38.4], [24, 36.8],
  ].map(([x, y]) => {
    const headK = x > 54 ? 1 : x > 44 ? 0.5 : 0.2;
    const fanK = (x > 58 && x < 76 && y > 24) ? 1 : 0;
    const puffY = puff * (y > 25 ? 2.6 : -1.5) * (x > 26 && x < 72 ? 1 : 0.3) + puff * fanK * 2.2;
    const gulpY = gulp * fanK * 2.4;
    const curlX = -sleepK * (x > 54 ? 2.6 : x > 40 ? 0.8 : 0) + startleK * (x > 54 ? 0.9 : 0);
    const curlY = sleepK * (x > 54 ? 3.4 : x > 40 ? 1.4 : -0.8) - startleK * (x > 54 ? 1.7 : 0.4);
    return [
      x + lean * headK + puff * fanK * 1.2 + curlX,
      y + by + sitDrop + puffY + gulpY + curlY + (x > 68 ? aimDip : 0),
    ];
  });

  const rowSpan = (y) => {
    let lo = 1e9;
    let hi = -1e9;
    for (let i = 0; i < outline.length; i++) {
      const [x1, y1] = outline[i];
      const [x2, y2] = outline[(i + 1) % outline.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        const x = x1 + (y - y1) / (y2 - y1) * (x2 - x1);
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
    }
    return hi > lo ? [lo, hi] : null;
  };

  const spans = [];
  const colTop = {};
  const colBot = {};
  for (let y = 1; y <= 54; y++) {
    const s = rowSpan(y + 0.5);
    spans[y] = s;
    if (s) {
      for (let x = Math.ceil(s[0]); x <= s[1]; x++) {
        if (colTop[x] == null) colTop[x] = y;
        colBot[x] = y;
      }
    }
  }

  const bars = [25, 35, 45];
  for (let y = 1; y <= 54; y++) {
    const span = spans[y];
    if (!span) continue;
    const [x0, x1] = span;
    for (let x = Math.floor(x0); x <= x1; x++) {
      const top = colTop[x] == null ? y : colTop[x];
      const bot = colBot[x] == null ? y : colBot[x];
      const yy = y - DROP;
      if (x <= x0 + 0.7 || x >= x1 - 1.3 || y <= top + 0.4 || y >= bot - 0.4) {
        px(x, y, 1, 1, P.outline);
        continue;
      }
      const depth = Math.max(1, bot - top);
      const t = (y - top) / depth;
      let ti = Math.round(t * 4.4 + (((x + y) % 2) ? 0.2 : -0.2));
      if (y === top + 1 && x < 55) ti = Math.min(ti, 1);
      if (y >= bot - 2) ti = Math.max(ti, 4);
      if (x >= 55 && yy <= 16) ti += (x < 62 - (yy - 6) * 0.3) ? 1 : -1;
      if (x >= 70 && yy <= 21 && y < top + 4) ti -= 1;
      if (x >= 63 && x < 74 && yy >= 24) ti += 1;
      if (yy >= 17 && yy <= 37 && x < 56) {
        const row = (yy / 3.5) | 0;
        const u = (x + (row % 2) * 2.2) % 4.4;
        const v = yy % 3.5;
        if (v > 2.4 && u > 0.3 && u < 4.1) ti += 1;
        else if (v < 0.6 && u > 1.4 && u < 3.0 && pixHash2(x, yy) < 60) ti -= 1;
      }
      if (x >= 55 && yy <= 17 && ((x + yy * 2) % 6 === 0)) ti += 1;
      if (x >= 55 && yy <= 12 && pixHash2(x, yy) < 24) ti -= 1;
      const hs = pixHash2(x * 3, y * 3);
      if (hs < 3) ti -= 1;
      else if (hs > 97) ti += 1;
      let c = toneAt(x, ti);
      if (yy >= 18 && yy <= 37 && x < 56) {
        for (const bx of bars) {
          const slant = (yy - 27) * 0.15;
          const half = 1.9 - Math.abs(yy - 27) * 0.04;
          const d = Math.abs(x - (bx + slant));
          if (patK > 0.5) {
            const sd = ((x - bx) / 3.3) ** 2 + ((yy - 23) / 3.1) ** 2;
            const sd2 = ((x - bx - 2) / 2.5) ** 2 + ((yy - 31) / 2.5) ** 2;
            if (sd < 1 || sd2 < 1) c = P.bar;
          } else if (d < half && pixHash2(bx | 0, yy) > 14) c = d > half - 1.0 ? P.barDeep : P.bar;
          const sd = ((x - bx - slant) / 1.7) ** 2 + ((yy - 27) / 2.7) ** 2;
          if (sd < 1) c = P.spot;
        }
      }
      if (x >= 18 && x <= 54) {
        const sy = 28 + Math.round(Math.sin((x - 18) / 36 * Math.PI) * 1.5);
        if (yy === sy && x % 10 !== 9) c = P.stripe;
        if (yy === sy + 2 && x % 6 === 2) c = P.stripe;
      }
      if (x < 58 && y >= bot - 5 && yy > 32 && !(y === bot - 5 && (x % 2 === 0))) {
        c = (yy % 3 === 0 || x % 5 === 0) ? P.bellyShade : P.belly;
        if (y >= bot - 2) c = P.bellyShade;
      }
      if (x >= 60 && x <= 71 && yy >= 28 && yy <= 36 && ((x - yy) % 4 === 0)) c = P.bar;
      px(x, y, 1, 1, c);
    }
  }

  // dorsal crest
  for (let i = 0; i < 11; i++) {
    const x = 18.5 + i * 3.35;
    const topY = colTop[Math.round(x)] == null ? 17 : colTop[Math.round(x)];
    const hgt = (2.2 + Math.sin(i / 10 * Math.PI) * 1.8 + (pose.flash ? 1.2 : 0)
      + Math.sin(pose.t / 720 + i * 0.9) * 0.25) * (1 - sleepK * 0.45) + startleK * 1.7;
    for (let r = 0; r < hgt; r++) {
      const w = Math.max(1.0, 3.4 - r * 1.05);
      px(x + (3.4 - w) / 2 - r * 0.45, topY - 1 - r, w, 1, r > hgt - 1.4 ? P.outline : P.crest);
    }
    px(x + 0.3, topY - 1, 1, Math.max(1, hgt - 1.2), toneAt(x, 1));
  }

  // casque ridge
  for (let i = 0; i <= 8; i++) {
    const k = i / 8;
    px(61.5 + k * 9 + lean + headDx, 7.2 + k * k * 9.5 + by + sitDrop + headDy, 1.6, 1.3, toneAt(66, 0));
    px(60.6 - k * 4.6 + lean * 0.8 + headDx, 7.6 + k * 7.5 + by + sitDrop + headDy, 1.4, 1.3, P.outline);
  }

  // throat fan
  if (puff > 0.12) {
    for (let x = 59; x <= 72; x++) {
      const botY = colBot[Math.round(x + lean + headDx)] == null ? 35 + by + sitDrop : colBot[Math.round(x + lean + headDx)];
      const depth = puff * Math.max(0, 6.2 - Math.abs(x - 65.5) * 0.62);
      if (depth < 0.8) continue;
      px(x + lean + headDx, botY - 0.5, 1.7, depth, (x % 3 === 0) ? P.barDeep : toneAt(x, 1));
      px(x + lean + headDx, botY + depth - 1.2, 1.7, 1.2, P.outline);
    }
  }
  const fan = (pose.flash ? 4.8 : 3.0) + puff * 2.4;
  for (let i = 0; i < 8; i++) {
    const x = 59.5 + i * 1.75 + lean + headDx;
    const botY = colBot[Math.round(x)] == null ? 35 : colBot[Math.round(x)];
    const hgt = fan - Math.abs(i - 3.5) * 0.5;
    px(x, botY, 1.5, hgt, P.crest);
    px(x, botY + hgt - 1, 1.5, 1, P.outline);
  }

  // mouth & expressions
  const mx = 79.6 + lean + headDx;
  const my = 24.8 + by + sitDrop + headDy + aimDip;
  if (pose.mouth === 'sad') {
    for (let i = 0; i < 10; i++) px(mx - i, my + Math.sin(i / 10 * Math.PI) * 1.4, 1.2, 1.2, P.outline);
  } else if (pose.mouth === 'wavy') {
    for (let i = 0; i < 10; i++) px(mx - i, my + Math.sin(i * 1.15) * 1.1, 1.2, 1.2, P.outline);
  } else {
    for (let i = 0; i < 10; i++) px(mx - i, my - Math.sin(i / 10 * Math.PI) * 1.1, 1.2, 1.2, P.outline);
  }
  px(mx - 9.5, my + 1.7, 8.5, 1, toneAt(mx - 4, 4));

  if (pose.mouthOpen) {
    px(mx - 7.2, my + 1, 7.4, 3.4, '#7c2d3e');
    px(mx - 2.0, my + 2.4, 2.6, 2.0, TONGUE_COLOR);
    px(mx - 7.2, my + 3.9, 7.4, 1, P.outline);
  } else if (pose.mouth === 'smile') {
    px(mx - 6.4, my + 0.9, 6.2, 2.2, '#7c2d3e');
    px(mx - 4.6, my + 2.2, 3.4, 1.4, TONGUE_COLOR);
    px(mx - 6.4, my + 3.0, 6.2, 1, P.outline);
    px(mx - 10.6, my - 1.9, 1.7, 1.7, P.outline);
    px(mx - 9.6, my - 1.0, 1.5, 1.5, P.outline);
  } else if (pose.mouth === 'smug') {
    px(mx - 10.6, my - 2.1, 1.7, 1.7, P.outline);
    px(mx - 9.4, my - 1.1, 1.5, 1.5, P.outline);
  } else if (pose.mouth === 'o') {
    disc(mx - 3.4, my + 1.7, 2.1, P.outline);
    disc(mx - 3.4, my + 1.7, 1.45, '#7c2d3e');
    px(mx - 4.1, my + 2.2, 1.6, 1.2, TONGUE_COLOR);
  } else if (pose.mouth === 'yawn') {
    disc(mx - 4.4, my + 2.4, 3.2, P.outline);
    disc(mx - 4.4, my + 2.4, 2.5, '#7c2d3e');
    px(mx - 6.2, my + 3.8, 3.8, 1.7, TONGUE_COLOR);
    px(mx - 7.2, my + 5.6, 6.4, 1.1, P.outline);
  } else if (pose.mouth === 'flat') {
    px(mx - 9.5, my + 0.3, 9.5, 1.4, P.outline);
  }

  if (pose.blush) {
    const blushA = typeof pose.blush === 'number' ? Math.min(82, Math.round(pose.blush * 55)) : 44;
    for (let bx2 = 61; bx2 <= 67; bx2++) {
      for (let by2 = 26; by2 <= 28; by2++) {
        if (pixHash2(bx2 * 3, by2 * 7) < blushA) px(bx2 + lean + headDx, by2 + by + sitDrop + headDy, 1.5, 1.3, '#ff9d8a');
      }
    }
  }
  px(mx - 2.4, my - 3.6, 1.6, 1.6, P.outline);
  for (let i = 0; i < 6; i++) px(mx - 3 - i * 1.5, my - 5.2 - i * 0.9, 1.5, 1.2, toneAt(mx, 0));
  for (let i = 0; i < 12; i++) px(54.6 + Math.sin(i / 11 * Math.PI) * 1.5 + lean * 0.5 + headDx * 0.5, 18 + i * 1.4 + by + sitDrop + headDy * 0.6, 1.3, 1.5, toneAt(55, 5));
  for (let i = 0; i < 8; i++) px(63 + i * 1.5 + lean + headDx, 25.8 - Math.sin(i / 7 * Math.PI) * 1.2 + by + sitDrop + headDy + aimDip * 0.5, 1.5, 1.2, toneAt(67, 4));

  // turret eyes (supports full expression range)
  const eye = (ex, ey, r, look, lid, far) => {
    const base = far ? 4 : 3;
    const lit = far ? 2 : 1;
    const hi = far ? 1 : 0;
    const deep = far ? 5 : 4;
    disc(ex, ey + 0.9, r + 1.1, P.outline);
    disc(ex, ey, r + 0.7, toneAt(ex, base));
    const ax = ex + look.x * r * 0.36;
    const ay = ey + look.y * r * 0.36;
    disc(ex - r * 0.18 + look.x * r * 0.14, ey - r * 0.3 + look.y * r * 0.14, r * 0.74, toneAt(ex, lit));
    disc(ex - r * 0.34 + look.x * r * 0.1, ey - r * 0.46 + look.y * r * 0.1, r * 0.4, toneAt(ex, hi));
    for (let gy = -r; gy <= r; gy += 1.7) {
      for (let gx = -r; gx <= r; gx += 1.7) {
        const d = Math.hypot(gx, gy);
        if (d > r - 0.4 || d < r * 0.34) continue;
        const hsh = pixHash2(Math.round(ex + gx) * 3, Math.round(ey + gy) * 5);
        if (hsh < 34) px(ex + gx, ey + gy, 1.5, 1.5, toneAt(ex, d > r * 0.72 ? deep : base));
        else if (hsh > 88) px(ex + gx, ey + gy, 1.4, 1.4, toneAt(ex, lit));
      }
    }
    for (const rr of [0.58, 0.82]) {
      for (let a = 0; a < Math.PI * 2; a += 0.3) {
        const rx = ax + Math.cos(a) * r * rr;
        const ry = ay + Math.sin(a) * r * rr;
        if (Math.hypot(rx - ex, ry - ey) > r - 0.3) continue;
        if (pixHash2(Math.round(rx * 2), Math.round(ry * 2)) < 62) {
          px(rx, ry, 1.4, 1.4, toneAt(ex, Math.sin(a) > 0.25 ? deep : base));
        }
      }
    }
    for (let a = 0; a < Math.PI * 2; a += 0.26) {
      const rx = ex + Math.cos(a) * (r - 0.2);
      const ry = ey + Math.sin(a) * (r - 0.2);
      px(rx, ry, 1.6, 1.6, ((a * 3) | 0) % 2 ? toneAt(ex, base) : toneAt(ex, deep));
    }
    const pupilK = pose.pupilK || 1;
    if (lid > 0.8) {
      for (let a = Math.PI * 0.1; a <= Math.PI * 0.9; a += 0.14) {
        px(ax + Math.cos(a) * r * 0.44, ay + Math.sin(a) * r * 0.3 - r * 0.05, 1.8, 1.8, P.outline);
      }
      px(ax - r * 0.42, ay - r * 0.3, r * 0.84, 1.3, toneAt(ex, base));
    } else {
      const open = Math.max(0.12, 1 - lid * 0.88);
      const ringR = Math.max(far ? 1.05 : 1.5, r * (far ? 0.33 : 0.4) * Math.min(1.18, pupilK) * (0.55 + 0.45 * open));
      for (let a = 0; a < Math.PI * 2; a += 0.24) {
        const rx = ax + Math.cos(a) * ringR;
        const ry = ay + Math.sin(a) * ringR * (0.45 + 0.55 * open);
        px(rx, ry, 1.7, 1.7, ((a * 4) | 0) % 2 ? toneAt(ex, deep) : toneAt(ex, base));
      }
      const apR = Math.max(far ? 0.5 : 0.9, r * (far ? 0.17 : 0.26) * pupilK * open);
      disc(ax, ay, apR + (far ? 0.35 : 0.7), P.outline);
      if (!far) disc(ax, ay, apR, '#b97e26');
      if (r > 4 && pose.expr === 'dizzy') {
        px(ax - 1.2, ay - 0.5, 2.4, 1.0, '#fff3d6');
        px(ax - 0.5, ay - 1.2, 1.0, 2.4, '#fff3d6');
      } else {
        disc(ax, ay, Math.max(0.55, apR * 0.68), far ? P.outline : '#160f06');
        if (!far && r > 4) px(ax - apR * 0.55, ay - apR * 0.7, 1.1, 1.1, '#fff3d6');
      }
      if (lid > 0.08) {
        const droopH = lid * ringR * 1.15;
        for (let gx = -ringR; gx <= ringR; gx += 1.5) {
          const edge = Math.sqrt(Math.max(0, ringR * ringR - gx * gx));
          px(ax + gx, ay - edge - 0.6, 1.6, Math.min(droopH, edge + droopH * 0.4), toneAt(ex, base));
        }
      }
      if (r > 4 && (pose.expr === 'focused' || pose.expr === 'angry')) {
        const slope = pose.expr === 'angry' ? 0.48 : 0.3;
        for (let i = -r; i <= r; i += 1.4) {
          const edgeY = ey - r * 0.98 + ((i + r) / (2 * r)) * r * slope;
          px(ex + i, ey - r - 0.6, 1.7, Math.max(1, edgeY - (ey - r - 0.6)), toneAt(ex, base));
          px(ex + i, edgeY, 1.7, 1.2, P.outline);
        }
      }
      if (r > 4 && pose.expr === 'sad') {
        for (let i = -r; i <= r; i += 1.4) {
          const edgeY = ey - r * 0.72 - ((i + r) / (2 * r)) * r * 0.28;
          px(ex + i, edgeY, 1.6, 1.2, P.outline);
        }
      }
      if (r > 4 && (pose.expr === 'happy' || pose.expr === 'content')) {
        for (let a = Math.PI * 1.08; a <= Math.PI * 1.92; a += 0.13) {
          px(ax + Math.cos(a) * ringR * 1.25, ay + Math.sin(a) * ringR * 0.72 + ringR * 0.85, 1.6, 1.6, P.outline);
        }
        px(ax - ringR * 1.1, ay + ringR * 0.95, ringR * 2.2, r * 0.3, toneAt(ex, lit));
      }
    }
  };

  eye(54.6 + lean * 0.6 + headDx * 0.8, 11.6 + by + sitDrop + headDy * 0.9, 2.5, pose.eyeB, pose.lidB, true);
  eye(67 + lean + headDx, 18.2 + by + sitDrop + headDy + aimDip * 0.6, 6.6, pose.eyeA, pose.lidA, false);
  for (let i = 0; i < 7; i++) {
    px(62 + i * 1.6 + lean + headDx, 12 - Math.sin(i / 6 * Math.PI) * 1.3 + by + sitDrop + headDy, 1.7, 1.3, toneAt(66, 0));
  }

  if (pose.armUp) {
    const k = pose.armK == null ? 1 : pose.armK;
    const sx2 = 55 + lean;
    const sy2 = 35 + by + sitDrop;
    let tx2 = 64 + lean;
    let ty2 = 17 + by;
    if (pose.armMode === 'scratch') {
      tx2 = 58.5 + lean + Math.sin(pose.t / 52) * 1.7;
      ty2 = 10.5 + by + sitDrop + Math.cos(pose.t / 52) * 1.3;
    } else if (pose.armMode === 'stretch') {
      tx2 = 75 + lean;
      ty2 = 49.5;
    }
    const hx = sx2 + (tx2 - sx2) * k;
    const hy2 = sy2 + (ty2 - sy2) * k + Math.sin(pose.t / 520) * 0.7 * k;
    const ex2 = (sx2 + hx) / 2 + 4.5 * k;
    const ey2 = (sy2 + hy2) / 2 + 2;
    seg(sx2, sy2 + 0.8, ex2, ey2 + 0.8, 6.2, P.outline);
    seg(ex2, ey2 + 0.8, hx, hy2 + 0.8, 4.6, P.outline);
    seg(sx2, sy2, ex2, ey2, 4.8, toneAt(sx2, 2));
    seg(ex2, ey2, hx, hy2, 3.5, toneAt(sx2, 2));
    seg(sx2 - 1, sy2 - 1, ex2 - 1, ey2 - 1, 1.7, toneAt(sx2, 1));
    px(hx - 3.6, hy2 - 1.8, 3.6, 2.8, toneAt(hx, 4));
    px(hx + 0.8, hy2 - 1.8, 3.6, 2.8, toneAt(hx, 4));
    px(hx - 0.9, hy2 - 3.2, 2.2, 1.9, toneAt(hx, 3));
  } else {
    foot(57 - 2, 36, 0, false, true);
  }
  foot(26, 35.5, 0.60, false, false);
}

/**
 * 纯 Canvas 2D 像素画布与粒子/着色特效渲染器
 */
export class PixelPuppetRenderer {
  constructor(pack = null) {
    this.pack = pack;
    this.naturalColor = pixHexRgb((pack && pack.palette && pack.palette.body) || '#3f9e57');
    this.canvas = null;
    this.ctx = null;
    this.sprite = null;
    this.sg = null;
    this.particles = [];
    this.stains = [];
    this._onResize = null;
    this._initCanvases();
  }

  _initCanvases() {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.className = 'pawge-pixel-canvas';
    canvas.setAttribute('data-pawge-ignore', 'true');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;inset:0;z-index:998;pointer-events:none;image-rendering:pixelated';
    (document.body || document.documentElement).appendChild(canvas);
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    const sprite = document.createElement('canvas');
    sprite.width = PIXEL_GW;
    sprite.height = PIXEL_GH;
    this.sprite = sprite;
    this.sg = sprite.getContext('2d');

    this._onResize = () => {
      if (this.canvas) {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
      }
    };
    this._onResize();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._onResize, { passive: true });
    }
  }

  setLayer(zIndex, opacity) {
    if (!this.canvas) return;
    if (zIndex != null) this.canvas.style.zIndex = String(zIndex);
    if (opacity != null) this.canvas.style.opacity = String(opacity);
  }

  spawnParticles(x, y, kind, n, power, colors, up) {
    const stamp = PIXEL_STAMPS[kind];
    if (!stamp) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.6 + Math.random() * 2.2) * power;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - (up == null ? 1.6 : up),
        stamp,
        color: colors[i % colors.length],
        size: kind === 'leaf' ? 3 : 3 + (Math.random() * 3 | 0),
        rot: (Math.random() - 0.5) * 1.2,
        vr: (Math.random() - 0.5) * 0.22,
        life: 1,
        decay: 0.009 + Math.random() * 0.012,
        grav: kind === 'leaf' ? 0.045 : 0.13,
        flutter: kind === 'leaf' || kind === 'leafB',
      });
    }
  }

  addStain(x, y, r, color, alpha) {
    const blobs = [];
    for (let i = 0; i < 10; i++) {
      blobs.push({
        dx: (Math.random() - 0.5) * r * 1.7,
        dy: (Math.random() - 0.5) * r * 0.5,
        w: r * (0.35 + Math.random() * 0.6),
        h: r * (0.15 + Math.random() * 0.28),
      });
    }
    this.stains.push({ x, y, blobs, color, alpha, life: 1, bloom: 0.3 });
  }

  drawStamp(p) {
    const ctx = this.ctx;
    if (!ctx || !p.stamp) return;
    const s = p.size;
    const rows = p.stamp;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot || 0);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    ctx.fillStyle = p.color;
    const ox = -rows[0].length * s / 2;
    const oy = -rows.length * s / 2;
    rows.forEach((r, j) => {
      for (let i = 0; i < r.length; i++) {
        if (r[i] === '1') ctx.fillRect(ox + i * s, oy + j * s, s, s);
      }
    });
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  renderFrame(state) {
    const ctx = this.ctx;
    if (!ctx || !this.canvas) return;
    const {
      now, dt, scrollX, scrollY, frozen, reduced,
      x, y, dir, heightAboveGround, groundY, climbSide,
      palette, poseFrame, flashStrength, castVisual,
    } = state;

    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // stains
    const easeOut = (k) => 1 - Math.pow(1 - k, 3);
    for (let i = this.stains.length - 1; i >= 0; i--) {
      const s = this.stains[i];
      if (!frozen) { s.bloom = Math.min(1, s.bloom + 0.05 * dt); s.life -= 0.006 * dt; }
      if (s.life <= 0) { this.stains.splice(i, 1); continue; }
      const b = 0.55 + easeOut(s.bloom) * 0.45;
      ctx.globalAlpha = s.alpha * s.life;
      ctx.fillStyle = s.color;
      s.blobs.forEach((bl) => {
        ctx.fillRect(
          Math.round((s.x - scrollX + bl.dx * b - bl.w * b / 2) / 3) * 3,
          Math.round((s.y - scrollY + bl.dy * b - bl.h / 2) / 3) * 3,
          Math.round(bl.w * b / 3) * 3,
          Math.round(bl.h / 3) * 3,
        );
      });
      ctx.globalAlpha = 1;
    }

    // particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (!frozen) {
        p.vy += p.grav * dt;
        if (p.flutter) {
          p.vx += Math.sin(now / 130 + p.rot * 6) * 0.05 * dt;
          p.vx *= 0.985;
          p.vy = Math.min(p.vy, 1.5);
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.life -= p.decay * dt;
      }
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      this.drawStamp({ ...p, x: p.x - scrollX, y: p.y - scrollY });
    }

    // contact shadow
    const sx = x - scrollX;
    const sy = y - scrollY;
    const shScale = Math.max(0.45, 1 - heightAboveGround / 260);
    if (heightAboveGround < 240 && !poseFrame.climb) {
      ctx.fillStyle = `rgba(38,50,56,${(0.17 * shScale).toFixed(3)})`;
      const shY = (groundY - scrollY) - 3;
      ctx.fillRect(sx - 42 * shScale, shY, 84 * shScale, 5);
      ctx.fillRect(sx - 28 * shScale, shY - 3, 56 * shScale, 3);
    }

    // draw chameleon onto offscreen pixel sprite
    if (this.sg) {
      this.sg.clearRect(0, 0, PIXEL_GW, PIXEL_GH);
      drawPixelChameleon(this.sg, palette, poseFrame);
    }

    // transform sprite onto main canvas
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(sx, sy);
    if (poseFrame.climb) {
      ctx.translate(0, -44);
      ctx.rotate(climbSide * -Math.PI / 2);
      ctx.translate(0, 56);
    } else if (poseFrame.hang) {
      ctx.translate(0, -46);
      ctx.rotate(Math.atan2(poseFrame.anchorX - x, poseFrame.anchorY - (y - 46)) * 0.35);
      ctx.translate(0, 46);
    }
    if (poseFrame.turnRatio != null) {
      const u = poseFrame.turnRatio * 2;
      const edge = Math.max(0.22, Math.abs(1 - u));
      ctx.scale(dir * edge * (1 + (poseFrame.squash || 0) * 0.25), 1 - (poseFrame.squash || 0) * 0.22);
    } else {
      const sq = poseFrame.squash || 0;
      const landStretch = poseFrame.landK ? -poseFrame.landK * 0.12 : 0;
      const pokeSq = poseFrame.pokeK ? poseFrame.pokeK * 0.14 : 0;
      ctx.scale(dir * (1 + sq * 0.24 - landStretch + pokeSq), 1 - sq * 0.22 + landStretch - pokeSq);
    }
    if (castVisual && castVisual.shedCanvas && castVisual.shedOutline && castVisual.t >= 18) {
      const k = Math.min(1, (castVisual.t - 18) / 150);
      const peel = Math.min(1, k * 1.6);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 0.92 * (1 - Math.max(0, k - 0.45) * 1.7));
      ctx.translate(-peel * 74, -Math.sin(peel * Math.PI * 0.72) * 46 + Math.sin(castVisual.t / 15) * 4 * k);
      ctx.rotate(-peel * 0.42);
      const scX = 1 - k * 0.34;
      const scY = 1 + peel * 0.06 - k * 0.2;
      for (const [dx, dy] of [[-4, 0], [4, 0], [0, -4], [0, 4], [-3, -3], [3, 3]]) {
        ctx.drawImage(castVisual.shedOutline, -PIXEL_W / 2 * scX + dx, -PIXEL_H * scY + dy, PIXEL_W * scX, PIXEL_H * scY);
      }
      ctx.drawImage(castVisual.shedCanvas, -PIXEL_W / 2 * scX, -PIXEL_H * scY, PIXEL_W * scX, PIXEL_H * scY);
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    if (this.sprite) ctx.drawImage(this.sprite, -PIXEL_W / 2, -PIXEL_H, PIXEL_W, PIXEL_H);
    ctx.restore();

    if (castVisual && typeof castVisual.renderOverlay === 'function') {
      castVisual.renderOverlay(ctx, { now, dt, scrollX, scrollY, sx, sy, dir, palette, reduced, drawStamp: (p) => this.drawStamp(p) });
    }
  }

  destroy() {
    if (this._onResize && typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
      this._onResize = null;
    }
    if (this.canvas) {
      this.canvas.remove();
      this.canvas = null;
    }
    this.ctx = null;
    this.sprite = null;
    this.sg = null;
    this.particles = [];
    this.stains = [];
  }
}

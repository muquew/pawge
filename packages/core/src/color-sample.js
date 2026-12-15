/**
 * Pawge DOM Color Sampler — 宿主元素表面主色采样与 HSL/RGB 色彩计算（供核心与像素技能共用）
 */

export const hexRgb = (h) => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];

export const rgbCss = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
export const mixColor = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

export function rgbHsl(c) {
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

export function hslRgb(h, s, l) {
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

function parseColor(css) {
  const m = /rgba?\(([^)]+)\)/.exec(css || '');
  if (!m) return null;
  const p = m[1].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean).map(Number);
  if (p.length < 3 || p.some(Number.isNaN)) return null;
  return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 };
}

const over = (fg, bg) => (fg.a >= 1 ? fg.rgb : mixColor(bg, fg.rgb, Math.max(0, Math.min(1, fg.a))));

function gradientColor(bgImage) {
  if (!bgImage || !/gradient\(/.test(bgImage)) return null;
  const stops = [...bgImage.matchAll(/rgba?\([^)]+\)/g)]
    .map((m) => parseColor(m[0]))
    .filter((c) => c && c.a > 0.05);
  if (!stops.length) return null;
  const w = stops.reduce((n, c) => n + c.a, 0);
  return stops.reduce((acc, c) => acc.map((v, i) => v + c.rgb[i] * c.a / w), [0, 0, 0]);
}

const imgColorCache = new WeakMap();
function imageColor(el) {
  const src = el.currentSrc || el.src || '';
  const hit = imgColorCache.get(el);
  if (hit && hit.src === src) return hit.rgb;
  let rgb = null;
  try {
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = 24;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(el, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data;
    const buckets = new Map();
    let tr = 0, tg = 0, tb = 0, tn = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const px = [d[i], d[i + 1], d[i + 2]];
      tr += px[0]; tg += px[1]; tb += px[2]; tn++;
      const key = px.map((v) => v >> 5).join(',');
      const sat = rgbHsl(px)[1];
      const b = buckets.get(key) || { w: 0, r: 0, g: 0, b: 0 };
      const wgt = 0.35 + sat;
      b.w += wgt; b.r += px[0] * wgt; b.g += px[1] * wgt; b.b += px[2] * wgt;
      buckets.set(key, b);
    }
    if (tn) {
      let best = null;
      for (const b of buckets.values()) if (!best || b.w > best.w) best = b;
      const dom = [best.r / best.w, best.g / best.w, best.b / best.w];
      rgb = mixColor(dom, [tr / tn, tg / tn, tb / tn], 0.35);
    }
  } catch (_) { rgb = null; }
  if (rgb) imgColorCache.set(el, { src, rgb });
  return rgb;
}

const bgImgCache = new Map();
function bgImageColor(bgImage) {
  const m = /url\(["']?([^"')]+)["']?\)/.exec(bgImage || '');
  if (!m) return null;
  if (bgImgCache.has(m[1])) return bgImgCache.get(m[1]);
  bgImgCache.set(m[1], null);
  const im = new Image();
  im.crossOrigin = 'anonymous';
  im.onload = () => { bgImgCache.set(m[1], imageColor(im)); };
  im.src = m[1];
  return null;
}

/**
 * 对任意 DOM 元素采样可代表其视觉基调的主色（表面、边框、文字、子媒体加权竞争）。
 */
export function sampleElementColor(el, fallbackRgb = [63, 158, 87]) {
  if (!el || typeof getComputedStyle !== 'function') return fallbackRgb.slice();
  const cs = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const area = Math.max(1, rect.width * rect.height);
  const cands = [];
  const add = (rgb, w, src) => { if (rgb && w > 0) cands.push({ rgb, w, src }); };

  const media = /^(IMG|CANVAS|VIDEO)$/.test(el.tagName) ? el
    : el.querySelector(':scope > img, :scope > canvas, :scope > video, :scope > picture img');
  if (media) {
    const mr = media.getBoundingClientRect();
    add(imageColor(media), 0.25 + 2.2 * Math.min(1, (mr.width * mr.height) / area), 'media');
  }

  let surface = null;
  const grad = gradientColor(cs.backgroundImage);
  const bgImg = grad ? null : bgImageColor(cs.backgroundImage);
  const ownBg = parseColor(cs.backgroundColor);
  if (grad || bgImg) surface = grad || bgImg;
  if (ownBg && ownBg.a > 0.03) surface = surface ? over({ rgb: surface, a: 0.85 }, ownBg.rgb) : null;
  if (!surface || (ownBg && ownBg.a < 1)) {
    let anc = el.parentElement;
    let under = null;
    while (anc && !under) {
      const acs = getComputedStyle(anc);
      under = gradientColor(acs.backgroundImage) || bgImageColor(acs.backgroundImage);
      const abg = parseColor(acs.backgroundColor);
      if (!under && abg && abg.a > 0.03) under = abg.rgb;
      anc = anc.parentElement;
    }
    under = under || [255, 255, 255];
    surface = surface || (ownBg && ownBg.a > 0.03 ? over(ownBg, under) : under);
  }
  const surfaceSat = rgbHsl(surface)[1] * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, rgbHsl(surface)[2])));
  const ownSurface = Boolean(grad || bgImg || (ownBg && ownBg.a > 0.5));
  add(surface, media ? 0.35 : ownSurface ? 1.6 : 0.35, 'surface');

  for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
    const bw = parseFloat(cs[`border${side}Width`]) || 0;
    const bc = parseColor(cs[`border${side}Color`]);
    if (bw > 0 && bc && bc.a > 0.1) add(over(bc, surface), 0.22 + Math.min(0.5, bw / 6), 'accent');
  }

  const fg = parseColor(cs.color);
  const isTexty = /^(H1|H2|H3|H4|H5|H6|A|BUTTON|LI|BLOCKQUOTE|PRE|TD|TH)$/.test(el.tagName)
    || (el.textContent || '').trim().length > 0;
  if (fg && fg.a > 0.1) add(over(fg, surface), isTexty ? 0.85 : 0.25, 'text');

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
    if (kCol && rgbHsl(kCol)[1] * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, rgbHsl(kCol)[2]))) > 0.18) {
      add(kCol, 1.6 * Math.sqrt(frac), 'accent');
    }
  }

  const shadow = parseColor((cs.boxShadow || '').match(/rgba?\([^)]+\)/)?.[0]);
  if (shadow && shadow.a > 0.1) add(over(shadow, surface), 0.55, 'accent');

  const effSat = (rgb) => {
    const [, ss, ll] = rgbHsl(rgb);
    return ss * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, ll)));
  };
  let best = null;
  let bestScore = -1;
  for (const c of cands) {
    const sat = effSat(c.rgb);
    const score = c.w * (0.55 + sat) * (surfaceSat < 0.18 && sat > 0.18 ? 1.5 : 1);
    if (score > bestScore) { bestScore = score; best = c; }
  }
  let pick = best ? best.rgb : surface;
  if (best && best.src === 'accent' && surfaceSat < 0.18 && !media) pick = mixColor(surface, pick, 0.62);
  const [h, s, l] = rgbHsl(pick);
  const sOut = s < 0.06 ? s : Math.max(0.16, Math.min(0.8, s * (0.15 + 0.85 * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, l))))));
  return hslRgb(h, sOut, Math.max(0.24, Math.min(0.66, l)));
}

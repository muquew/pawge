/**
 * Pawge Core 材质推断引擎（三层概率分布：语义先验 × 计算样式信号 × 内容信号）
 * 仅作概率修正，不做写死映射；遵循先验诚实原则，低证据材质以低置信度输出。
 */

const BASE_MAT_LIST = [
  ['paper', [0.95, 0.05, 0.55, 0.85, 0, 0.05, 0]],
  ['wood', [0.8, 0.05, 0.2, 0.8, 0, 0, 0.1]],
  ['stone', [0, 0.05, 0.15, 0, 0.05, 0, 0]],
  ['metal', [0, 0.95, 0.05, 0, 0.85, 0, 0]],
  ['glass', [0, 0.05, 0.95, 0.1, 0, 0, 0]],
  ['water', [0, 0.7, 0.3, 0.95, 0, 0.4, 0]],
  ['ice', [0, 0.15, 0.8, 0.7, 0, 0.2, 0]],
  ['plant', [0.6, 0.25, 0.5, 0.65, 0, 0.65, 0.95]],
  ['cloth', [0.85, 0.05, 0.35, 0.6, 0, 0, 0]],
  ['plastic', [0.65, 0, 0.2, 0.75, 0, 0, 0]],
  ['rubber', [0.55, 0, 0.05, 0.7, 0, 0, 0]],
  ['data', [0.15, 0.85, 0.25, 0.4, 0.35, 0, 0]],
  ['light', [0.1, 0.6, 0.3, 0.9, 0.1, 0, 0]],
  ['shadow', [0.05, 0.2, 0.25, 0.65, 0.15, 0, 0]],
];

const PROP_KEYS = ['flammable', 'conductive', 'fragile', 'buoyant', 'magnetic', 'edible', 'living'];

function toProps(arr) {
  const out = {};
  for (let i = 0; i < PROP_KEYS.length; i++) {
    out[PROP_KEYS[i]] = Number(arr?.[i]) || 0;
  }
  return out;
}

export const MATERIAL_REGISTRY = new Map(
  BASE_MAT_LIST.map(([name, vec]) => [name, { name, props: toProps(vec) }])
);

const EXTRA_SIGNALS = [];

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function addScore(scores, key, delta) {
  if (key in scores) scores[key] = Math.max(0.01, scores[key] + delta);
}

function parseColor(str) {
  if (!str || str === 'transparent' || str === 'rgba(0, 0, 0, 0)') return null;
  const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  const r = Number(m[1]) / 255;
  const g = Number(m[2]) / 255;
  const b = Number(m[3]) / 255;
  const a = m[4] !== undefined ? Number(m[4]) : 1;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const sat = max === 0 ? 0 : (max - min) / max;
  let hue = 0;
  if (max !== min) {
    const d = max - min;
    if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) hue = ((b - r) / d + 2) * 60;
    else hue = ((r - g) / d + 4) * 60;
  }
  return { r, g, b, a, lum, sat, hue };
}

function applySemanticPriors(el, kindHint, scores) {
  const tag = (el.tagName || '').toUpperCase();
  const role = (el.getAttribute?.('role') || '').toLowerCase();
  const cls = String(el.className || '').toLowerCase();

  if (tag === 'PRE' || tag === 'CODE' || tag === 'KBD' || tag === 'TABLE' || tag === 'THEAD' || kindHint === 'code' || kindHint === 'table' || /code|terminal|console|log|table/.test(cls)) {
    addScore(scores, 'data', 1.45);
    addScore(scores, 'metal', 0.28);
    addScore(scores, 'glass', 0.22);
  } else if (/^H[1-4]$/.test(tag) || kindHint === 'heading') {
    addScore(scores, 'stone', 0.52);
    addScore(scores, 'paper', 0.48);
    addScore(scores, 'light', 0.3);
  } else if (tag === 'BLOCKQUOTE' || kindHint === 'quote') {
    addScore(scores, 'paper', 0.78);
    addScore(scores, 'cloth', 0.42);
  } else if (tag === 'BUTTON' || role === 'button' || role === 'tab' || kindHint === 'button' || kindHint === 'nav' || /\b(btn|cta|pill|tab|chip)\b/.test(cls)) {
    addScore(scores, 'plastic', 0.65);
    addScore(scores, 'rubber', 0.45);
    addScore(scores, 'metal', 0.4);
    addScore(scores, 'glass', 0.25);
  } else if (tag === 'IMG' || tag === 'FIGURE' || tag === 'SVG' || tag === 'VIDEO' || kindHint === 'image') {
    addScore(scores, 'glass', 0.68);
    addScore(scores, 'paper', 0.42);
    addScore(scores, 'plastic', 0.26);
  } else if (tag === 'ARTICLE' || kindHint === 'card' || /card|panel|article|post|note|paper/.test(cls)) {
    addScore(scores, 'paper', 0.62);
    addScore(scores, 'cloth', 0.25);
    addScore(scores, 'plastic', 0.28);
    addScore(scores, 'stone', 0.22);
  }
}

function applyStyleSignals(el, st, scores) {
  if (!st) return;
  const bg = parseColor(st.backgroundColor);
  const bgImg = st.backgroundImage || 'none';
  const boxShadow = st.boxShadow || 'none';
  const borderW = parseFloat(st.borderTopWidth) || 0;
  const radius = parseFloat(st.borderTopLeftRadius) || 0;
  const opacity = parseFloat(st.opacity ?? '1');
  const font = (st.fontFamily || '').toLowerCase();
  const backdrop = st.backdropFilter || st.webkitBackdropFilter || 'none';

  if (/mono|consolas|courier|fira|jetbrains|menlo/.test(font)) {
    addScore(scores, 'data', 0.9);
  }

  if (backdrop !== 'none' || opacity < 0.88 || (bg && bg.a > 0.04 && bg.a < 0.85)) {
    addScore(scores, 'glass', backdrop !== 'none' ? 1.45 : 1.05);
    if (bg && bg.hue >= 175 && bg.hue <= 225) {
      addScore(scores, 'water', 0.32);
      addScore(scores, 'ice', 0.26);
    }
  }

  if (/gradient\(/i.test(bgImg)) {
    addScore(scores, 'light', 0.55);
    addScore(scores, 'glass', 0.36);
    addScore(scores, 'plastic', 0.28);
  } else if (/url\(/i.test(bgImg)) {
    addScore(scores, 'cloth', 0.28);
    addScore(scores, 'wood', 0.22);
    addScore(scores, 'plant', 0.18);
    addScore(scores, 'water', 0.16);
  }

  if (boxShadow !== 'none') {
    const shColor = parseColor(boxShadow.match(/rgba?\([^)]+\)/i)?.[0]);
    const isGlow = shColor && shColor.lum > 0.55 && shColor.a > 0.25;
    if (isGlow) {
      addScore(scores, 'light', 0.85);
    } else if (/0\s+\d+px\s+(\d{2,})px/.test(boxShadow)) {
      addScore(scores, 'shadow', 0.55);
    }
  }

  if (bg && bg.a >= 0.85) {
    if (bg.lum <= 0.18) {
      addScore(scores, 'shadow', 0.95);
      addScore(scores, 'stone', 0.42);
      addScore(scores, 'metal', 0.3);
    } else if (bg.lum >= 0.84) {
      if (bg.sat < 0.14) {
        addScore(scores, 'paper', 0.72);
        addScore(scores, 'light', 0.42);
      } else {
        addScore(scores, 'light', 0.65);
        addScore(scores, 'cloth', 0.3);
      }
    } else if (bg.sat < 0.12 && bg.lum >= 0.28 && bg.lum <= 0.72) {
      addScore(scores, 'metal', 0.58);
      addScore(scores, 'stone', 0.5);
    } else if (bg.hue >= 20 && bg.hue <= 48 && bg.sat >= 0.25 && bg.lum < 0.62) {
      addScore(scores, 'wood', 1.15);
      addScore(scores, 'paper', 0.15);
    } else if (bg.hue >= 85 && bg.hue <= 155 && bg.sat >= 0.28) {
      addScore(scores, 'plant', 0.42);
    } else if (bg.hue >= 175 && bg.hue <= 220 && bg.sat >= 0.28) {
      if (bg.lum > 0.68) addScore(scores, 'ice', 0.34);
      else addScore(scores, 'water', 0.34);
    }
  }

  if (radius >= 16) {
    addScore(scores, 'rubber', 0.55);
    addScore(scores, 'plastic', 0.45);
  } else if (radius <= 2 && borderW >= 2) {
    addScore(scores, 'stone', 0.42);
    addScore(scores, 'metal', 0.34);
  } else if (borderW >= 1 && radius > 2 && radius < 14) {
    addScore(scores, 'paper', 0.26);
    addScore(scores, 'wood', 0.22);
  }
}

function applyContentSignals(el, scores) {
  const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { width: 100, height: 40 };
  const area = Math.max(1, rect.width * rect.height);
  const mediaEls = el.querySelectorAll ? el.querySelectorAll('img, svg, canvas, video') : [];
  let mediaArea = 0;
  for (const m of mediaEls) {
    const r = m.getBoundingClientRect();
    mediaArea += Math.max(0, r.width * r.height);
  }
  const mediaRatio = clamp01(mediaArea / area);
  if (mediaRatio >= 0.35 || el.tagName === 'IMG' || el.tagName === 'VIDEO') {
    addScore(scores, 'glass', 0.42);
    addScore(scores, 'paper', 0.22);
  }

  const text = (el.textContent || '').trim();
  const textLen = text.length;
  const linkCount = el.querySelectorAll ? el.querySelectorAll('a').length : 0;
  const linkDensity = textLen > 0 ? linkCount / Math.max(1, textLen / 28) : (linkCount > 0 ? 1 : 0);

  if (linkDensity >= 0.45 || linkCount >= 5) {
    addScore(scores, 'data', 1.15);
    addScore(scores, 'plastic', 0.22);
  }
  if (textLen >= 120) {
    addScore(scores, 'paper', 0.62);
    addScore(scores, 'cloth', 0.24);
  } else if (textLen > 0 && textLen <= 24) {
    addScore(scores, 'plastic', 0.24);
    addScore(scores, 'metal', 0.2);
  }
  if (el.isContentEditable) {
    addScore(scores, 'rubber', 0.42);
    addScore(scores, 'paper', 0.32);
  }

  // 先验诚实：water / ice / plant 仅由极弱内容/alt 线索轻微修正，保持低置信度
  const hint = `${text.slice(0, 120)} ${el.getAttribute?.('alt') || ''}`.toLowerCase();
  if (/\b(plant|leaf|leaves|forest|botanical|moss|flower|fern)\b|植物|草木|森林|树叶|花朵/.test(hint)) {
    addScore(scores, 'plant', 0.46);
  }
  if (/\b(water|ocean|river|rain|wave|sea|aqua|stream)\b|水流|海洋|雨滴|湖泊/.test(hint)) {
    addScore(scores, 'water', 0.46);
  }
  if (/\b(ice|frost|snow|glacier|chill|frozen)\b|冰雪|寒霜|冰川/.test(hint)) {
    addScore(scores, 'ice', 0.46);
  }
}

export function registerMaterial(def) {
  if (!def || typeof def !== 'object') return false;
  const name = String(def.name || def.id || '').trim();
  if (!name) return false;
  const props = Array.isArray(def.props) ? toProps(def.props) : toProps(PROP_KEYS.map((k) => def.props?.[k] ?? 0));
  MATERIAL_REGISTRY.set(name, { name, props });
  return true;
}

export function registerSignal(fn) {
  if (typeof fn !== 'function') return false;
  EXTRA_SIGNALS.push(fn);
  return true;
}

export function inferMaterial(el, opts = {}) {
  const scores = {};
  for (const name of MATERIAL_REGISTRY.keys()) {
    scores[name] = 0.08;
  }

  if (el && el.nodeType === 1) {
    const st = typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
      ? window.getComputedStyle(el)
      : null;
    applySemanticPriors(el, opts.kind, scores);
    applyStyleSignals(el, st, scores);
    applyContentSignals(el, scores);
    for (const sigFn of EXTRA_SIGNALS) {
      try {
        sigFn(el, scores, { style: st, kind: opts.kind });
      } catch (_) {}
    }
  }

  if (opts.bias && typeof opts.bias === 'object') {
    for (const [k, factor] of Object.entries(opts.bias)) {
      if (k in scores && typeof factor === 'number' && Number.isFinite(factor) && factor > 0) {
        const f = Math.min(6, factor);
        scores[k] = scores[k] * f + (f > 1 ? 0.35 * (f - 1) : 0);
      }
    }
  }

  let total = 0;
  let best = 'paper';
  let bestScore = -1;
  let secondScore = -1;
  for (const [mat, sc] of Object.entries(scores)) {
    const val = Math.max(0.001, sc);
    total += val;
    if (val > bestScore) {
      secondScore = bestScore;
      bestScore = val;
      best = mat;
    } else if (val > secondScore) {
      secondScore = val;
    }
  }

  const p1 = total > 0 ? bestScore / total : 0.1;
  const p2 = total > 0 && secondScore > 0 ? secondScore / total : 0;
  const confidence = Number(Math.min(0.95, Math.max(0.14, p1 * 1.35 + (p1 - p2) * 1.25)).toFixed(2));
  const def = MATERIAL_REGISTRY.get(best);
  return {
    material: best,
    confidence,
    props: def ? { ...def.props } : toProps([]),
  };
}

/**
 * Pawge Materials — 目标材质推断（引擎层，作者不可见、不可改）
 * 语义先验 + 计算样式信号 + 内容信号合成分布；water/ice/plant 先验诚实地弱，
 * 只靠内容/色相信号低置信度命中，不硬编码凑满 14 种。
 * bias 为乘数分布修正（{ material: multiplier }，1 为中性），来自宠物包 materialBias。
 */

// 属性向量顺序：flammable, conductive, fragile, buoyant, magnetic, edible, living
const MAT_PROP_KEYS = ['flammable', 'conductive', 'fragile', 'buoyant', 'magnetic', 'edible', 'living'];
const MAT_TABLE = {
  paper:   [0.90, 0.00, 0.35, 0.55, 0.00, 0.15, 0.05],
  wood:    [0.75, 0.00, 0.30, 0.70, 0.00, 0.05, 0.25],
  stone:   [0.02, 0.05, 0.15, 0.02, 0.10, 0.00, 0.00],
  metal:   [0.05, 0.95, 0.05, 0.02, 0.90, 0.00, 0.00],
  glass:   [0.02, 0.10, 0.95, 0.05, 0.00, 0.00, 0.00],
  water:   [0.00, 0.55, 0.10, 1.00, 0.00, 0.20, 0.30],
  ice:     [0.05, 0.25, 0.80, 0.85, 0.00, 0.10, 0.05],
  plant:   [0.65, 0.15, 0.45, 0.60, 0.00, 0.55, 0.95],
  cloth:   [0.80, 0.00, 0.25, 0.50, 0.00, 0.05, 0.05],
  plastic: [0.55, 0.05, 0.40, 0.65, 0.00, 0.00, 0.00],
  rubber:  [0.45, 0.02, 0.10, 0.60, 0.00, 0.00, 0.00],
  data:    [0.10, 0.70, 0.30, 0.30, 0.20, 0.00, 0.10],
  light:   [0.05, 0.30, 0.20, 0.90, 0.00, 0.00, 0.15],
  shadow:  [0.10, 0.10, 0.20, 0.40, 0.05, 0.00, 0.10],
};
const MAT_PRIOR = {
  paper: 0.22, cloth: 0.08, plastic: 0.08, data: 0.06, glass: 0.05, metal: 0.04,
  wood: 0.04, stone: 0.03, rubber: 0.03, light: 0.02, shadow: 0.02,
  water: 0.01, ice: 0.01, plant: 0.01,
};
const matExtraSignals = [];

/** 引擎内部扩展：注册新材质（不向宠物作者开放） */
export function registerMaterial(def) {
  if (!def || !def.name || !Array.isArray(def.props)) return false;
  MAT_TABLE[def.name] = MAT_PROP_KEYS.map((k, i) => {
    const v = Array.isArray(def.props) ? def.props[i] : def.props[k];
    return Math.max(0, Math.min(1, Number(v) || 0));
  });
  MAT_PRIOR[def.name] = Math.max(0, Number(def.prior) || 0.01);
  return true;
}

/** 引擎内部扩展：注册新信号 fn(el, add, ctx)，add(material, weight) */
export function registerSignal(fn) {
  if (typeof fn === 'function') matExtraSignals.push(fn);
  return matExtraSignals.length;
}

function matProps(material) {
  const row = MAT_TABLE[material] || MAT_TABLE.paper;
  const out = {};
  MAT_PROP_KEYS.forEach((k, i) => { out[k] = row[i]; });
  return out;
}

function matParseRgb(str) {
  if (!str) return null;
  const m = String(str).match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
  if (a < 0.3) return null;
  return { r: +m[1], g: +m[2], b: +m[3], a };
}

function matHueSat({ r, g, b }) {
  const mx = Math.max(r, g, b) / 255;
  const mn = Math.min(r, g, b) / 255;
  const d = mx - mn;
  let h = 0;
  if (d > 0.001) {
    if (mx === r / 255) h = ((g - b) / 255 / d) % 6;
    else if (mx === g / 255) h = (b - r) / 255 / d + 2;
    else h = (r - g) / 255 / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: mx === 0 ? 0 : d / mx, v: mx, lum: 0.2126 * r / 255 + 0.7152 * g / 255 + 0.0722 * b / 255 };
}

const MAT_KEYWORDS = [
  ['water', /(water|ocean|sea|lake|river|rain|wave|水|海|湖|河|雨|浪)/i, 0.22],
  ['ice', /(ice|snow|frost|winter|冰|雪|霜|冬)/i, 0.22],
  ['plant', /(leaf|leaves|plant|flower|tree|forest|garden|叶|花|树|草|森|园)/i, 0.22],
  ['wood', /(wood|timber|木|竹)/i, 0.18],
  ['stone', /(stone|rock|marble|石|岩)/i, 0.16],
  ['metal', /(metal|steel|iron|chrome|金属|钢|铁)/i, 0.16],
  ['glass', /(glass|crystal|玻璃|水晶)/i, 0.16],
  ['paper', /(paper|book|note|letter|纸|书|信|页)/i, 0.16],
];

/**
 * 推断目标材质。opts: { bias?, kind? }（kind 为感知平台类型，可选提示）
 * 返回 { material, confidence, props }，confidence 诚实反映分布集中度。
 */
export function inferMaterial(el, opts = {}) {
  const scores = { ...MAT_PRIOR };
  const add = (m, w) => { if (m in MAT_TABLE) scores[m] = (scores[m] || 0) + w; };
  if (!el || el.nodeType !== 1 || typeof window === 'undefined') {
    return { material: 'paper', confidence: 0.2, props: matProps('paper') };
  }
  const tag = el.tagName;
  const cls = String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '');
  const role = el.getAttribute('role') || '';
  const kind = opts.kind || '';

  // —— 语义先验 ——
  if (tag === 'PRE' || tag === 'CODE' || tag === 'KBD' || tag === 'SAMP' || kind === 'code') add('data', 1.15);
  if (tag === 'TABLE' || tag === 'THEAD' || kind === 'table') { add('data', 0.75); add('metal', 0.12); }
  if (tag === 'BLOCKQUOTE' || kind === 'quote') { add('paper', 0.55); add('cloth', 0.1); }
  if (/^H[1-6]$/.test(tag) || kind === 'heading') { add('paper', 0.38); add('stone', 0.08); }
  if (tag === 'IMG' || tag === 'FIGURE' || tag === 'VIDEO' || tag === 'CANVAS' || kind === 'image') {
    add('glass', 0.42); add('light', 0.18);
  }
  if (tag === 'BUTTON' || role === 'button' || kind === 'button') {
    add('plastic', 0.38); add('metal', 0.14); add('rubber', 0.1);
  }
  if (tag === 'A' || kind === 'nav') { add('data', 0.22); add('plastic', 0.12); }
  if (kind === 'card') { add('paper', 0.3); add('plastic', 0.14); add('glass', 0.08); }
  if (tag === 'HR') { add('metal', 0.2); add('wood', 0.15); }
  if (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tag)) { add('glass', 0.25); add('paper', 0.2); }
  if (/(btn|button|pill|chip|badge)/i.test(cls)) add('plastic', 0.18);
  if (/(card|panel|paper|note|article|post)/i.test(cls)) add('paper', 0.22);
  if (/(glass|frost|blur)/i.test(cls)) add('glass', 0.3);
  if (/(dark|night|shadow)/i.test(cls)) add('shadow', 0.18);

  // —— 计算样式信号 ——
  let st = null;
  try { st = window.getComputedStyle(el); } catch (_) {}
  if (st) {
    const bg = matParseRgb(st.backgroundColor);
    if (bg) {
      const { h, s, lum } = matHueSat(bg);
      if (lum > 0.86 && s < 0.25) { add('paper', 0.34); add('light', 0.14); }
      else if (lum < 0.16) { add('shadow', 0.42); add('stone', 0.1); }
      else if (lum < 0.32) add('shadow', 0.2);
      if (s > 0.32) {
        if (h >= 185 && h <= 255) add('water', 0.16);       // 蓝色相：弱信号
        else if (h >= 70 && h <= 165) add('plant', 0.16);   // 绿色相：弱信号
        else if (h >= 15 && h <= 45 && lum < 0.55) add('wood', 0.18);
        else if (h >= 255 && h <= 320) add('data', 0.1);
      }
      if (s < 0.08 && lum >= 0.32 && lum <= 0.72) { add('stone', 0.2); add('metal', 0.14); }
    }
    const bgImg = st.backgroundImage || '';
    if (bgImg.includes('gradient')) { add('light', 0.22); add('glass', 0.12); }
    if (bgImg.includes('url(')) {
      add('glass', 0.14); add('light', 0.08);
      for (const [m, re, w] of MAT_KEYWORDS) if (re.test(bgImg)) add(m, w);
    }
    const radius = parseFloat(st.borderTopLeftRadius) || 0;
    const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
    if (radius >= 18 || (rect.height > 0 && radius >= rect.height * 0.45)) { add('rubber', 0.2); add('plastic', 0.16); add('cloth', 0.06); }
    else if (radius === 0) { add('stone', 0.08); add('paper', 0.06); }
    const shadow = st.boxShadow || '';
    if (shadow && shadow !== 'none') {
      add('shadow', 0.16);
      if (/inset/.test(shadow)) add('glass', 0.18);
      const glow = matParseRgb(shadow);
      if (glow && matHueSat(glow).s > 0.4) add('light', 0.18);
    }
    if (st.textShadow && st.textShadow !== 'none') add('light', 0.14);
    const bw = parseFloat(st.borderTopWidth) || 0;
    if (bw >= 1 && st.borderTopStyle === 'solid') { add('metal', 0.08); add('stone', 0.06); }
    if (st.borderTopStyle === 'dashed' || st.borderTopStyle === 'dotted') { add('cloth', 0.16); add('paper', 0.1); }
    if (parseFloat(st.opacity) < 0.92) add('glass', 0.3);
    if (st.backdropFilter && st.backdropFilter !== 'none') add('glass', 0.45);
    const font = (st.fontFamily || '').toLowerCase();
    if (/(mono|consolas|courier|menlo)/.test(font)) add('data', 0.85);
    else if (/(serif|georgia|times|song|ming)/.test(font) && !/sans/.test(font)) add('paper', 0.3);
  }

  // —— 内容信号 ——
  const text = (el.textContent || '').slice(0, 600);
  if (text.length > 220) add('paper', 0.3);
  else if (text.length > 60) add('paper', 0.14);
  const digits = (text.match(/\d/g) || []).length;
  if (text.length > 8 && digits / text.length > 0.22) { add('data', 0.3); add('metal', 0.06); }
  if (/[{}();=<>]{4,}/.test(text)) add('data', 0.35);
  const label = `${el.getAttribute('alt') || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`;
  for (const [m, re, w] of MAT_KEYWORDS) {
    if (re.test(label)) add(m, w + 0.08);
    else if (text.length < 240 && re.test(text)) add(m, w * 0.7);
  }
  if (el.querySelectorAll) {
    const links = el.querySelectorAll('a').length;
    if (links >= 4) add('data', Math.min(0.4, links * 0.05));
    const imgs = el.querySelectorAll('img, video, canvas').length;
    if (imgs >= 1 && tag !== 'IMG') { add('glass', 0.12); add('light', 0.06); }
    if (el.querySelector('pre, code, table')) add('data', 0.3);
  }

  for (const fn of matExtraSignals) {
    try { fn(el, add, { kind, style: st }); } catch (_) {}
  }

  // —— 宠物包偏见（乘数修正）——
  const bias = opts.bias;
  if (bias && typeof bias === 'object') {
    for (const [m, v] of Object.entries(bias)) {
      if (m in scores && Number.isFinite(Number(v))) {
        scores[m] *= Math.max(0.05, Math.min(4, Number(v)));
      }
    }
  }

  let best = 'paper';
  let bestScore = -1;
  let total = 0;
  for (const [m, s] of Object.entries(scores)) {
    total += s;
    if (s > bestScore) { bestScore = s; best = m; }
  }
  const share = total > 0 ? bestScore / total : 0.2;
  const confidence = Math.max(0.16, Math.min(0.9, 0.18 + share * 0.85));
  return { material: best, confidence: Number(confidence.toFixed(3)), props: matProps(best) };
}

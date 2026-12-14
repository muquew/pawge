/**
 * Pawge Effects — 13 种效果原语执行层（引擎层）
 * 本体层只写 transform/filter：snapshot inline 原值、与原值复合、播完逐字恢复；
 * 外部改写时以外部最新值为准，只撤回我们写入的后缀。overlay 层为自有透明画布，
 * pointer-events:none、打印隐藏、粒子上限 300、rAF 驱动、页面隐藏暂停。
 * 呈现走材料语言（与书签纸精灵同一世界）：纸屑折痕、墨迹晕染、丝带、回形针、
 * 折纸飞镖、字形碎片、纸边余烬、霜晶、静电裂纹、纸环——有形物质而非发光粒子。
 * 炭笔描边 + 暖白纸面 + 珊瑚/炭灰调色板，元素只作低饱和墨色点缀；无霓虹、无光晕、
 * 无通用星芒。粒子更少更大，带翻滚、柔和投影、重量与落地淡出；平滑渐变（闪烁 ≤3 次/秒）。
 */

const FX_MAX_PARTICLES = 300;
let fxCanvas = null;
let fxCtx = null;
let fxRaf = 0;
let fxLastTs = 0;
export const fxAnims = new Set();       // overlay 效果 + 投射
const fxBodyStates = new WeakMap(); // el -> 本体效果状态
const fxBodyEls = new Set();      // 正在播本体效果的元素（供大脑避让跳跃目标）

export function fxClamp01(v) { return Math.max(0, Math.min(1, v)); }
export function fxEase(t) { return t * t * (3 - 2 * t); } // smoothstep
function fxEnvelope(p) { return Math.sin(Math.PI * fxClamp01(p)); }
export function fxSeeded(seed, i) {
  const x = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function fxEnsureCanvas() {
  if (fxCanvas && fxCanvas.isConnected) return fxCanvas;
  if (typeof document === 'undefined') return null;
  if (!document.getElementById('pawge-fx-styles')) {
    const style = document.createElement('style');
    style.id = 'pawge-fx-styles';
    style.textContent = '@media print { .pawge-fx-canvas { display: none !important; } }';
    (document.head || document.documentElement).appendChild(style);
  }
  fxCanvas = document.createElement('canvas');
  fxCanvas.className = 'pawge-fx-canvas';
  fxCanvas.setAttribute('data-pawge-ignore', 'true');
  fxCanvas.setAttribute('aria-hidden', 'true');
  fxCanvas.style.cssText = 'position:fixed;inset:0;z-index:998;pointer-events:none;';
  (document.body || document.documentElement).appendChild(fxCanvas);
  fxCtx = fxCanvas.getContext('2d');
  fxResizeCanvas();
  window.addEventListener('resize', fxResizeCanvas, { passive: true });
  document.addEventListener('visibilitychange', fxOnVisibility);
  return fxCanvas;
}
function fxResizeCanvas() {
  if (!fxCanvas) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  fxCanvas.width = Math.round((window.innerWidth || 0) * dpr);
  fxCanvas.height = Math.round((window.innerHeight || 0) * dpr);
  fxCanvas.style.width = `${window.innerWidth || 0}px`;
  fxCanvas.style.height = `${window.innerHeight || 0}px`;
  if (fxCtx) fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function fxOnVisibility() {
  if (document.hidden) {
    if (fxRaf) cancelAnimationFrame(fxRaf);
    fxRaf = 0;
  } else if (fxAnims.size || fxBodyEls.size) {
    fxStartLoop();
  }
}
function fxMaybeTeardown() {
  if (fxAnims.size || fxBodyEls.size) return;
  if (fxRaf) cancelAnimationFrame(fxRaf);
  fxRaf = 0;
  if (fxCanvas) {
    fxCanvas.remove();
    fxCanvas = null;
    fxCtx = null;
    window.removeEventListener('resize', fxResizeCanvas);
    document.removeEventListener('visibilitychange', fxOnVisibility);
  }
}
export function fxStartLoop() {
  if (fxRaf || typeof document === 'undefined' || document.hidden) return;
  fxLastTs = performance.now();
  const tick = (now) => {
    fxRaf = 0;
    const dt = Math.min(64, now - fxLastTs);
    fxLastTs = now;
    fxStep(now, dt);
    if (fxAnims.size || fxBodyEls.size) {
      fxRaf = requestAnimationFrame(tick);
    } else {
      fxMaybeTeardown();
    }
  };
  fxRaf = requestAnimationFrame(tick);
}
function fxParticleCount() {
  let n = 0;
  for (const a of fxAnims) n += a.particleCount || 0;
  return n;
}

/* ---------------- 本体层 ---------------- */

export function fxIsInteracting(el) {
  if (!el || !el.isConnected) return false;
  const ae = document.activeElement;
  if (ae && ae !== document.body && (ae === el || el.contains(ae))) return true;
  try { return el.matches(':hover') || el.matches(':active'); } catch (_) { return false; }
}
export function fxHasFixedDescendant(el) {
  if (window.getComputedStyle(el).position === 'fixed') return true;
  const nodes = el.querySelectorAll ? el.querySelectorAll('*') : [];
  const cap = Math.min(nodes.length, 160);
  for (let i = 0; i < cap; i += 1) {
    if (window.getComputedStyle(nodes[i]).position === 'fixed') return true;
  }
  return false;
}
function fxBodyDegraded(el, effect, opts) {
  if (opts.skillEffects !== 'real') return true;
  if (opts.bodyExemptEls && opts.bodyExemptEls.has(el)) return true;
  if (fxIsInteracting(el)) return true;
  if (el.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-pawge-zone]')) return true;
  if (el.closest && el.closest('[data-pawge-zone]')) return true;
  if (el.querySelector && el.querySelector('input, textarea, select, [data-pawge-zone]')) return true;
  if (fxHasFixedDescendant(el)) return true;
  const isFilter = effect.kind === 'glow' || effect.kind === 'freeze' || effect.kind === 'pixelate';
  if (isFilter) {
    const r = el.getBoundingClientRect();
    if (r.width * r.height > 480000 || r.width > (window.innerWidth || 1280) * 0.92) return true;
  }
  return false;
}

let fxNormEl = null;
function fxNormalizeStyleValue(prop, value) {
  if (!value) return '';
  try {
    if (!fxNormEl) fxNormEl = document.createElement('div');
    fxNormEl.style[prop] = '';
    fxNormEl.style[prop] = value;
    return fxNormEl.style[prop] || value;
  } catch (_) {
    return value;
  }
}

function fxRestoreBody(el, state) {
  if (el.isConnected) {
    const strip = (prop, orig, written) => {
      const cur = el.style[prop] || '';
      // 浏览器规范化写入值（尾随零等），比较前先同样规范化
      if (fxNormalizeStyleValue(prop, cur) === fxNormalizeStyleValue(prop, written)) el.style[prop] = orig;
      else if (written && cur.endsWith(written.slice(orig ? orig.length : 0)) && orig !== cur) {
        // 外部已改写：只撤回我们追加的后缀，保留外部最新值
        const suffix = written.slice(orig ? orig.length : 0);
        if (suffix && cur.endsWith(suffix)) el.style[prop] = cur.slice(0, cur.length - suffix.length).trim();
      }
    };
    strip('transform', state.origTransform, state.writtenTransform);
    strip('filter', state.origFilter, state.writtenFilter);
    if (el.style.length === 0) el.removeAttribute('style');
    if (el.dataset) delete el.dataset.pawgeFx;
  }
  fxBodyStates.delete(el);
  fxBodyEls.delete(el);
}

function fxStepBody(el, state, now) {
  if (!el.isConnected) { fxRestoreBody(el, state); return; }
  // 外部动画采样：前两帧比对 computed transform，变化中则整组降级（只撤本体）
  if (state.sampleUntil && now < state.sampleUntil) return;
  if (state.sampleUntil) {
    const cur = window.getComputedStyle(el).transform;
    const animated = (el.getAnimations ? el.getAnimations().some((a) => a.playState === 'running') : false)
      || (state.sampleTransform !== null && cur !== state.sampleTransform);
    state.sampleUntil = 0;
    if (animated) { fxRestoreBody(el, state); return; }
  }
  if (!state.fading && fxIsInteracting(el)) state.fading = now;
  const fadeK = state.fading ? fxClamp01(1 - (now - state.fading) / 160) : 1;
  if (fadeK <= 0) { fxRestoreBody(el, state); return; }

  let tx = 0; let ty = 0; let rot = 0; let scale = 1; let skew = 0;
  let bright = 1; let sat = 1; let hue = 0; let contrast = 1; let sepia = 0; let misreg = 0;
  let alive = false;
  for (const fx of state.effects) {
    const p = (now - fx.start) / fx.durationMs;
    if (p < 0) { alive = true; continue; }
    if (p >= 1) continue;
    alive = true;
    const env = fxEnvelope(p) * fadeK;
    const pw = Math.min(1.2, fx.power || 0.5);
    const t = (now - fx.start) / 1000;
    if (fx.kind === 'shake') {
      // 被风吹的纸：低频摇摆 + 一角掀起（skew），不是高频嗡嗡抖
      const sway = Math.sin(t * Math.PI * 2 * 2.8);
      tx += sway * 5.6 * pw * env;
      ty += -Math.abs(Math.sin(t * Math.PI * 2 * 1.4)) * 1.8 * pw * env;
      rot += sway * 1.5 * pw * env;
      skew += Math.sin(t * Math.PI * 2 * 2.8 + 0.9) * 2.0 * pw * env;
    } else if (fx.kind === 'grow') {
      // 纸面受潮鼓起 / 翘角：微放大 + 倾斜 + 剪切
      scale *= 1 + 0.05 * Math.min(1, pw * 1.7) * env;
      rot += -0.8 * pw * env;
      skew += -1.3 * pw * env;
      ty += -2 * pw * env;
    } else if (fx.kind === 'attract' && fx.fromPt) {
      // 被线牵住拉向宠物：位移 + 朝拉力方向倾斜绷紧
      const r = el.getBoundingClientRect();
      const dx = fx.fromPt.x - (r.left + r.width / 2);
      const dy = fx.fromPt.y - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const pull = Math.min(16, d * 0.11) * pw * env;
      tx += (dx / d) * pull;
      ty += (dy / d) * pull * 0.6;
      rot += Math.sign(dx || 1) * 1.6 * pw * env;
      skew += Math.sign(dx || 1) * 2.2 * pw * env;
    } else if (fx.kind === 'glow') {
      // 光透过纸面：提亮 + 暖黄纸色（sepia）+ 降对比，像背光的纸，不是发光
      bright *= 1 + 0.17 * pw * env;
      sepia += 0.3 * pw * env;
      sat *= 1 - 0.1 * pw * env;
      contrast *= 1 - 0.05 * pw * env;
    } else if (fx.kind === 'freeze') {
      // 纸变挺：去饱和泛青 + 僵直微倾定住
      sat *= 1 - 0.38 * pw * env;
      bright *= 1 + 0.05 * pw * env;
      hue += -9 * pw * env;
      contrast *= 1 + 0.05 * pw * env;
      rot += 0.7 * pw * env;
      scale *= 1 - 0.004 * pw * env;
    } else if (fx.kind === 'pixelate') {
      // 印刷错版：珊瑚/青灰双色版错位投影 + 墨色变淡（drop-shadow 仍属 filter）
      contrast *= 1 + 0.2 * pw * env;
      sat *= 1 - 0.28 * pw * env;
      bright *= 1 + 0.03 * pw * env;
      misreg += 2.4 * pw * env;
      tx += Math.sin(t * Math.PI * 2 * 1.2) * 0.8 * pw * env;
    }
  }
  if (!alive) { fxRestoreBody(el, state); return; } // 全部播完立即逐字恢复，不留残值
  tx = Math.max(-6.5, Math.min(6.5, tx)); // 本体抖动上限 ±6px 量级
  ty = Math.max(-4, Math.min(4, ty));
  scale = Math.min(1.06, scale); // 放大上限 +6%
  const parts = [];
  if (Math.abs(tx) > 0.01 || Math.abs(ty) > 0.01) parts.push(`translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px)`);
  if (Math.abs(rot) > 0.01) parts.push(`rotate(${rot.toFixed(2)}deg)`);
  if (Math.abs(skew) > 0.01) parts.push(`skewX(${skew.toFixed(2)}deg)`);
  if (Math.abs(scale - 1) > 0.0005) parts.push(`scale(${scale.toFixed(4)})`);
  const suffix = parts.length ? ` ${parts.join(' ')}` : '';
  state.writtenTransform = state.origTransform ? state.origTransform + suffix : suffix.trim();
  el.style.transform = state.writtenTransform;
  const fparts = [];
  if (Math.abs(bright - 1) > 0.002) fparts.push(`brightness(${bright.toFixed(3)})`);
  if (Math.abs(sat - 1) > 0.002) fparts.push(`saturate(${sat.toFixed(3)})`);
  if (Math.abs(hue) > 0.2) fparts.push(`hue-rotate(${hue.toFixed(1)}deg)`);
  if (Math.abs(contrast - 1) > 0.002) fparts.push(`contrast(${contrast.toFixed(3)})`);
  if (sepia > 0.002) fparts.push(`sepia(${sepia.toFixed(3)})`);
  if (misreg > 0.05) {
    fparts.push(`drop-shadow(${misreg.toFixed(2)}px 0 rgba(200,75,60,0.42))`);
    fparts.push(`drop-shadow(${(-misreg).toFixed(2)}px 0 rgba(110,140,145,0.42))`);
  }
  const fsuffix = fparts.length ? ` ${fparts.join(' ')}` : '';
  state.writtenFilter = state.origFilter ? state.origFilter + fsuffix : fsuffix.trim();
  el.style.filter = state.writtenFilter;
}

/** 平台/元素当前是否有本体效果在播（大脑据此不选它作跳跃/攀爬目标） */
export function hasBodyEffect(el) {
  return Boolean(el && fxBodyEls.has(el));
}


/* ---------------- 材料语言绘制 ----------------
 * 调色板与书签宠物同源：暖白纸面、炭笔描边、珊瑚丝带；元素色只作墨色点缀。
 * 每种元素是一种有形物质，13 种原语都用这套物质说话，不用发光点/星芒/光环。
 */

export const FX_PAPER = '#FFFAF0';
export const FX_PAPER_SHADE = '#F0E2CE';
export const FX_INK = '#3C3633';
export const FX_CORAL = '#EA6B58';
export const FX_CORAL_DARK = '#C84B3C';
const FX_GLYPHS = ['¶', '§', '†', '‡', '&', 'a', 'g', '頁', '文', '*'];
const FX_MATTER_SHAPES = new Set([
  'paper-scrap', 'ribbon', 'dart', 'clip', 'glyph', 'ink-drop', 'ink-bloom',
  'ember-scrap', 'frost', 'static-scrap', 'paper-ring', 'ash-scrap', 'paper-petal',
]);

function fxElementOf(anim) {
  return anim.element && ELEMENT_STYLE[anim.element] ? anim.element : 'wind';
}
function fxTintOf(anim) {
  return ELEMENT_STYLE[fxElementOf(anim)].color;
}
/** 作者 shape 是新材料名则用之；旧名（petal/spark/dot/shard/ring/drop）按元素物质兜底 */
function fxMatterShape(element, shape) {
  if (shape && FX_MATTER_SHAPES.has(shape)) return shape;
  const style = ELEMENT_STYLE[element] || ELEMENT_STYLE.wind;
  return style.shape;
}
export function fxSoftShadow(c, x, y, w, alpha) {
  if (alpha <= 0.01 || w <= 0) return;
  c.save();
  c.fillStyle = FX_INK;
  c.globalAlpha = alpha * 0.16;
  c.beginPath();
  c.ellipse(x, y, w, Math.max(1.6, w * 0.24), 0, 0, Math.PI * 2);
  c.fill();
  c.globalAlpha = alpha * 0.1;
  c.beginPath();
  c.ellipse(x, y, w * 1.5, Math.max(2.2, w * 0.36), 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
/** 不规则纸片路径（撕纸边），w/h 为半宽半高，seed 决定撕口形状 */
function fxScrapPath(c, w, h, seed) {
  const j = (i) => (fxSeeded(seed, i) - 0.5) * 0.34;
  const pts = [
    [-w * (1 + j(1)), -h * (0.82 + j(2))],
    [-w * 0.25, -h * (1 + j(3))],
    [w * (0.92 + j(4)), -h * (0.9 + j(5))],
    [w * (1 + j(6)), h * 0.15],
    [w * (0.8 + j(7)), h * (0.95 + j(8))],
    [-w * 0.1, h * (0.85 + j(9))],
    [-w * (0.95 + j(10)), h * (0.7 + j(11))],
  ];
  c.beginPath();
  pts.forEach(([px, py], i) => { if (i === 0) c.moveTo(px, py); else c.lineTo(px, py); });
  c.closePath();
  return pts;
}
/** 纸屑：暖白纸面 + 炭笔描边 + 一道折痕；flip 模拟翻面（背面略暗） */
function fxDrawScrap(c, x, y, size, rot, flip, alpha, tint, seed) {
  const w = size;
  const h = size * (0.62 + fxSeeded(seed, 21) * 0.3);
  const back = flip < 0;
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(Math.max(0.22, Math.abs(flip)), 1);
  c.globalAlpha = alpha;
  fxScrapPath(c, w, h, seed);
  c.fillStyle = back ? FX_PAPER_SHADE : FX_PAPER;
  c.fill();
  c.strokeStyle = FX_INK;
  c.globalAlpha = alpha * 0.82;
  c.lineWidth = 1.35;
  c.stroke();
  // 折痕：对角一道浅线 + 折面微暗
  c.globalAlpha = alpha * 0.85;
  c.strokeStyle = tint;
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(-w * 0.85, h * 0.55);
  c.lineTo(w * 0.55, -h * 0.8);
  c.stroke();
  c.globalAlpha = alpha * 0.16;
  c.fillStyle = tint;
  c.beginPath();
  c.moveTo(-w * 0.85, h * 0.55);
  c.lineTo(w * 0.55, -h * 0.8);
  c.lineTo(w * 0.9, h * 0.7);
  c.closePath();
  c.fill();
  c.restore();
}
/** 丝带段：珊瑚色弯带，尾端 V 形缺口（与宠物尾巴同款） */
export function fxDrawRibbon(c, x, y, size, rot, alpha, seed) {
  const bend = (fxSeeded(seed, 31) - 0.5) * size * 0.9;
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.globalAlpha = alpha;
  c.beginPath();
  c.moveTo(-size, -size * 0.3);
  c.quadraticCurveTo(0, -size * 0.3 + bend, size, -size * 0.22);
  c.lineTo(size * 0.72, 0);
  c.lineTo(size, size * 0.3);
  c.quadraticCurveTo(0, size * 0.3 + bend, -size, size * 0.3);
  c.closePath();
  c.fillStyle = '#EE7A64';
  c.fill();
  c.strokeStyle = FX_INK;
  c.globalAlpha = alpha * 0.45;
  c.lineWidth = 1.1;
  c.stroke();
  c.globalAlpha = alpha * 0.5;
  c.strokeStyle = FX_CORAL_DARK;
  c.beginPath();
  c.moveTo(-size * 0.9, bend * 0.4);
  c.quadraticCurveTo(0, bend, size * 0.8, bend * 0.3);
  c.stroke();
  c.restore();
}
/** 折纸飞镖：指向 +x，两翼折面一明一暗，鼻尖一点珊瑚 */
function fxDrawDart(c, x, y, size, rot, alpha, tint) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.globalAlpha = alpha;
  c.beginPath();
  c.moveTo(size, 0);
  c.lineTo(-size * 0.95, -size * 0.58);
  c.lineTo(-size * 0.42, 0);
  c.closePath();
  c.fillStyle = FX_PAPER;
  c.fill();
  c.beginPath();
  c.moveTo(size, 0);
  c.lineTo(-size * 0.42, 0);
  c.lineTo(-size * 0.95, size * 0.58);
  c.closePath();
  c.fillStyle = FX_PAPER_SHADE;
  c.fill();
  c.strokeStyle = FX_INK;
  c.globalAlpha = alpha * 0.6;
  c.lineWidth = 1.2;
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(size, 0);
  c.lineTo(-size * 0.95, -size * 0.58);
  c.lineTo(-size * 0.42, 0);
  c.lineTo(-size * 0.95, size * 0.58);
  c.closePath();
  c.stroke();
  c.beginPath();
  c.moveTo(size, 0);
  c.lineTo(-size * 0.42, 0);
  c.stroke();
  c.globalAlpha = alpha * 0.85;
  c.fillStyle = tint || FX_CORAL;
  c.beginPath();
  c.moveTo(size, 0);
  c.lineTo(size * 0.55, -size * 0.13);
  c.lineTo(size * 0.55, size * 0.13);
  c.closePath();
  c.fill();
  c.restore();
}
/** 回形针：双圈钢丝，炭灰线 + 一道纸白高光 */
export function fxDrawClip(c, x, y, size, rot, alpha) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.lineCap = 'round';
  const loop = (w, h, dx, style, lw, a) => {
    c.globalAlpha = a;
    c.strokeStyle = style;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(dx - w, h * 0.4);
    c.lineTo(dx - w, -h + w * 0.55);
    c.arc(dx - w + w * 0.55, -h + w * 0.55, w * 0.55, Math.PI, 0);
    c.lineTo(dx + w * 0.1, h);
    c.stroke();
  };
  loop(size * 0.62, size * 0.95, 0, '#6E6862', 2, alpha);
  loop(size * 0.34, size * 0.68, size * 0.16, '#8A837C', 1.7, alpha);
  loop(size * 0.62, size * 0.95, -0.8, FX_PAPER, 0.8, alpha * 0.5);
  c.restore();
}
/** 字形碎片：小纸片上一个印刷字形 */
function fxDrawGlyph(c, x, y, size, rot, alpha, tint, seed) {
  fxDrawScrap(c, x, y, size * 0.92, rot, 1, alpha, tint, seed);
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.globalAlpha = alpha * 0.9;
  c.fillStyle = FX_INK;
  c.font = `600 ${Math.round(size * 1.25)}px Georgia, 'Times New Roman', serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(FX_GLYPHS[Math.floor(fxSeeded(seed, 41) * FX_GLYPHS.length) % FX_GLYPHS.length], 0, size * 0.06);
  c.restore();
}
/** 墨滴：不规则泪滴形深墨，一点纸白反光 */
function fxDrawInkDrop(c, x, y, size, rot, alpha, tint) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.globalAlpha = alpha * 0.92;
  c.fillStyle = tint;
  c.beginPath();
  c.moveTo(0, -size * 1.15);
  c.bezierCurveTo(size * 0.75, -size * 0.25, size * 0.72, size * 0.55, 0, size * 0.78);
  c.bezierCurveTo(-size * 0.72, size * 0.55, -size * 0.75, -size * 0.25, 0, -size * 1.15);
  c.fill();
  c.globalAlpha = alpha * 0.55;
  c.fillStyle = FX_PAPER;
  c.beginPath();
  c.ellipse(-size * 0.24, size * 0.12, size * 0.14, size * 0.24, 0.4, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
/** 墨迹晕开：不规则墨团 + 细须，边缘比中心淡（洇纸感） */
function fxDrawInkBloom(c, x, y, size, alpha, tint, seed, grow) {
  const g = grow === undefined ? 1 : grow;
  c.save();
  c.translate(x, y);
  for (let layer = 0; layer < 2; layer += 1) {
    const rad = size * g * (layer === 0 ? 1 : 0.58);
    c.globalAlpha = alpha * (layer === 0 ? 0.3 : 0.72);
    c.fillStyle = tint;
    c.beginPath();
    for (let i = 0; i <= 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      const rr = rad * (0.84 + fxSeeded(seed, i * 3 + layer * 50) * 0.3);
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr * 0.82;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath();
    c.fill();
  }
  c.globalAlpha = alpha * 0.28;
  c.strokeStyle = tint;
  c.lineWidth = 1;
  for (let i = 0; i < 4; i += 1) {
    const a = fxSeeded(seed, i + 90) * Math.PI * 2;
    c.beginPath();
    c.moveTo(Math.cos(a) * size * g * 0.5, Math.sin(a) * size * g * 0.42);
    c.quadraticCurveTo(
      Math.cos(a + 0.4) * size * g * 0.95, Math.sin(a + 0.4) * size * g * 0.8,
      Math.cos(a + 0.15) * size * g * 1.12, Math.sin(a + 0.15) * size * g * 0.94,
    );
    c.stroke();
  }
  c.restore();
}
/** 纸边余烬：一边焦黑卷起的纸屑，焦边上几点暗红余烬（克制，不画火焰） */
function fxDrawEmberScrap(c, x, y, size, rot, flip, alpha, seed) {
  fxDrawScrap(c, x, y, size, rot, flip, alpha, '#C46A50', seed);
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(Math.max(0.22, Math.abs(flip)), 1);
  c.globalAlpha = alpha * 0.9;
  c.fillStyle = '#4A3A33';
  c.beginPath();
  c.moveTo(-size * 0.95, size * 0.62);
  for (let i = 0; i <= 5; i += 1) {
    c.lineTo(-size * 0.95 + (i / 5) * size * 1.85, size * (0.62 - fxSeeded(seed, i + 60) * 0.34));
  }
  c.lineTo(size * 0.9, size * 0.72);
  c.lineTo(-size * 0.9, size * 0.78);
  c.closePath();
  c.fill();
  for (let i = 0; i < 4; i += 1) {
    c.globalAlpha = alpha * (0.55 + fxSeeded(seed, i + 70) * 0.4);
    c.fillStyle = i % 2 ? '#C46A50' : '#A85A44';
    c.beginPath();
    c.arc(-size * 0.7 + i * size * 0.45, size * 0.58, Math.max(0.9, size * 0.1), 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}
/** 霜晶：六臂枝状冰晶，青灰墨线（不是闪光星） */
function fxDrawFrost(c, x, y, size, rot, alpha, tint, seed) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.strokeStyle = tint;
  c.lineCap = 'round';
  for (let arm = 0; arm < 6; arm += 1) {
    const a = (arm / 6) * Math.PI * 2 + fxSeeded(seed, arm) * 0.2;
    const len = size * (0.8 + fxSeeded(seed, arm + 10) * 0.35);
    c.globalAlpha = alpha * 0.85;
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    c.stroke();
    c.lineWidth = 1;
    for (const f of [0.45, 0.72]) {
      const bx = Math.cos(a) * len * f;
      const by = Math.sin(a) * len * f;
      const bl = len * (0.34 - f * 0.14);
      for (const s of [-1, 1]) {
        const ba = a + s * 0.85;
        c.beginPath();
        c.moveTo(bx, by);
        c.lineTo(bx + Math.cos(ba) * bl, by + Math.sin(ba) * bl);
        c.stroke();
      }
    }
  }
  c.globalAlpha = alpha * 0.9;
  c.fillStyle = FX_PAPER;
  c.beginPath();
  c.arc(0, 0, Math.max(1.2, size * 0.14), 0, Math.PI * 2);
  c.fill();
  c.restore();
}
/** 静电裂纹：干纸静电式的细折线放射，赭石墨色 */
function fxDrawStatic(c, x, y, size, rot, alpha, tint, seed) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.strokeStyle = tint;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + fxSeeded(seed, i + 5) * 0.9;
    const len = size * (0.85 + fxSeeded(seed, i + 15) * 0.5);
    c.globalAlpha = alpha * (0.75 - i * 0.1);
    c.lineWidth = i === 0 ? 1.7 : 1.2;
    c.beginPath();
    let px = 0; let py = 0;
    c.moveTo(0, 0);
    for (let sgm = 1; sgm <= 3; sgm += 1) {
      const f = sgm / 3;
      const off = (fxSeeded(seed, i * 10 + sgm) - 0.5) * size * 0.55 * (sgm < 3 ? 1 : 0.3);
      px = Math.cos(a) * len * f - Math.sin(a) * off;
      py = Math.sin(a) * len * f + Math.cos(a) * off;
      c.lineTo(px, py);
    }
    c.stroke();
  }
  c.restore();
}
/** 纸环：手绘感微颤的同心纸圈（声波是纸面震出来的圈） */
export function fxDrawPaperRing(c, x, y, rad, alpha, tint, seed, squash) {
  const sq = squash === undefined ? 0.62 : squash;
  for (let ring = 0; ring < 1; ring += 1) {
    const rr = rad * (ring === 0 ? 1 : 0.78);
    c.save();
    c.globalAlpha = alpha * (ring === 0 ? 0.75 : 0.4);
    c.strokeStyle = ring === 0 ? tint : FX_INK;
    c.lineWidth = ring === 0 ? 1.8 : 1.1;
    c.beginPath();
    for (let i = 0; i <= 36; i += 1) {
      const a = (i / 36) * Math.PI * 2;
      const wob = 1 + Math.sin(a * 3 + seed) * 0.03 + Math.sin(a * 7 + seed * 2) * 0.018;
      const px = x + Math.cos(a) * rr * wob;
      const py = y + Math.sin(a) * rr * sq * wob;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath();
    c.stroke();
    c.restore();
  }
}
/** 折纸花瓣：尖瓣纸片 + 中折线（bloom 用） */
function fxDrawPaperPetal(c, x, y, size, rot, alpha, tint) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.globalAlpha = alpha;
  c.beginPath();
  c.moveTo(0, -size);
  c.quadraticCurveTo(size * 0.62, -size * 0.2, 0, size * 0.72);
  c.quadraticCurveTo(-size * 0.62, -size * 0.2, 0, -size);
  c.fillStyle = FX_PAPER;
  c.fill();
  c.strokeStyle = FX_INK;
  c.globalAlpha = alpha * 0.5;
  c.lineWidth = 1.1;
  c.stroke();
  c.globalAlpha = alpha * 0.65;
  c.strokeStyle = tint;
  c.beginPath();
  c.moveTo(0, -size * 0.92);
  c.lineTo(0, size * 0.62);
  c.stroke();
  c.restore();
}
/** 按物质名画一件东西；o: {rot, flip, alpha, tint, seed, grow} */
function fxDrawMatter(c, shape, x, y, size, rot, alphaIn, oIn) {
  const o = oIn || {};
  const flip = o.flip === undefined ? 1 : o.flip;
  const alpha = Math.max(0, Math.min(1, alphaIn === undefined ? 1 : alphaIn));
  if (alpha <= 0.01 || size <= 0.4) return;
  if (!o.noShadow && shape !== 'ink-bloom' && shape !== 'paper-ring' && shape !== 'frost' && shape !== 'static-scrap') {
    fxSoftShadow(c, x + 2, y + size * 0.82, size * 0.72, alpha * 0.85);
  }
  if (shape === 'ribbon') fxDrawRibbon(c, x, y, size, rot, alpha, o.seed || 0);
  else if (shape === 'dart') fxDrawDart(c, x, y, size, rot, alpha, o.tint);
  else if (shape === 'clip') fxDrawClip(c, x, y, size, rot, alpha);
  else if (shape === 'glyph') fxDrawGlyph(c, x, y, size, rot, alpha, o.tint, o.seed || 0);
  else if (shape === 'ink-drop') fxDrawInkDrop(c, x, y, size * 0.72, rot, alpha, o.tint);
  else if (shape === 'ink-bloom') fxDrawInkBloom(c, x, y, size, alpha, o.tint, o.seed || 0, o.grow);
  else if (shape === 'ember-scrap') fxDrawEmberScrap(c, x, y, size, rot, flip, alpha, o.seed || 0);
  else if (shape === 'ash-scrap') fxDrawScrap(c, x, y, size, rot, flip, alpha * 0.85, '#8A837C', o.seed || 0);
  else if (shape === 'frost') fxDrawFrost(c, x, y, size, rot, alpha, o.tint, o.seed || 0);
  else if (shape === 'static-scrap') fxDrawStatic(c, x, y, size, rot, alpha, o.tint, o.seed || 0);
  else if (shape === 'paper-ring') fxDrawPaperRing(c, x, y, size, alpha, o.tint, o.seed || 0, 0.8);
  else if (shape === 'paper-petal') fxDrawPaperPetal(c, x, y, size, rot, alpha, o.tint);
  else fxDrawScrap(c, x, y, size, rot, flip, alpha, o.tint, o.seed || 0);
}
/** 空气纹：几道弯曲细线，风过纸面的痕迹 */
function fxDrawAirStreaks(c, cx, cy, span, p, alpha, tint, seed) {
  c.save();
  c.strokeStyle = tint;
  c.lineCap = 'round';
  for (let i = 0; i < 4; i += 1) {
    const y0 = cy + (i - 1.5) * span * 0.16 + (fxSeeded(seed, i) - 0.5) * 10;
    const x0 = cx - span * (0.55 - p * 0.25) + fxSeeded(seed, i + 8) * span * 0.2;
    const len = span * (0.4 + fxSeeded(seed, i + 16) * 0.3);
    c.globalAlpha = alpha * (0.8 - i * 0.12);
    c.lineWidth = 2.1 - i * 0.25;
    c.beginPath();
    c.moveTo(x0, y0);
    c.quadraticCurveTo(x0 + len * 0.55, y0 - 9 - i * 2, x0 + len, y0 - 2);
    c.stroke();
  }
  c.restore();
}
/** 墨洗晕染：水彩洇边的大团淡墨，边缘一圈深色洇线 */
function fxDrawWashBleed(c, cx, cy, rad, alpha, tint, seed, squash) {
  const sq = squash === undefined ? 0.55 : squash;
  c.save();
  c.translate(cx, cy);
  c.scale(1, sq);
  for (let layer = 0; layer < 2; layer += 1) {
    const rr = rad * (layer === 0 ? 1 : 0.7);
    c.globalAlpha = alpha * (layer === 0 ? 0.2 : 0.16);
    c.fillStyle = tint;
    const pts = [];
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      const r2 = rr * (0.82 + fxSeeded(seed, i * 2 + layer * 40) * 0.34);
      pts.push([Math.cos(a) * r2, Math.sin(a) * r2]);
    }
    c.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const cur = pts[i];
      const nxt = pts[(i + 1) % pts.length];
      const mxp = (cur[0] + nxt[0]) / 2;
      const myp = (cur[1] + nxt[1]) / 2;
      if (i === 0) c.moveTo(mxp, myp);
      else c.quadraticCurveTo(cur[0], cur[1], mxp, myp);
    }
    c.quadraticCurveTo(pts[0][0], pts[0][1], (pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2);
    c.closePath();
    c.fill();
    if (layer === 0) {
      c.globalAlpha = alpha * 0.55;
      c.strokeStyle = tint;
      c.lineWidth = 1.6 / sq;
      c.stroke();
    }
  }
  c.restore();
}
/** 纸面透光：暖白纸色的一团柔边（背光的纸），不用发光渐变球 */
function fxDrawTranslucency(c, cx, cy, rad, alpha, seed) {
  c.save();
  for (let i = 3; i >= 1; i -= 1) {
    c.globalAlpha = alpha * 0.1;
    c.fillStyle = '#F6E3C2';
    c.beginPath();
    c.ellipse(cx, cy, rad * (0.55 + i * 0.22), rad * (0.4 + i * 0.16), 0, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}
/** 书签剪影：标签形（底 V 缺口）的墨色影子，可拉长 */
function fxDrawTagSilhouette(c, x, y, w, h, alpha, stretch) {
  c.save();
  c.translate(x, y);
  c.scale(stretch || 1, 1);
  c.globalAlpha = alpha;
  c.fillStyle = '#45404A';
  c.beginPath();
  c.moveTo(-w / 2, -h);
  c.lineTo(w / 2, -h);
  c.lineTo(w / 2, 0);
  c.lineTo(0, -h * 0.22);
  c.lineTo(-w / 2, 0);
  c.closePath();
  c.fill();
  c.restore();
}

function fxDrawOverlay(c, anim, now) {
  const el = anim.el;
  if (!el.isConnected) return false;
  const r = el.getBoundingClientRect();
  const p = (now - anim.start) / anim.durationMs;
  if (p < 0) return true;
  if (p >= 1) return false;
  const fadeK = anim.fading ? fxClamp01(1 - (now - anim.fading) / 160) : 1;
  if (fadeK <= 0) return false;
  if (!anim.fading && fxIsInteracting(el)) anim.fading = now;
  const env = fxEnvelope(p) * fadeK;
  const pw = Math.min(1.2, anim.power || 0.5);
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const element = fxElementOf(anim);
  const tint = fxTintOf(anim);
  const shape = fxMatterShape(element, anim.shape);
  const seed = anim.seed;
  const t = (now - anim.start) / 1000;
  const groundY = r.bottom + 5;

  if (anim.kind === 'burst') {
    // 有形物质迸散：抛出—翻滚—飘落—落地淡出，脚下有影
    if (element === 'wind') fxDrawAirStreaks(c, cx, cy, Math.min(r.width + 70, 330), p, env, tint, seed);
    if (element === 'electric') fxDrawStatic(c, cx, cy, 30 + pw * 22, seed, env * 0.8, tint, seed);
    const n = anim.particleCount;
    for (let i = 0; i < n; i += 1) {
      const a = -Math.PI / 2 + (fxSeeded(seed, i) - 0.5) * Math.PI * 1.7;
      const speed = (52 + fxSeeded(seed, i + 40) * 88) * (0.55 + pw * 0.75);
      const e = fxEase(fxClamp01(p * 1.45));
      const x = cx + Math.cos(a) * (14 + speed * e * 1.45)
        + Math.sin(t * 3.1 + i * 2.3) * 4 * p;
      const rise = Math.sin(Math.PI * fxClamp01(p * 1.05)) * (20 + fxSeeded(seed, i + 60) * 30) * (0.6 + pw * 0.6);
      const fall = Math.pow(fxClamp01((p - 0.45) / 0.55), 2) * (groundY - cy) * 0.85;
      const y = cy + Math.sin(a) * speed * e * 0.42 - rise + fall;
      const landFade = 1 - fxEase(fxClamp01((p - 0.8) / 0.2));
      const alpha = Math.min(1, p * 7) * landFade * fadeK * 0.96;
      const size = 8.5 + fxSeeded(seed, i + 80) * 6.5;
      const flip = Math.cos(t * (5 + fxSeeded(seed, i + 90) * 4) + i * 1.7);
      const rot = a + p * (fxSeeded(seed, i + 100) - 0.5) * 7 + i;
      fxSoftShadow(c, x, groundY, size * 0.8, alpha * (1 - fxClamp01((groundY - y) / 130)) * 0.9);
      // 少数粒子换成同族物质（丝带段/灰烬/墨滴），不全是同一种
      let s = shape;
      if (i % 2 === 1) s = 'paper-scrap';
      if (i % 5 === 4 && element === 'wind') s = 'ribbon';
      else if (i % 5 === 4 && element === 'fire') s = 'ash-scrap';
      else if (i % 5 === 4 && element === 'shadow') s = 'ink-bloom';
      else if (i % 5 === 4 && element === 'data') s = 'paper-scrap';
      fxDrawMatter(c, s, x, y, size, rot, alpha, { flip, tint, seed: seed + i * 13 });
    }
  } else if (anim.kind === 'ripple') {
    const base = Math.max(30, Math.min(150, Math.max(r.width, r.height * 1.6) * 0.5));
    if (element === 'water') {
      // 墨洗洇开 + 几滴墨落下
      fxDrawWashBleed(c, cx, groundY - 16, base * (0.3 + 0.7 * fxEase(p)) * (0.7 + pw * 0.45), env * 0.9, tint, seed, 0.45);
      for (let i = 0; i < 4; i += 1) {
        const dx = (fxSeeded(seed, i) - 0.5) * base * 1.3;
        const dy = -fxEnvelope(fxClamp01(p * 1.2 - i * 0.08)) * (16 + fxSeeded(seed, i + 9) * 18);
        fxDrawMatter(c, 'ink-drop', cx + dx, groundY - 8 + dy, 6, 0.2, env * 0.85, { tint, seed: seed + i });
      }
    } else if (element === 'data') {
      // 翻页纹：一叠页边弧线自左向右扫过 + 右上角掀起
      const sweep = fxEase(p);
      c.save();
      c.strokeStyle = tint;
      c.lineCap = 'round';
      for (let i = 0; i < 5; i += 1) {
        const f = fxClamp01(sweep * 1.25 - i * 0.13);
        if (f <= 0) continue;
        const x0 = r.left + 6 + f * Math.min(r.width - 12, 300);
        c.globalAlpha = env * (0.75 - i * 0.13);
        c.lineWidth = 1.8 - i * 0.2;
        c.beginPath();
        c.moveTo(x0, r.top + 4);
        c.quadraticCurveTo(x0 + 16 * Math.sin(f * Math.PI), cy, x0, r.bottom - 4);
        c.stroke();
      }
      c.restore();
      const lift = Math.sin(Math.PI * fxClamp01(p)) * (0.5 + pw * 0.7);
      if (lift > 0.05) {
        c.save();
        c.globalAlpha = env * 0.95;
        c.beginPath();
        c.moveTo(r.right - 4, r.top + 4);
        c.lineTo(r.right - 4 - 26 * lift, r.top + 4);
        c.lineTo(r.right - 4, r.top + 4 + 26 * lift);
        c.closePath();
        c.fillStyle = FX_PAPER_SHADE;
        c.fill();
        c.strokeStyle = FX_INK;
        c.globalAlpha = env * 0.5;
        c.lineWidth = 1.1;
        c.stroke();
        c.restore();
      }
      for (let i = 0; i < 3; i += 1) {
        const gx = r.left + fxSeeded(seed, i) * Math.min(r.width, 300);
        fxDrawMatter(c, 'glyph', gx, r.top + 12 + fxSeeded(seed, i + 7) * 26 - p * 14,
          7.5, (fxSeeded(seed, i + 3) - 0.5) * 0.9, env * 0.9, { tint, seed: seed + i * 7 });
      }
    } else if (element === 'gravity') {
      // 一圈纸环向内收 + 回形针带着影子被吸向中心（线由 attract 伴随画）
      fxDrawPaperRing(c, cx, cy, base * (1.05 - 0.5 * fxEase(p)) * (0.7 + pw * 0.4),
        env * 0.85, tint, seed, 0.6);
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2 + 0.7 + (seed % 1);
        const d0 = base * (1.0 - 0.62 * fxEase(p));
        const x0 = cx + Math.cos(a) * d0;
        const y0 = cy + Math.sin(a) * d0 * 0.6;
        fxDrawMatter(c, 'clip', x0, y0, 11, a + Math.PI / 2, env, { tint, seed: seed + i });
      }
    } else if (element === 'sound') {
      // 同心纸环一圈圈震开
      for (let i = 0; i < 2; i += 1) {
        const rp = fxClamp01(p * 1.35 - i * 0.24);
        if (rp <= 0) continue;
        fxDrawPaperRing(c, cx, cy, base * (0.3 + 1.0 * fxEase(rp)) * (0.7 + pw * 0.45),
          (1 - rp) * 0.95 * fadeK, tint, seed + i * 3, 0.62);
      }
    } else if (element === 'ice') {
      // 霜沿椭圆边缘结晶生长
      fxDrawPaperRing(c, cx, cy, base * (0.4 + 0.75 * fxEase(p)), env * 0.7, tint, seed, 0.6);
      const n = 7;
      for (let i = 0; i < n; i += 1) {
        const f = fxClamp01(p * 1.5 - (i / n) * 0.55);
        if (f <= 0) continue;
        const a = (i / n) * Math.PI * 2 + seed % 2;
        const rr = base * (0.45 + 0.7 * fxEase(p)) * (0.75 + pw * 0.35);
        fxDrawMatter(c, 'frost', cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.6,
          6 + 7 * fxEase(f), a, env * 0.95, { tint, seed: seed + i * 11 });
      }
    } else if (element === 'light') {
      fxDrawTranslucency(c, cx, cy, base * (0.5 + 0.7 * fxEase(p)), env, seed);
      fxDrawPaperRing(c, cx, cy, base * (0.35 + 0.9 * fxEase(p)), env * 0.55, tint, seed, 0.62);
    } else if (element === 'fire') {
      fxDrawWashBleed(c, cx, groundY - 3, base * (0.4 + 0.8 * fxEase(p)), env * 0.8, '#8A5A44', seed);
      for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * Math.PI * 2 + seed % 2;
        const rr = base * (0.5 + 0.65 * fxEase(p));
        fxDrawMatter(c, 'ember-scrap', cx + Math.cos(a) * rr, groundY - 8 - Math.sin(Math.PI * p) * 14,
          7.5, a + p * 2, env * 0.9, { tint, seed: seed + i * 9, flip: Math.cos(t * 4 + i) });
      }
    } else if (element === 'electric') {
      fxDrawPaperRing(c, cx, cy, base * (0.35 + 0.9 * fxEase(p)), env * 0.6, tint, seed, 0.62);
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2 + seed % 2;
        const rr = base * (0.45 + 0.7 * fxEase(p));
        fxDrawMatter(c, 'static-scrap', cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.6,
          11, a, env * 0.9, { tint, seed: seed + i * 17 });
      }
    } else if (element === 'shadow') {
      fxDrawWashBleed(c, cx, groundY - 3, base * (0.4 + 0.9 * fxEase(p)), env * 0.9, '#45404A', seed);
      fxDrawTagSilhouette(c, cx, groundY - 2, Math.min(r.width * 0.5, 90), 30 + pw * 18, env * 0.32, 1 + fxEase(p) * 0.9);
    } else {
      // wind 及其余：空气纹 + 纸环
      fxDrawAirStreaks(c, cx, cy, Math.min(r.width + 80, 340), p, env, tint, seed);
      for (let i = 0; i < 2; i += 1) {
        const rp = fxClamp01(p * 1.3 - i * 0.2);
        if (rp <= 0) continue;
        fxDrawPaperRing(c, cx, groundY - 4, base * (0.35 + 0.95 * fxEase(rp)) * (0.7 + pw * 0.45),
          (1 - rp) * 0.85 * fadeK, tint, seed + i, 0.3);
      }
    }
  } else if (anim.kind === 'bloom') {
    // 折纸花在目标顶边展开，中心一团墨
    const bx = cx;
    const by = r.top + Math.min(16, r.height * 0.3);
    const open = fxEase(fxClamp01(p * 1.7)) * (1 - fxClamp01((p - 0.78) / 0.22));
    if (element === 'light') fxDrawTranslucency(c, bx, by, 44 * open + 8, env * 0.8, seed);
    else fxDrawWashBleed(c, bx, by + 8, 40 * open + 6, env * 0.7, tint, seed, 0.5);
    const petals = Math.max(5, Math.min(8, anim.particleCount));
    for (let i = 0; i < petals; i += 1) {
      const a = -Math.PI / 2 + (i - (petals - 1) / 2) * (2.9 / petals) * open;
      const dist = (10 + 13 * open) * (0.65 + pw * 0.55);
      const px = bx + Math.cos(a) * dist;
      const py = by + Math.sin(a) * dist * 0.85;
      fxSoftShadow(c, px, by + 16, 7 * open, env * 0.6);
      fxDrawMatter(c, 'paper-petal', px, py, (8 + pw * 4) * open + 0.1, a + Math.PI / 2,
        env * 0.97, { tint: i % 2 ? '#D9A08C' : tint, seed: seed + i });
    }
    fxDrawInkBloom(c, bx, by, 8.5 * open + 0.1, env, element === 'light' ? '#8A6D4A' : tint, seed, 1);
  } else if (anim.kind === 'burn') {
    // 纸边余烬：目标底边一条焦黑卷边 + 卷起的焦纸屑 + 灰烬缓升（克制）
    const span = Math.min(r.width * 0.86, 280);
    const x0 = cx - span / 2;
    const grow = fxEase(fxClamp01(p * 1.6));
    c.save();
    c.globalAlpha = env * 0.88;
    c.fillStyle = '#4A3A33';
    c.beginPath();
    c.moveTo(x0, r.bottom + 2);
    for (let i = 0; i <= 12; i += 1) {
      const f = i / 12;
      const hgt = (5 + fxSeeded(seed, i) * 9) * grow * (0.6 + pw * 0.6)
        * (0.8 + 0.2 * Math.sin(t * Math.PI * 2 * 1.1 + i * 1.3));
      c.lineTo(x0 + f * span, r.bottom + 2 - hgt);
    }
    c.lineTo(x0 + span, r.bottom + 3);
    c.closePath();
    c.fill();
    for (let i = 0; i < 9; i += 1) {
      const f = (i + fxSeeded(seed, i + 30)) / 9;
      c.globalAlpha = env * (0.4 + 0.45 * (0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 0.9 + i * 2.1)));
      c.fillStyle = i % 2 ? '#C46A50' : '#A85A44';
      c.beginPath();
      c.arc(x0 + f * span, r.bottom - 1 - fxSeeded(seed, i + 40) * 6 * grow, 2.1 + pw * 1.2, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    const n = anim.particleCount;
    for (let i = 0; i < n; i += 1) {
      const fx0 = x0 + fxSeeded(seed, i + 50) * span;
      const rise = (t * 0.45 + fxSeeded(seed, i + 70)) % 1;
      const y = r.bottom - 6 - rise * (34 + pw * 30);
      const x = fx0 + Math.sin(t * 2.2 + i * 1.9) * 5 * rise;
      const s = i % 3 === 0 ? 'ember-scrap' : 'ash-scrap';
      fxDrawMatter(c, s, x, y, 7 + fxSeeded(seed, i + 80) * 4.5,
        i + t * (0.8 + fxSeeded(seed, i) * 0.8), env * (1 - rise) * 0.95,
        { tint, seed: seed + i * 13, flip: Math.cos(t * 3.4 + i * 2) });
    }
  } else if (anim.kind === 'shock') {
    // 纸面静电：细裂纹在目标表面爬开 + 顶边纸毛竖起
    const pulse = 0.6 + 0.4 * Math.sin(t * Math.PI * 2 * 1.5);
    const span = Math.min(r.width * 0.88, 300);
    for (let s = 0; s < 3; s += 1) {
      const y0 = r.top + 8 + s * Math.min(22, Math.max(10, r.height * 0.36));
      const reach = fxEase(fxClamp01(p * 1.5 - s * 0.14));
      if (reach <= 0) continue;
      c.save();
      c.globalAlpha = env * pulse;
      c.strokeStyle = tint;
      c.lineWidth = 2.1;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.beginPath();
      const segs = 7;
      for (let i = 0; i <= segs; i += 1) {
        const f = (i / segs) * reach;
        const x = cx - span / 2 + f * span;
        const y = y0 + (i % 2 ? -1 : 1) * (2.5 + fxSeeded(seed, s * 20 + i) * 4.5) * (0.5 + pw * 0.7);
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.stroke();
      c.globalAlpha = env * pulse * 0.4;
      c.strokeStyle = FX_INK;
      c.lineWidth = 0.9;
      c.stroke();
      c.restore();
    }
    for (let i = 0; i < 6; i += 1) {
      const x = cx - span / 2 + (i / 5) * span + (fxSeeded(seed, i + 90) - 0.5) * 14;
      fxDrawMatter(c, 'static-scrap', x, r.top + 4, 8 + pw * 4, -Math.PI / 2 + (fxSeeded(seed, i) - 0.5),
        env * pulse * 0.85, { tint, seed: seed + i * 19 });
    }
  } else if (anim.kind === 'shadow-stretch') {
    // 墨色书签剪影被拉长 + 飞镖影掠过 + 丝带影
    const stretch = fxEase(p) * (0.5 + pw * 0.9);
    fxDrawWashBleed(c, cx + Math.min(r.width, 300) * 0.16 * stretch, groundY - 2,
      Math.min(r.width, 320) * (0.32 + 0.22 * stretch), env * 0.4, '#45404A', seed, 0.2);
    fxDrawTagSilhouette(c, cx + Math.min(r.width, 300) * 0.2 * stretch, groundY - 1,
      Math.min(r.width * 0.44, 92), 24 + pw * 13, env * 0.2, 1 + stretch * 1.15);
    for (let i = 0; i < 3; i += 1) {
      const f = fxClamp01(p * 1.25 - i * 0.16);
      if (f <= 0) continue;
      const x = r.left - 14 + fxEase(f) * (Math.min(r.width, 320) + 40);
      const y = r.top + 12 + i * 13 - Math.sin(f * Math.PI) * 12;
      c.save();
      c.globalAlpha = env * (0.5 - i * 0.13);
      c.translate(x, y + 10);
      c.scale(1, 0.45);
      fxDrawDart(c, 0, 0, 13 - i * 2, 0.06, 1, '#45404A');
      c.restore();
      fxDrawMatter(c, 'dart', x, y, 16 - i * 2.5, 0.06, env * (0.95 - i * 0.22),
        { tint: '#45404A', seed: seed + i });
    }
  } else if (anim.kind === 'sparkle') {
    // 旧名 sparkle，新义：元素物质在目标表面一处处绽开（墨晕/霜晶/静电/字形…），无星芒
    if (element === 'light') fxDrawTranslucency(c, cx, cy, Math.min(r.width, 300) * 0.3, env * 0.7, seed);
    const n = anim.particleCount;
    for (let i = 0; i < n; i += 1) {
      const x = r.left + (0.08 + fxSeeded(seed, i) * 0.84) * Math.min(r.width, 340);
      const y = r.top + fxSeeded(seed, i + 50) * Math.min(r.height, 96);
      const local = fxClamp01(p * 1.45 - fxSeeded(seed, i + 70) * 0.4);
      if (local <= 0) continue;
      const bloomK = Math.sin(Math.PI * fxClamp01(local));
      const size = (7 + fxSeeded(seed, i + 80) * 6) * (0.35 + 0.85 * bloomK) * (0.65 + pw * 0.55);
      fxSoftShadow(c, x, y + size * 0.9, size * 0.7, env * bloomK * 0.7);
      fxDrawMatter(c, shape, x, y - local * 7, size, i * 1.3 + local * 0.8,
        env * (0.35 + bloomK * 0.65),
        { tint: element === 'light' ? '#6B5636' : tint, seed: seed + i * 23, grow: 0.4 + bloomK * 0.8, flip: Math.cos(t * 3 + i * 2) });
    }
  } else if (anim.kind === 'thread') {
    // 绷紧的线：自宠物手边牵到目标，垂度随拉力消失，线上滑着回形针影
    const from = anim.fromPt;
    if (!from) return false;
    const txp = cx - Math.sign(cx - from.x || 1) * Math.min(r.width / 2, 60);
    const typ = r.top + Math.min(r.height / 2, 40);
    const sag = (1 - fxEase(fxClamp01(p * 1.6))) * 26 + Math.sin(Math.PI * p) * 4;
    const mx = (from.x + txp) / 2;
    const my = (from.y + typ) / 2 + sag;
    c.save();
    c.globalAlpha = env * 0.55;
    c.strokeStyle = FX_INK;
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(from.x, from.y);
    c.quadraticCurveTo(mx, my, txp, typ);
    c.stroke();
    c.restore();
    for (let i = 0; i < 2; i += 1) {
      const f = fxClamp01(fxEase(p) * 1.15 - i * 0.22);
      if (f <= 0 || f >= 1) continue;
      const x = (1 - f) * (1 - f) * from.x + 2 * (1 - f) * f * mx + f * f * txp;
      const y = (1 - f) * (1 - f) * from.y + 2 * (1 - f) * f * my + f * f * typ;
      fxSoftShadow(c, x, y + 13, 8, env * 0.8);
      fxDrawMatter(c, 'clip', x, y, 13, Math.atan2(typ - from.y, txp - from.x) + Math.PI / 2,
        env * 0.95, { tint, seed: seed + i });
    }
    fxSoftShadow(c, txp, typ + 14, 12, env);
  } else if (anim.kind === 'wash') {
    // glow 的 overlay 伴随：纸面透光 + 墨晕点亮
    fxDrawTranslucency(c, cx, cy, Math.min(Math.max(r.width, 90), 300) * (0.26 + 0.14 * fxEase(p)), env * 0.85, seed);
  } else if (anim.kind === 'frost-edge') {
    // freeze 的 overlay 伴随：霜晶自四角向内结
    const corners = [[r.left + 8, r.top + 8], [r.right - 8, r.top + 8], [r.left + 8, r.bottom - 6], [r.right - 8, r.bottom - 6]];
    corners.forEach(([x, y], i) => {
      const f = fxClamp01(p * 1.6 - i * 0.14);
      if (f <= 0) return;
      fxDrawMatter(c, 'frost', x, y, (9 + pw * 8) * fxEase(f), i * 1.7, env * 0.95,
        { tint, seed: seed + i * 29 });
    });
  }
  return true;
}

function fxStep(now) {
  for (const el of [...fxBodyEls]) {
    const state = fxBodyStates.get(el);
    if (!state) { fxBodyEls.delete(el); continue; }
    try { fxStepBody(el, state, now); } catch (_) { fxRestoreBody(el, state); }
  }
  if (fxCtx && fxCanvas) {
    fxCtx.clearRect(0, 0, window.innerWidth || 0, window.innerHeight || 0);
    for (const anim of [...fxAnims]) {
      let alive = false;
      try { alive = anim.draw(fxCtx, now); } catch (_) { alive = false; }
      if (!alive) {
        fxAnims.delete(anim);
        if (anim.onDone) { try { anim.onDone(); } catch (_) {} }
      }
    }
  } else {
    for (const anim of [...fxAnims]) {
      if (now >= anim.start + anim.durationMs) fxAnims.delete(anim);
    }
  }
}

const FX_OVERLAY_COUNT = { burst: 11, burn: 8, sparkle: 8, bloom: 7, shock: 6, ripple: 3, 'shadow-stretch': 1 };

/** 命中印记：一圈手绘墨环 + 纸边 + 环上几件物质落下（替代扩散光环） */
function fxDrawHitRing(c, anim, now) {
  const el = anim.el;
  if (!el.isConnected) return false;
  const r = el.getBoundingClientRect();
  const p = (now - anim.start) / anim.durationMs;
  if (p < 0) return true;
  if (p >= 1) return false;
  if (!anim.fading && fxIsInteracting(el)) anim.fading = now;
  const fadeK = anim.fading ? fxClamp01(1 - (now - anim.fading) / 160) : 1;
  if (fadeK <= 0) return false;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const element = fxElementOf(anim);
  const tint = fxTintOf(anim);
  const shape = fxMatterShape(element, anim.shape);
  const base = Math.max(30, Math.min(88, Math.max(r.width, r.height) * 0.3));
  const rad = base * (0.35 + 0.85 * fxEase(p));
  fxDrawPaperRing(c, cx, cy, rad, (1 - p) * 0.65 * fadeK, tint, anim.seed, 0.62);
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2 + anim.seed % 2;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad * 0.62 + Math.pow(p, 2) * 16;
    fxSoftShadow(c, x, r.bottom + 5, 6, (1 - p) * fadeK * 0.8);
    fxDrawMatter(c, shape, x, y, 9, a + p * 2.4, (1 - p) * 0.95 * fadeK,
      { tint, seed: anim.seed + i * 31, flip: Math.cos(p * 9 + i * 2) });
  }
  return true;
}

/**
 * 应用一组 EffectDef。opts: { skillEffects, bodyExempt, element, color, shape, fromPt, ring }
 * element 决定物质身份（纸屑/墨/丝带/回形针…）；ring=true 时额外播命中墨环。
 * attract/glow/freeze 附带 overlay 伴随（绷线/透光/霜角），本体降级时仍可读。
 * bodyExempt 为元素/平台（{el}）集合，命中者只播 overlay。cancel() 立即淡出并恢复本体。
 */
export function applyEffects(el, effects, opts = {}) {
  const noop = { cancel() {} };
  if (!el || el.nodeType !== 1 || !Array.isArray(effects) || !effects.length) return noop;
  const mode = opts.skillEffects || 'real';
  if (mode === 'off') return noop;
  const exemptEls = new Set();
  const exempt = opts.bodyExempt;
  if (exempt) {
    for (const item of exempt) {
      if (!item) continue;
      exemptEls.add(item.nodeType === 1 ? item : item.el);
    }
  }
  const normOpts = { skillEffects: mode, bodyExemptEls: exemptEls };
  const now = performance.now();
  const handles = [];
  const bodyFx = [];
  const element = opts.element && ELEMENT_STYLE[opts.element] ? opts.element : null;

  const addOverlay = (kind, fx, start, durationMs, count) => {
    fxEnsureCanvas();
    const anim = {
      kind, el, start, durationMs, power: fx ? fx.power : 0.7,
      element: (fx && fx.element) || element,
      color: (fx && fx.color) || opts.color || null,
      shape: (fx && fx.shape) || opts.shape || null,
      fromPt: opts.fromPt || null,
      seed: Math.random() * 1000,
      particleCount: Math.max(1, count),
      fading: 0,
      draw(c, tNow) { return fxDrawOverlay(c, anim, tNow); },
    };
    fxAnims.add(anim);
    handles.push(anim);
    return anim;
  };

  for (const fx of effects) {
    if (!fx || !FX_LAYER[fx.kind]) continue;
    const layer = FX_LAYER[fx.kind];
    const start = now + (fx.delayMs || 0);
    const durationMs = Math.max(120, fx.durationMs || 800);
    if (layer === 'body') {
      if (!fxBodyDegraded(el, fx, normOpts)) {
        bodyFx.push({ kind: fx.kind, power: fx.power, start, durationMs, fromPt: opts.fromPt || null });
      }
      if (fx.kind === 'attract' && opts.fromPt) addOverlay('thread', fx, start, durationMs, 2);
      else if (fx.kind === 'glow') addOverlay('wash', fx, start, durationMs, 1);
      else if (fx.kind === 'freeze') addOverlay('frost-edge', fx, start, durationMs, 4);
    } else {
      const count = Math.min(FX_OVERLAY_COUNT[fx.kind] || 6, Math.max(0, FX_MAX_PARTICLES - fxParticleCount()));
      if (count <= 0 && fx.kind !== 'ripple' && fx.kind !== 'shadow-stretch') continue;
      addOverlay(fx.kind, fx, start, durationMs, count);
    }
  }

  if (opts.ring && fxParticleCount() < FX_MAX_PARTICLES) {
    fxEnsureCanvas();
    const ringAnim = {
      kind: 'hit-ring', el, start: now, durationMs: 700, power: 0.8,
      element, color: opts.color || null, shape: opts.shape || null,
      seed: Math.random() * 1000,
      particleCount: 5, fading: 0,
      draw(c, tNow) { return fxDrawHitRing(c, ringAnim, tNow); },
    };
    fxAnims.add(ringAnim);
    handles.push(ringAnim);
  }

  let bodyState = null;
  if (bodyFx.length) {
    bodyState = fxBodyStates.get(el);
    if (!bodyState) {
      bodyState = {
        origTransform: el.style.transform || '',
        origFilter: el.style.filter || '',
        writtenTransform: el.style.transform || '',
        writtenFilter: el.style.filter || '',
        effects: [],
        fading: 0,
        sampleUntil: now + 40,
        sampleTransform: window.getComputedStyle(el).transform,
      };
      fxBodyStates.set(el, bodyState);
      fxBodyEls.add(el);
      if (el.dataset) el.dataset.pawgeFx = '1'; // 感知自扰防护标记
    }
    bodyState.effects.push(...bodyFx);
  }
  if (handles.length || bodyFx.length) fxStartLoop();

  return {
    cancel() {
      const tNow = performance.now();
      for (const anim of handles) if (!anim.fading) anim.fading = tNow;
      if (bodyState && fxBodyStates.get(el) === bodyState && !bodyState.fading) {
        bodyState.fading = tNow;
      }
      fxStartLoop();
    },
  };
}

/**
 * 物质投射：一件有形的东西（折纸飞镖/纸屑/丝带尖/回形针/字形/墨滴…）沿弧线飞向目标，
 * 身后几件小物质飘落，脚下柔和投影；500–780ms 按距离缩放，慢到看得清是什么。
 * 目标滚出视口/被移除则消散并调 onAbort（不进冷却由调用方处理）。
 */
export function project(fromPt, toEl, particle = {}, callbacks = {}) {
  const noop = { cancel() {} };
  if (!fromPt || !toEl || toEl.nodeType !== 1) return noop;
  fxEnsureCanvas();
  const r0 = toEl.getBoundingClientRect();
  const dist = Math.hypot(r0.left + r0.width / 2 - fromPt.x, r0.top + r0.height / 2 - fromPt.y);
  const durationMs = Math.max(500, Math.min(780, 460 + dist * 0.5));
  const element = particle.element && ELEMENT_STYLE[particle.element] ? particle.element : null;
  const shape = fxMatterShape(element || 'wind', particle.shape);
  const tint = particle.color || (element ? ELEMENT_STYLE[element].color : '#B98D7C');
  const trailCount = Math.max(2, Math.min(5, Math.round((particle.count || 6) / 2)));
  const seed = Math.random() * 1000;
  const mainSize = shape === 'dart' ? 22 : shape === 'clip' ? 16 : shape === 'ribbon' ? 20 : 16;
  const anim = {
    kind: 'projectile', el: toEl, start: performance.now(), durationMs,
    particleCount: trailCount + 1, fading: 0, settled: false,
    draw(c, now) {
      if (anim.settled) return false;
      if (!toEl.isConnected) { anim.settle('abort'); return false; }
      const r = toEl.getBoundingClientRect();
      const tx = r.left + r.width / 2;
      const ty = r.top + Math.min(r.height / 2, 42);
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 820;
      if (tx < -30 || tx > vw + 30 || ty < -30 || ty > vh + 30) { anim.settle('abort'); return false; }
      const p = fxClamp01((now - anim.start) / durationMs);
      const lift = Math.min(80, 30 + dist * 0.14);
      const mx = (fromPt.x + tx) / 2;
      const my = Math.min(fromPt.y, ty) - lift;
      const posAt = (e) => ({
        x: (1 - e) * (1 - e) * fromPt.x + 2 * (1 - e) * e * mx + e * e * tx,
        y: (1 - e) * (1 - e) * fromPt.y + 2 * (1 - e) * e * my + e * e * ty,
      });
      const headE = fxEase(p);
      const head = posAt(headE);
      const ahead = posAt(Math.min(1, headE + 0.03));
      const velA = Math.atan2(ahead.y - head.y, ahead.x - head.x);
      const t = (now - anim.start) / 1000;
      // 身后飘落的小物质（不是光点拖尾）：滞后、下落、翻滚、渐淡
      for (let i = trailCount; i >= 1; i -= 1) {
        const lagE = headE - i * 0.075;
        if (lagE <= 0.01) continue;
        const pt = posAt(lagE);
        const drop = i * i * 2.6;
        const alpha = 0.9 * (1 - i / (trailCount + 1)) * Math.min(1, p * 5);
        let s = shape;
        if (shape === 'dart') s = 'paper-scrap';
        else if (shape === 'clip') s = i % 2 ? 'paper-scrap' : 'clip';
        else if (shape === 'ribbon') s = i % 2 ? 'ribbon' : 'paper-scrap';
        fxDrawMatter(c, s, pt.x + Math.sin(t * 4 + i * 2.1) * 3, pt.y + drop,
          Math.max(6, mainSize * 0.62 - i * 1.4),
          velA + i * 0.9 + t * 2, alpha,
          { tint, seed: seed + i * 37, flip: Math.cos(t * 5 + i * 1.8) });
      }
      fxSoftShadow(c, head.x, Math.max(head.y + 16, r.bottom + 4), mainSize * 0.85, 0.85 * Math.min(1, p * 5));
      const oriented = shape === 'dart' || shape === 'ribbon' || shape === 'clip' || shape === 'ink-drop';
      const rot = oriented ? velA + (shape === 'ink-drop' ? Math.PI / 2 : 0)
        : t * 3.2 + seed % 3;
      const flip = shape === 'paper-scrap' || shape === 'ember-scrap' || shape === 'ash-scrap'
        ? Math.cos(t * 6.5) : 1;
      fxDrawMatter(c, shape, head.x, head.y, mainSize, rot, Math.min(1, p * 6) * 0.98, {
        flip, tint, seed, grow: 0.7 + 0.5 * Math.sin(Math.PI * p),
      });
      if (p >= 1) { anim.settle('arrive'); return false; }
      return true;
    },
    settle(how) {
      if (anim.settled) return;
      anim.settled = true;
      const cb = how === 'arrive' ? callbacks.onArrive : callbacks.onAbort;
      if (typeof cb === 'function') { try { cb(); } catch (_) {} }
    },
  };
  fxAnims.add(anim);
  fxStartLoop();
  return {
    cancel() {
      anim.settled = true;
      fxAnims.delete(anim);
      fxMaybeTeardown();
    },
  };
}

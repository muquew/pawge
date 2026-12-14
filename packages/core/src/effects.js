/**
 * Pawge Effects — 13 种效果原语执行层（引擎层）
 * 本体层只写 transform/filter：snapshot inline 原值、与原值复合、播完逐字恢复；
 * 外部改写时以外部最新值为准，只撤回我们写入的后缀。overlay 层为自有透明画布，
 * pointer-events:none、打印隐藏、粒子上限 300、rAF 驱动、页面隐藏暂停。
 * 呈现克制：少量柔粒子、低饱和色、小幅本体动作、平滑渐变（闪烁 ≤3 次/秒）。
 */

const FX_MAX_PARTICLES = 300;
let fxCanvas = null;
let fxCtx = null;
let fxRaf = 0;
let fxLastTs = 0;
const fxAnims = new Set();       // overlay 效果 + 投射
const fxBodyStates = new WeakMap(); // el -> 本体效果状态
const fxBodyEls = new Set();      // 正在播本体效果的元素（供大脑避让跳跃目标）

function fxClamp01(v) { return Math.max(0, Math.min(1, v)); }
function fxEase(t) { return t * t * (3 - 2 * t); } // smoothstep
function fxEnvelope(p) { return Math.sin(Math.PI * fxClamp01(p)); }
function fxSeeded(seed, i) {
  const x = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function fxEnsureCanvas() {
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
function fxStartLoop() {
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

function fxIsInteracting(el) {
  if (!el || !el.isConnected) return false;
  const ae = document.activeElement;
  if (ae && ae !== document.body && (ae === el || el.contains(ae))) return true;
  try { return el.matches(':hover') || el.matches(':active'); } catch (_) { return false; }
}
function fxHasFixedDescendant(el) {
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

function fxRestoreBody(el, state) {
  if (el.isConnected) {
    const strip = (prop, orig, written) => {
      const cur = el.style[prop] || '';
      if (cur === written) el.style[prop] = orig;
      else if (written && cur.endsWith(written.slice(orig ? orig.length : 0)) && orig !== cur) {
        // 外部已改写：只撤回我们追加的后缀，保留外部最新值
        const suffix = written.slice(orig ? orig.length : 0);
        if (suffix && cur.endsWith(suffix)) el.style[prop] = cur.slice(0, cur.length - suffix.length).trim();
      }
    };
    strip('transform', state.origTransform, state.writtenTransform);
    strip('filter', state.origFilter, state.writtenFilter);
    if (!state.origTransform && !state.origFilter && !el.style.transform && !el.style.filter) {
      el.removeAttribute('style');
    }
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

  let tx = 0; let ty = 0; let rot = 0; let scale = 1;
  let bright = 1; let sat = 1; let hue = 0; let contrast = 1;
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
      tx += Math.sin(t * Math.PI * 2 * 7) * 2.6 * pw * env;
      rot += Math.sin(t * Math.PI * 2 * 7 + 0.6) * 0.5 * pw * env;
    } else if (fx.kind === 'grow') {
      scale *= 1 + 0.032 * pw * env;
    } else if (fx.kind === 'attract' && fx.fromPt) {
      const r = el.getBoundingClientRect();
      const dx = fx.fromPt.x - (r.left + r.width / 2);
      const dy = fx.fromPt.y - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const pull = Math.min(11, d * 0.08) * pw * env;
      tx += (dx / d) * pull;
      ty += (dy / d) * pull * 0.6;
    } else if (fx.kind === 'glow') {
      bright *= 1 + 0.16 * pw * env;
      sat *= 1 + 0.1 * pw * env;
    } else if (fx.kind === 'freeze') {
      sat *= 1 - 0.42 * pw * env;
      bright *= 1 + 0.07 * pw * env;
      hue += -14 * pw * env;
    } else if (fx.kind === 'pixelate') {
      contrast *= 1 + 0.22 * pw * env;
      sat *= 1 - 0.3 * pw * env;
      bright *= 1 + 0.04 * pw * env;
    }
  }
  if (!alive && !state.fading) { fxRestoreBody(el, state); return; }
  const parts = [];
  if (Math.abs(tx) > 0.01 || Math.abs(ty) > 0.01) parts.push(`translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px)`);
  if (Math.abs(rot) > 0.01) parts.push(`rotate(${rot.toFixed(2)}deg)`);
  if (Math.abs(scale - 1) > 0.0005) parts.push(`scale(${scale.toFixed(4)})`);
  const suffix = parts.length ? ` ${parts.join(' ')}` : '';
  state.writtenTransform = state.origTransform ? state.origTransform + suffix : suffix.trim();
  el.style.transform = state.writtenTransform;
  const fparts = [];
  if (Math.abs(bright - 1) > 0.002) fparts.push(`brightness(${bright.toFixed(3)})`);
  if (Math.abs(sat - 1) > 0.002) fparts.push(`saturate(${sat.toFixed(3)})`);
  if (Math.abs(hue) > 0.2) fparts.push(`hue-rotate(${hue.toFixed(1)}deg)`);
  if (Math.abs(contrast - 1) > 0.002) fparts.push(`contrast(${contrast.toFixed(3)})`);
  const fsuffix = fparts.length ? ` ${fparts.join(' ')}` : '';
  state.writtenFilter = state.origFilter ? state.origFilter + fsuffix : fsuffix.trim();
  el.style.filter = state.writtenFilter;
}

/** 平台/元素当前是否有本体效果在播（大脑据此不选它作跳跃/攀爬目标） */
export function hasBodyEffect(el) {
  return Boolean(el && fxBodyEls.has(el));
}

/* ---------------- overlay 层绘制 ---------------- */

function fxDrawShape(c, shape, x, y, size, rot, alpha, color) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.globalAlpha = Math.max(0, Math.min(1, alpha));
  c.fillStyle = color;
  c.strokeStyle = color;
  if (shape === 'spark') {
    c.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const r = i % 2 === 0 ? size : size * 0.34;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath();
    c.fill();
  } else if (shape === 'petal' || shape === 'drop') {
    c.beginPath();
    c.ellipse(0, 0, size * 0.55, size, 0, 0, Math.PI * 2);
    c.fill();
  } else if (shape === 'shard') {
    c.beginPath();
    c.moveTo(0, -size);
    c.lineTo(size * 0.6, size * 0.7);
    c.lineTo(-size * 0.6, size * 0.7);
    c.closePath();
    c.fill();
  } else if (shape === 'ring') {
    c.lineWidth = Math.max(1, size * 0.28);
    c.beginPath();
    c.arc(0, 0, size, 0, Math.PI * 2);
    c.stroke();
  } else {
    c.beginPath();
    c.arc(0, 0, size * 0.7, 0, Math.PI * 2);
    c.fill();
  }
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
  const color = anim.color;
  const seed = anim.seed;
  const t = (now - anim.start) / 1000;

  if (anim.kind === 'burst') {
    const n = anim.particleCount;
    for (let i = 0; i < n; i += 1) {
      const a = fxSeeded(seed, i) * Math.PI * 2;
      const dist = (14 + fxSeeded(seed, i + 40) * 30) * pw * fxEase(p);
      const x = cx + Math.cos(a) * dist * 1.4;
      const y = cy + Math.sin(a) * dist * 0.7 - p * 16;
      fxDrawShape(c, anim.shape || 'dot', x, y, 2.4 + fxSeeded(seed, i + 80) * 2.2, a + p * 2, env * 0.75, color);
    }
  } else if (anim.kind === 'ripple') {
    for (let i = 0; i < 2; i += 1) {
      const rp = fxClamp01(p * 1.25 - i * 0.22);
      if (rp <= 0) continue;
      const rw = (Math.min(r.width, 340) / 2 + 8) * (0.35 + 0.75 * fxEase(rp)) * (0.7 + pw * 0.45);
      c.save();
      c.globalAlpha = (1 - rp) * 0.5 * fadeK;
      c.strokeStyle = color;
      c.lineWidth = 1.6;
      c.beginPath();
      c.ellipse(cx, r.bottom - 2, rw, Math.max(5, rw * 0.22), 0, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
  } else if (anim.kind === 'bloom') {
    const bx = cx;
    const by = r.top + Math.min(14, r.height * 0.3);
    const open = fxEase(fxClamp01(p * 1.6)) * (1 - fxClamp01((p - 0.75) / 0.25));
    for (let i = 0; i < 5; i += 1) {
      const a = -Math.PI / 2 + (i - 2) * 0.62 * open;
      const px = bx + Math.cos(a) * 11 * open * (0.6 + pw * 0.5);
      const py = by + Math.sin(a) * 11 * open * (0.6 + pw * 0.5);
      fxDrawShape(c, 'petal', px, py, 5.5 * open + 0.1, a + Math.PI / 2, env * 0.8, i % 2 ? '#E8B4A6' : color);
    }
    fxDrawShape(c, 'dot', bx, by, 3.2 * open + 0.1, 0, env * 0.9, '#E0C078');
  } else if (anim.kind === 'burn') {
    const n = anim.particleCount;
    const span = Math.min(r.width * 0.8, 260);
    for (let i = 0; i < n; i += 1) {
      const fx0 = cx - span / 2 + (n === 1 ? span / 2 : (i / (n - 1)) * span) + (fxSeeded(seed, i) - 0.5) * 12;
      const rise = ((t * 0.55 + fxSeeded(seed, i + 30)) % 1);
      const y = r.bottom - 4 - rise * (26 + pw * 22);
      const flick = 0.75 + 0.25 * Math.sin(t * Math.PI * 2 * 1.8 + i * 1.7); // ≤2Hz 平滑
      fxDrawShape(c, 'petal', fx0 + Math.sin(t * 3 + i) * 2, y, (3.4 - rise * 1.6) * flick, 0, env * (1 - rise) * 0.65, i % 3 ? color : '#E8B4A6');
    }
  } else if (anim.kind === 'shock') {
    const pulse = 0.55 + 0.45 * Math.sin(t * Math.PI * 2 * 2.2); // ≤3Hz
    for (let s = 0; s < 2; s += 1) {
      const y0 = r.top + 6 + s * Math.min(20, r.height * 0.4);
      const span = Math.min(r.width * 0.85, 300);
      c.save();
      c.globalAlpha = env * pulse * 0.75;
      c.strokeStyle = color;
      c.lineWidth = 1.5;
      c.lineJoin = 'round';
      c.beginPath();
      const segs = 6;
      for (let i = 0; i <= segs; i += 1) {
        const x = cx - span / 2 + (i / segs) * span;
        const y = y0 + (i % 2 ? -1 : 1) * (3 + fxSeeded(seed, s * 20 + i) * 5) * pw;
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.stroke();
      c.restore();
    }
  } else if (anim.kind === 'shadow-stretch') {
    const stretch = fxEase(p) * (0.5 + pw * 0.8);
    c.save();
    c.globalAlpha = env * 0.28;
    c.fillStyle = '#3C3633';
    c.beginPath();
    c.ellipse(cx + Math.min(r.width, 320) * 0.22 * stretch, r.bottom + 3,
      Math.min(r.width, 340) * (0.42 + 0.3 * stretch), 7 + pw * 4, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  } else if (anim.kind === 'sparkle') {
    const n = anim.particleCount;
    for (let i = 0; i < n; i += 1) {
      const x = r.left + fxSeeded(seed, i) * r.width;
      const y = r.top + fxSeeded(seed, i + 50) * Math.min(r.height, 90);
      const tw = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 1.4 + i * 2.1); // ≤3Hz
      fxDrawShape(c, 'spark', x, y - p * 8, 3 + tw * 3.4 * pw, i, env * (0.35 + tw * 0.55), color);
    }
  }
  return true;
}

function fxStep(now) {
  for (const el of [...fxBodyEls]) {
    const state = fxBodyStates.get(el);
    if (state) fxStepBody(el, state, now);
    else fxBodyEls.delete(el);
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

const FX_OVERLAY_COUNT = { burst: 12, burn: 8, sparkle: 7, bloom: 6, shock: 4, ripple: 2, 'shadow-stretch': 1 };

/**
 * 应用一组 EffectDef。opts: { skillEffects: 'real'|'visual'|'off', bodyExempt, color, shape, fromPt }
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

  for (const fx of effects) {
    if (!fx || !FX_LAYER[fx.kind]) continue;
    const layer = FX_LAYER[fx.kind];
    const start = now + (fx.delayMs || 0);
    const durationMs = Math.max(120, fx.durationMs || 800);
    if (layer === 'body') {
      if (!fxBodyDegraded(el, fx, normOpts)) {
        bodyFx.push({ kind: fx.kind, power: fx.power, start, durationMs, fromPt: opts.fromPt || null });
      }
    } else {
      const count = Math.min(FX_OVERLAY_COUNT[fx.kind] || 6, Math.max(0, FX_MAX_PARTICLES - fxParticleCount()));
      if (count <= 0 && fx.kind !== 'ripple' && fx.kind !== 'shadow-stretch') continue;
      fxEnsureCanvas();
      const anim = {
        kind: fx.kind, el, start, durationMs, power: fx.power,
        color: fx.color || opts.color || '#C49A8A',
        shape: fx.shape || opts.shape || 'dot',
        seed: Math.random() * 1000,
        particleCount: Math.max(1, count),
        fading: 0,
        draw(c, tNow) { return fxDrawOverlay(c, anim, tNow); },
      };
      fxAnims.add(anim);
      handles.push(anim);
    }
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
 * 粒子投射：自 fromPt 沿弧线飞向目标中心，400–700ms 按距离缩放；
 * 目标滚出视口/被移除则消散并调 onAbort（不进冷却由调用方处理）。
 */
export function project(fromPt, toEl, particle = {}, callbacks = {}) {
  const noop = { cancel() {} };
  if (!fromPt || !toEl || toEl.nodeType !== 1) return noop;
  fxEnsureCanvas();
  const r0 = toEl.getBoundingClientRect();
  const dist = Math.hypot(r0.left + r0.width / 2 - fromPt.x, r0.top + r0.height / 2 - fromPt.y);
  const durationMs = Math.max(400, Math.min(700, 380 + dist * 0.45));
  const count = Math.max(1, Math.min(particle.count || 7, 14, FX_MAX_PARTICLES - fxParticleCount()));
  const anim = {
    kind: 'projectile', el: toEl, start: performance.now(), durationMs,
    particleCount: count, fading: 0, settled: false,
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
      const lift = Math.min(90, 34 + dist * 0.16);
      for (let i = 0; i < count; i += 1) {
        const lag = i * 0.045;
        const lp = fxClamp01((p - lag) / (1 - lag || 1));
        if (lp <= 0) continue;
        const e = fxEase(lp);
        const mx = (fromPt.x + tx) / 2;
        const my = Math.min(fromPt.y, ty) - lift;
        const x = (1 - e) * (1 - e) * fromPt.x + 2 * (1 - e) * e * mx + e * e * tx;
        const y = (1 - e) * (1 - e) * fromPt.y + 2 * (1 - e) * e * my + e * e * ty;
        const wob = Math.sin(lp * Math.PI * 3 + i * 1.9) * 5 * (1 - lp);
        const alpha = (i === 0 ? 0.95 : 0.55 * (1 - i / count)) * Math.min(1, lp * 6);
        fxDrawShape(c, particle.shape || 'dot', x + wob, y + wob * 0.4,
          (i === 0 ? 4.6 : 3.2 - i * 0.14), lp * 4 + i, alpha, particle.color || '#C49A8A');
      }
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

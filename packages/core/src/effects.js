/**
 * Pawge Core 技能效果执行器（投射粒子 + 分级本体层/Overlay 层 + 降级/恢复护栏）
 * 严格零 DOM 破坏、不改布局属性；卸载与中止零残留。
 */

const FX_AREA_FILTER_LIMIT = 260000;
const FX_MAX_PARTICLES = 300;
const OVERLAY_KINDS = new Set(['burst', 'ripple', 'bloom', 'burn', 'shock', 'shadow-stretch', 'sparkle']);
const BODY_TRANSFORM_KINDS = new Set(['shake', 'grow', 'attract']);
const BODY_FILTER_KINDS = new Set(['glow', 'freeze', 'pixelate']);

const fxState = {
  host: null,
  canvas: null,
  ctx: null,
  styleEl: null,
  raf: 0,
  hidden: false,
  visBound: false,
  projectiles: [],
  overlays: [],
  particles: [],
};

function clampFx(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function ensureOverlayLayer() {
  if (typeof document === 'undefined' || !document.body) return null;
  if (!fxState.styleEl) {
    const st = document.createElement('style');
    st.setAttribute('data-pawge-fx-style', '1');
    st.textContent = '.pawge-fx-layer{position:fixed;inset:0;pointer-events:none;z-index:998}@media print{.pawge-fx-layer{display:none!important}}';
    document.head?.appendChild(st);
    fxState.styleEl = st;
  }
  if (!fxState.host || !fxState.host.isConnected) {
    const host = document.createElement('div');
    host.className = 'pawge-fx-layer';
    host.setAttribute('data-pawge-ignore', 'true');
    const cv = document.createElement('canvas');
    cv.style.cssText = 'width:100%;height:100%;display:block;pointer-events:none;';
    host.appendChild(cv);
    document.body.appendChild(host);
    fxState.host = host;
    fxState.canvas = cv;
    fxState.ctx = cv.getContext('2d');
  }
  if (!fxState.visBound) {
    fxState.visBound = true;
    document.addEventListener('visibilitychange', () => {
      fxState.hidden = Boolean(document.hidden);
      if (!fxState.hidden && (fxState.projectiles.length || fxState.overlays.length || fxState.particles.length) && !fxState.raf) {
        scheduleFxFrame();
      }
    });
  }
  return fxState.ctx;
}

function maybeTeardownOverlay() {
  if (fxState.projectiles.length || fxState.overlays.length || fxState.particles.length) return;
  if (fxState.raf) {
    cancelAnimationFrame(fxState.raf);
    fxState.raf = 0;
  }
  if (fxState.ctx && fxState.canvas) {
    fxState.ctx.clearRect(0, 0, fxState.canvas.width, fxState.canvas.height);
  }
  if (fxState.host && fxState.host.isConnected) {
    fxState.host.remove();
  }
  fxState.host = null;
  fxState.canvas = null;
  fxState.ctx = null;
}

function spawnParticle(p) {
  if (fxState.particles.length >= FX_MAX_PARTICLES) {
    fxState.particles.shift();
  }
  fxState.particles.push(p);
}

function spawnOverlayBurst(ov, rect) {
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const count = Math.min(24, Math.max(8, Math.round(14 * ov.power)));
  if (ov.kind === 'burst') {
    const colors = ['#fde047', '#fb923c', '#f472b6', '#38bdf8', '#a7f3d0'];
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const spd = 45 + Math.random() * 95 * ov.power;
      spawnParticle({
        kind: 'burst',
        x: cx + (Math.random() - 0.5) * rect.width * 0.35,
        y: cy + (Math.random() - 0.5) * rect.height * 0.35,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 20,
        r: 2.5 + Math.random() * 2.5,
        color: colors[i % colors.length],
        life: 0,
        dur: ov.durationMs * (0.65 + Math.random() * 0.35),
      });
    }
  } else if (ov.kind === 'burn') {
    for (let i = 0; i < count; i++) {
      spawnParticle({
        kind: 'burn',
        x: rect.left + Math.random() * rect.width,
        y: rect.top + Math.random() * Math.min(rect.height * 0.45, 28),
        vx: (Math.random() - 0.5) * 26,
        vy: -(38 + Math.random() * 55 * ov.power),
        r: 3 + Math.random() * 3.5,
        color: i % 2 === 0 ? '#fb923c' : '#fde047',
        life: 0,
        dur: ov.durationMs * (0.6 + Math.random() * 0.4),
      });
    }
  } else if (ov.kind === 'bloom') {
    const petals = Math.min(16, Math.max(6, Math.round(10 * ov.power)));
    for (let i = 0; i < petals; i++) {
      const ang = (Math.PI * 2 * i) / petals;
      spawnParticle({
        kind: 'bloom',
        x: rect.left + (0.15 + Math.random() * 0.7) * rect.width,
        y: rect.top + (0.15 + Math.random() * 0.7) * rect.height,
        vx: Math.cos(ang) * 18,
        vy: Math.sin(ang) * 18 - 10,
        r: 4 + Math.random() * 3,
        color: i % 2 === 0 ? '#f9a8d4' : '#86efac',
        life: 0,
        dur: ov.durationMs * 0.9,
      });
    }
  } else if (ov.kind === 'sparkle') {
    const n = Math.min(14, Math.max(5, Math.round(9 * ov.power)));
    for (let i = 0; i < n; i++) {
      spawnParticle({
        kind: 'sparkle',
        x: rect.left + Math.random() * rect.width,
        y: rect.top + Math.random() * rect.height,
        vx: (Math.random() - 0.5) * 10,
        vy: -12 - Math.random() * 14,
        r: 4 + Math.random() * 3.5,
        color: i % 2 === 0 ? '#fef08a' : '#bae6fd',
        phase: Math.random() * Math.PI * 2,
        life: 0,
        dur: ov.durationMs,
      });
    }
  }
}

let lastFxTs = 0;
function scheduleFxFrame() {
  if (fxState.raf || fxState.hidden) return;
  lastFxTs = performance.now();
  const tick = (now) => {
    fxState.raf = 0;
    if (fxState.hidden) return;
    const dtMs = Math.min(50, Math.max(8, now - lastFxTs));
    const dt = dtMs / 1000;
    lastFxTs = now;

    const ctx = ensureOverlayLayer();
    const cv = fxState.canvas;
    if (!ctx || !cv) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 820;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const tw = Math.round(vw * dpr);
    const th = Math.round(vh * dpr);
    if (cv.width !== tw || cv.height !== th) {
      cv.width = tw;
      cv.height = th;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    // 1. 投射粒子弧线飞行
    for (let i = fxState.projectiles.length - 1; i >= 0; i--) {
      const pr = fxState.projectiles[i];
      if (!pr.el || !pr.el.isConnected) {
        fxState.projectiles.splice(i, 1);
        pr.onAbort?.();
        continue;
      }
      const r = pr.el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) {
        fxState.projectiles.splice(i, 1);
        pr.onAbort?.();
        continue;
      }
      pr.elapsed += dtMs;
      const u = clampFx(pr.elapsed / pr.durationMs, 0, 1);
      const tx = r.left + r.width * 0.5;
      const ty = r.top + r.height * 0.5;
      const ctrlX = (pr.fromX + tx) * 0.5;
      const ctrlY = Math.min(pr.fromY, ty) - Math.min(110, Math.max(36, Math.hypot(tx - pr.fromX, ty - pr.fromY) * 0.28));
      const omt = 1 - u;
      const x = omt * omt * pr.fromX + 2 * omt * u * ctrlX + u * u * tx;
      const y = omt * omt * pr.fromY + 2 * omt * u * ctrlY + u * u * ty;

      spawnParticle({
        kind: 'burst',
        x: x + (Math.random() - 0.5) * 5,
        y: y + (Math.random() - 0.5) * 5,
        vx: (Math.random() - 0.5) * 18,
        vy: (Math.random() - 0.5) * 18,
        r: 2.2,
        color: pr.color,
        life: 0,
        dur: 240,
      });

      ctx.save();
      ctx.fillStyle = pr.color;
      ctx.shadowColor = pr.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(x, y, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (u >= 1) {
        fxState.projectiles.splice(i, 1);
        pr.onArrive?.();
      }
    }

    // 2. 锚定目标 rect 的 overlay 持续型效果（ripple / shock / shadow-stretch / sparkle 触发）
    for (let i = fxState.overlays.length - 1; i >= 0; i--) {
      const ov = fxState.overlays[i];
      if (!ov.el || !ov.el.isConnected) {
        fxState.overlays.splice(i, 1);
        continue;
      }
      ov.elapsed += dtMs;
      if (ov.elapsed < ov.delayMs) continue;
      const activeMs = ov.elapsed - ov.delayMs;
      if (activeMs >= ov.durationMs) {
        fxState.overlays.splice(i, 1);
        continue;
      }
      const r = ov.el.getBoundingClientRect();
      if (!ov.spawned) {
        ov.spawned = true;
        spawnOverlayBurst(ov, r);
      }
      const u = clampFx(activeMs / ov.durationMs, 0, 1);
      const fade = ov.cancelling ? Math.max(0, 1 - u * 3) : Math.sin(u * Math.PI);

      if (ov.kind === 'ripple') {
        const cx = r.left + r.width * 0.5;
        const cy = r.top + r.height * 0.5;
        const maxR = Math.max(r.width, r.height) * (0.55 + 0.35 * ov.power);
        ctx.save();
        ctx.strokeStyle = `rgba(56, 189, 248, ${(0.65 * (1 - u) * fade).toFixed(3)})`;
        ctx.lineWidth = 2.5;
        for (let k = 0; k < 2; k++) {
          const ku = (u + k * 0.28) % 1;
          ctx.beginPath();
          ctx.ellipse(cx, cy, Math.max(8, ku * maxR), Math.max(6, ku * maxR * 0.72), 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      } else if (ov.kind === 'shock') {
        // 防光敏：平滑脉动 <= 2.5Hz（不做高频率硬闪烁）
        const wave = 0.45 + 0.55 * Math.abs(Math.sin(u * Math.PI * 2.2));
        ctx.save();
        ctx.strokeStyle = `rgba(250, 204, 21, ${(0.8 * fade * wave).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        const segs = 6;
        for (let s = 0; s <= segs; s++) {
          const px = r.left + (r.width * s) / segs;
          const py = r.top + ((s % 2 === 0 ? -1 : 1) * 5 * ov.power * wave);
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      } else if (ov.kind === 'shadow-stretch') {
        const ext = 26 * ov.power * Math.sin(u * Math.PI);
        ctx.save();
        ctx.fillStyle = `rgba(15, 23, 42, ${(0.34 * fade).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(
          r.left + r.width * 0.5 + ext * 0.4,
          r.bottom + 4,
          r.width * 0.52 + ext,
          10 + ext * 0.25,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.restore();
      }
    }

    // 3. 粒子池推进
    for (let i = fxState.particles.length - 1; i >= 0; i--) {
      const p = fxState.particles[i];
      p.life += dtMs;
      if (p.life >= p.dur) {
        fxState.particles.splice(i, 1);
        continue;
      }
      const u = p.life / p.dur;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'burst') p.vy += 90 * dt;
      // sparkle 闪烁 <= 2.5Hz（WCAG 2.3.1）
      const twinkle = p.kind === 'sparkle'
        ? 0.35 + 0.65 * (0.5 + 0.5 * Math.sin((p.life / 1000) * Math.PI * 4.4 + (p.phase || 0)))
        : 1 - u;

      ctx.save();
      ctx.globalAlpha = clampFx(twinkle, 0, 1);
      ctx.fillStyle = p.color;
      if (p.kind === 'sparkle') {
        ctx.translate(p.x, p.y);
        ctx.beginPath();
        const s = p.r;
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.32, -s * 0.32);
        ctx.lineTo(s, 0);
        ctx.lineTo(s * 0.32, s * 0.32);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.32, s * 0.32);
        ctx.lineTo(-s, 0);
        ctx.lineTo(-s * 0.32, -s * 0.32);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.8, p.r * (p.kind === 'bloom' ? 0.8 + u * 0.6 : 1 - u * 0.45)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (fxState.projectiles.length || fxState.overlays.length || fxState.particles.length) {
      scheduleFxFrame();
    } else {
      maybeTeardownOverlay();
    }
  };
  fxState.raf = requestAnimationFrame(tick);
}

function hasFixedDescendant(el) {
  if (!el || !el.querySelectorAll) return false;
  const nodes = el.querySelectorAll('*');
  const limit = Math.min(nodes.length, 80);
  for (let i = 0; i < limit; i++) {
    if (window.getComputedStyle(nodes[i]).position === 'fixed') return true;
  }
  return false;
}

function isInteractingEl(el) {
  if (!el || !el.isConnected) return false;
  const active = document.activeElement;
  if (active && (active === el || (el.contains && el.contains(active)))) return true;
  if (typeof el.matches === 'function') {
    try {
      if (el.matches(':hover, :active, :focus-within')) return true;
    } catch (_) {}
  }
  return false;
}

function isExemptTarget(el, bodyExempt) {
  if (!bodyExempt) return false;
  if (typeof bodyExempt[Symbol.iterator] === 'function') {
    for (const item of bodyExempt) {
      const targetEl = item?.el || item;
      if (targetEl === el) return true;
    }
  }
  return false;
}

function composeCss(base, delta) {
  if (!delta) return base || '';
  return base ? `${base} ${delta}` : delta;
}

function restoreStyleProp(el, prop, origRaw, origSer, lastWritten, lastDeltaSer) {
  if (!el || !el.isConnected) return;
  const current = el.style[prop] || '';
  if (lastWritten !== null && current !== lastWritten) {
    // 外部改写过 inline style：保留外部最新值，仅剥离我们写入的部分
    if (lastDeltaSer && current.includes(lastDeltaSer)) {
      el.style[prop] = current.replace(lastDeltaSer, '').replace(/\s+/g, ' ').trim();
    } else if (!origSer && lastWritten && current.includes(lastWritten)) {
      el.style[prop] = current.replace(lastWritten, '').replace(/\s+/g, ' ').trim();
    }
  } else {
    el.style[prop] = origRaw;
  }
  if (el.getAttribute('style') === '') {
    el.removeAttribute('style');
  }
}

export function project(fromPt, toEl, particle = {}, callbacks = {}) {
  const { onArrive, onAbort } = callbacks;
  if (!toEl || !toEl.isConnected || !fromPt) {
    onAbort?.();
    return { cancel() {} };
  }
  const rect = toEl.getBoundingClientRect();
  const tx = rect.left + rect.width * 0.5;
  const ty = rect.top + rect.height * 0.5;
  const dist = Math.hypot(tx - fromPt.x, ty - fromPt.y);
  const durationMs = clampFx(Math.round(280 + dist * 0.55), 400, 700);
  const entry = {
    el: toEl,
    fromX: fromPt.x,
    fromY: fromPt.y,
    elapsed: 0,
    durationMs,
    color: particle?.color || '#fb923c',
    onArrive,
    onAbort,
  };
  ensureOverlayLayer();
  fxState.projectiles.push(entry);
  scheduleFxFrame();
  return {
    cancel() {
      const idx = fxState.projectiles.indexOf(entry);
      if (idx !== -1) fxState.projectiles.splice(idx, 1);
      maybeTeardownOverlay();
    },
  };
}

export function applyEffects(el, effects = [], opts = {}) {
  const mode = opts.skillEffects || 'real';
  if (mode === 'off' || !el || !el.isConnected || !effects.length) {
    return { cancel() {} };
  }

  const reduced = Boolean(opts.reducedMotion);
  const overlayEffs = [];
  const bodyEffs = [];
  for (const ef of effects) {
    if (!ef) continue;
    if (OVERLAY_KINDS.has(ef.kind) || ef.layer === 'overlay') {
      overlayEffs.push(ef);
    } else if (BODY_TRANSFORM_KINDS.has(ef.kind) || BODY_FILTER_KINDS.has(ef.kind)) {
      bodyEffs.push(ef);
    }
  }

  let cancelled = false;
  const activeOverlays = [];
  const startOverlay = (ovDef) => {
    ensureOverlayLayer();
    const ov = {
      el,
      kind: ovDef.kind,
      power: ovDef.power ?? 0.7,
      durationMs: ovDef.durationMs ?? 760,
      delayMs: ovDef.delayMs ?? 0,
      elapsed: 0,
      spawned: false,
      cancelling: false,
    };
    activeOverlays.push(ov);
    fxState.overlays.push(ov);
    scheduleFxFrame();
  };

  for (const ovDef of overlayEffs) {
    startOverlay(ovDef);
  }

  // 判断本体层是否全部或部分降级
  const rect = el.getBoundingClientRect();
  const area = rect.width * rect.height;
  const skipAllBody =
    mode === 'visual' ||
    !bodyEffs.length ||
    isExemptTarget(el, opts.bodyExempt) ||
    isInteractingEl(el) ||
    hasFixedDescendant(el) ||
    Boolean(el.getAnimations && el.getAnimations().some((a) => a.playState === 'running'));
  const skipFilter = area > FX_AREA_FILTER_LIMIT;

  let bodyRaf = 0;
  let unbindInteract = () => {};
  let restored = false;

  const activeBodyEffs = skipAllBody
    ? []
    : bodyEffs.filter((ef) => {
        if (reduced && BODY_TRANSFORM_KINDS.has(ef.kind)) return false;
        if (skipFilter && BODY_FILTER_KINDS.has(ef.kind)) return false;
        return true;
      });

  // 如果本体层全部降级且没有 overlay 效果，补一个轻量涟漪保持可见反馈
  if (!overlayEffs.length && activeBodyEffs.length === 0 && mode !== 'off') {
    startOverlay({ kind: 'ripple', power: 0.55, durationMs: 680, delayMs: 0 });
  }

  let restoreFn = () => {};
  if (activeBodyEffs.length) {
    const sample1 = window.getComputedStyle(el).transform;
    const origTransform = el.style.transform || '';
    const origFilter = el.style.filter || '';
    let lastWrittenT = null;
    let lastWrittenF = null;
    let lastDeltaTSer = '';
    let lastDeltaFSer = '';
    let checkedExternalAnim = false;
    let t0 = 0;
    const maxEnd = activeBodyEffs.reduce((acc, e) => Math.max(acc, (e.delayMs || 0) + (e.durationMs || 720)), 0);

    el.setAttribute('data-pawge-fx-active', '1');

    restoreFn = () => {
      if (restored) return;
      restored = true;
      if (bodyRaf) {
        cancelAnimationFrame(bodyRaf);
        bodyRaf = 0;
      }
      unbindInteract();
      if (lastWrittenT !== null) restoreStyleProp(el, 'transform', origTransform, origTransform, lastWrittenT, lastDeltaTSer);
      if (lastWrittenF !== null) restoreStyleProp(el, 'filter', origFilter, origFilter, lastWrittenF, lastDeltaFSer);
      // 延迟一帧移除自扰保护标记，确保最后一次 inline style 恢复本身也不触发 perception 重扫
      queueMicrotask(() => {
        if (el.isConnected) el.removeAttribute('data-pawge-fx-active');
      });
    };

    const onUserTouch = () => cancelAll();
    const evOpts = { passive: true, capture: true };
    el.addEventListener('focus', onUserTouch, evOpts);
    el.addEventListener('focusin', onUserTouch, evOpts);
    el.addEventListener('pointerenter', onUserTouch, evOpts);
    el.addEventListener('pointerdown', onUserTouch, evOpts);
    unbindInteract = () => {
      el.removeEventListener('focus', onUserTouch, evOpts);
      el.removeEventListener('focusin', onUserTouch, evOpts);
      el.removeEventListener('pointerenter', onUserTouch, evOpts);
      el.removeEventListener('pointerdown', onUserTouch, evOpts);
    };

    const petPt = opts.petPt || null;
    const stepBody = (now) => {
      if (!t0) t0 = now;
      if (cancelled || restored || !el.isConnected) {
        restoreFn();
        return;
      }
      if (!checkedExternalAnim) {
        checkedExternalAnim = true;
        if (lastWrittenT === null && window.getComputedStyle(el).transform !== sample1) {
          // 采样两次发现外部动画正在驱动 transform -> 立刻降级为只走 overlay
          restoreFn();
          if (!overlayEffs.length) startOverlay({ kind: 'ripple', power: 0.6, durationMs: 680, delayMs: 0 });
          return;
        }
      }
      if (isInteractingEl(el)) {
        cancelAll();
        return;
      }

      const elapsed = now - t0;
      if (elapsed >= maxEnd) {
        restoreFn();
        return;
      }

      const tParts = [];
      const fParts = [];
      for (const ef of activeBodyEffs) {
        const d = elapsed - (ef.delayMs || 0);
        if (d < 0 || d > ef.durationMs) continue;
        const u = clampFx(d / ef.durationMs, 0, 1);
        const env = Math.sin(u * Math.PI);
        const p = ef.power ?? 0.7;

        if (ef.kind === 'shake') {
          const dx = Math.sin(u * Math.PI * 5) * 6.5 * p * (1 - u * 0.45);
          const rot = Math.sin(u * Math.PI * 5) * 1.6 * p * (1 - u * 0.45);
          tParts.push(`translate3d(${dx.toFixed(2)}px,0,0) rotate(${rot.toFixed(2)}deg)`);
        } else if (ef.kind === 'grow') {
          const sc = 1 + 0.048 * p * env;
          tParts.push(`scale(${sc.toFixed(4)})`);
        } else if (ef.kind === 'attract' && petPt) {
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width * 0.5;
          const cy = r.top + r.height * 0.5;
          const dist = Math.max(1, Math.hypot(petPt.x - cx, petPt.y - cy));
          const pull = Math.min(12, 9 * p) * env;
          tParts.push(`translate3d(${(((petPt.x - cx) / dist) * pull).toFixed(2)}px,${(((petPt.y - cy) / dist) * pull).toFixed(2)}px,0)`);
        } else if (ef.kind === 'glow') {
          // 防光敏平滑渐变辉光 <= 2.5Hz
          const br = 1 + 0.24 * p * env;
          const sat = 1 + 0.18 * p * env;
          fParts.push(`brightness(${br.toFixed(3)}) saturate(${sat.toFixed(3)})`);
        } else if (ef.kind === 'freeze') {
          const sat = Math.max(0.25, 1 - 0.52 * p * env);
          const hue = -22 * p * env;
          fParts.push(`saturate(${sat.toFixed(3)}) hue-rotate(${hue.toFixed(1)}deg)`);
        } else if (ef.kind === 'pixelate') {
          const ctr = 1 + 0.42 * p * env;
          const sat = 1 + 0.35 * p * env;
          fParts.push(`contrast(${ctr.toFixed(3)}) saturate(${sat.toFixed(3)})`);
        }
      }

      const dT = tParts.join(' ');
      const dF = fParts.join(' ');
      el.style.transform = composeCss(origTransform, dT);
      el.style.filter = composeCss(origFilter, dF);
      // 读回浏览器规范化后的 CSSOM 字符串，防止 0 vs 0px 序列化差异误判外部修改
      lastWrittenT = el.style.transform || '';
      lastWrittenF = el.style.filter || '';
      lastDeltaTSer = origTransform && lastWrittenT.startsWith(origTransform) ? lastWrittenT.slice(origTransform.length).trim() : lastWrittenT;
      lastDeltaFSer = origFilter && lastWrittenF.startsWith(origFilter) ? lastWrittenF.slice(origFilter.length).trim() : lastWrittenF;
      bodyRaf = requestAnimationFrame(stepBody);
    };
    bodyRaf = requestAnimationFrame(stepBody);
  }

  function cancelAll() {
    if (cancelled) return;
    cancelled = true;
    restoreFn();
    for (const ov of activeOverlays) {
      ov.cancelling = true;
      ov.durationMs = Math.min(ov.durationMs, ov.elapsed + 180);
    }
    maybeTeardownOverlay();
  }

  return { cancel: cancelAll };
}

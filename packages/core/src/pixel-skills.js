/**
 * Pawge Pixel Skills Performer — 像素变色龙 6 项专属技能演出器（脱离 renderer-pixel，由统一 Brain 编排）
 * 包含：舌弹抓取 / 变色伪装秀 / 尾巴卷握荡 / 眼塔搜索 / 叶伞遮阳 / 蜕皮闪鳞
 */
import { mixColor, rgbCss, sampleElementColor } from './color-sample.js';

const FALLBACK_STAMPS = {
  chip: ['0110', '1111', '1110', '0110'],
  drop: ['010', '111', '111', '010'],
};

const pxClamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pxEaseOut = (k) => 1 - Math.pow(1 - k, 3);
const pxHash2 = (x, y) => {
  let n = (x * 73856093) ^ (y * 19349663);
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) % 100;
};

export const PIXEL_SKILL_ALIASES = {
  'tongue-grab': 'grab',
  'camo-show': 'camo',
  'tail-wrap': 'tailwrap',
  'turret-search': 'search',
  'leaf-shade': 'shade',
  'skin-shed': 'shed',
  grab: 'grab',
  camo: 'camo',
  tailwrap: 'tailwrap',
  search: 'search',
  shade: 'shade',
  shed: 'shed',
};

export class PixelSkillPerformer {
  constructor({ actor, walker, perception, bubble }) {
    this.actor = actor;
    this.walker = walker;
    this.perception = perception;
    this.bubble = bubble;
    this._activeTouches = new Set();
    this._active = null;
    this._raf = 0;
    this._lastNow = 0;
  }

  _canTouchHostEl(el, fxMode, reduced) {
    if (fxMode !== 'real' || reduced || !el || !el.isConnected) return false;
    const ae = typeof document !== 'undefined' ? document.activeElement : null;
    if (ae && ae !== document.body && (ae === el || el.contains(ae))) return false;
    try { if (el.matches(':hover, :active')) return false; } catch (_) {}
    if (el.closest('form, [data-pawge-zone], [data-pawge-ignore]')) return false;
    if (el.querySelector && el.querySelector('input, textarea, select, [data-pawge-zone]')) return false;
    return true;
  }

  _touchHostStyle(el, prop, value, transitionCss, restoreDelayMs, fxMode, reduced) {
    if (!this._canTouchHostEl(el, fxMode, reduced)) return null;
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
      this._activeTouches.delete(entry);
      if (!el.isConnected) return;
      el.style[prop] = origProp;
      transTimer = setTimeout(() => {
        if (!el.isConnected) return;
        el.style.transition = origTrans;
        if (el.style.length === 0) el.removeAttribute('style');
      }, 260);
    };
    const entry = { restore };
    this._activeTouches.add(entry);
    el.style.transition = transitionCss;
    el.style[prop] = value;
    if (restoreDelayMs > 0) timer = setTimeout(restore, restoreDelayMs);
    return entry;
  }

  restoreAllTouches() {
    for (const t of [...this._activeTouches]) t.restore();
  }

  cancel() {
    if (this._raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._raf);
    this._raf = 0;
    this.restoreAllTouches();
    if (this._active) {
      if (this._active.tugTouch) this._active.tugTouch.restore();
      this._active = null;
    }
    this.actor.setCastVisual(null);
  }

  _makeShedSprites() {
    const src = this.actor.renderer?.sprite;
    const gw = this.actor.metrics?.gw || 88;
    const gh = this.actor.metrics?.gh || 56;
    if (!src || typeof document === 'undefined') return { shedCanvas: null, shedOutline: null };
    const shedCanvas = document.createElement('canvas');
    shedCanvas.width = gw;
    shedCanvas.height = gh;
    const sg2 = shedCanvas.getContext('2d');
    sg2.drawImage(src, 0, 0);
    sg2.globalCompositeOperation = 'source-atop';
    sg2.fillStyle = 'rgba(232,245,238,0.82)';
    sg2.fillRect(0, 0, gw, gh);

    const shedOutline = document.createElement('canvas');
    shedOutline.width = gw;
    shedOutline.height = gh;
    const og = shedOutline.getContext('2d');
    og.drawImage(src, 0, 0);
    og.globalCompositeOperation = 'source-atop';
    og.fillStyle = 'rgba(38,50,56,0.42)';
    og.fillRect(0, 0, gw, gh);
    return { shedCanvas, shedOutline };
  }

  _visiblePlats() {
    const sx = typeof window !== 'undefined' ? (window.scrollX || 0) : 0;
    const sy = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 820) : 820;
    const all = this.walker._platforms();
    const vis = all.filter((p) => p.y + p.h > sy && p.y < sy + vh);
    return vis.length ? vis : all;
  }

  /**
   * 对 PixelSkill 进行本地释放。返回值：{ started, needTravelPlat?, finish() }
   */
  cast(skill, cand, opts = {}) {
    const verb = PIXEL_SKILL_ALIASES[skill.verb || skill.id] || 'camo';
    const fxMode = opts.fxMode || 'real';
    const reduced = Boolean(opts.reduced);
    const speechOn = opts.speech !== false;
    const lineText = opts.line || skill.id;
    const onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : null;
    const onSettle = typeof opts.onSettle === 'function' ? opts.onSettle : null;
    const onCancel = typeof opts.onCancel === 'function' ? opts.onCancel : null;

    this.cancel();

    const curPlat = this.walker._freshPlat(this.walker.anchorPlatform);
    const petH = this.actor.metrics?.h || 112;
    const anchorAnchor = () => ({
      x: this.walker.feetX - (window.scrollX || 0),
      y: this.walker.feetY - (window.scrollY || 0) - petH - 12,
    });
    if (speechOn && this.bubble) this.bubble.show(lineText, anchorAnchor(), 1650);

    if (fxMode === 'off' || reduced) {
      if (verb === 'camo') {
        const el = (cand && cand.el) || (curPlat && curPlat.el) || document.body;
        this.actor.setColorTarget(sampleElementColor(el, this.actor.naturalColor));
        if (reduced) this.actor.color = this.actor.colorTarget.slice();
      }
      this.actor.setPose('cast').setExpression(verb === 'camo' ? 'display' : 'happy');
      if (onSettle) onSettle(verb, cand?.plat || curPlat);
      const timer = setTimeout(() => {
        this.actor.setPose('stand');
        if (onComplete) onComplete(verb, cand?.plat || curPlat);
      }, 620);
      this._active = { id: verb, cancel: () => clearTimeout(timer) };
      return true;
    }

    const state = {
      id: verb,
      phase: verb,
      t: 0,
      target: cand?.plat || curPlat || null,
      fxMode,
      reduced,
      speechOn,
      getLocale: opts.getLocale || (() => 'zh-CN'),
    };

    if (verb === 'camo') {
      const targetEl = (cand && cand.el) || (curPlat && curPlat.el) || document.body;
      state.sampledRgb = sampleElementColor(targetEl, this.actor.naturalColor);
      this.actor.setColorTarget(state.sampledRgb);
      this.actor.setFlash(2600, 0.12).setExpression('display').setPose('cast');
      if (curPlat) {
        this.actor.addStain(this.walker.feetX, curPlat.y + 4, 48, rgbCss(this.actor.colorTarget), 0.34);
      }
      this.actor.spawnParticles(this.walker.feetX, this.walker.feetY - 22, 'bit', 10, 1.8, [rgbCss(this.actor.colorTarget), '#fff']);
    } else if (verb === 'shed') {
      const { shedCanvas, shedOutline } = this._makeShedSprites();
      state.shedCanvas = shedCanvas;
      state.shedOutline = shedOutline;
      this.actor.setExpression('happy').setPose('cast');
    } else if (verb === 'shade') {
      this.actor.setExpression('happy').setPose('cast');
    } else if (verb === 'tailwrap') {
      const plats = this._visiblePlats();
      const sx = window.scrollX || 0;
      const sy = window.scrollY || 0;
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 820;
      const corners = [];
      for (const q of plats) {
        const xs = [];
        if (q.climbLeft) xs.push(q.x + 10);
        if (q.climbRight) xs.push(q.x + q.w - 10);
        for (const cx of xs) {
          const d = Math.hypot(cx - this.walker.feetX, q.y - (this.walker.feetY - 78));
          if (d > 80 && d < 340 && q.y < this.walker.feetY + 60
            && cx > sx + 110 && cx < sx + vw - 110
            && q.y > sy + 64 && q.y < sy + vh - 60) {
            corners.push({ q, cx, cy: q.y + 8, d });
          }
        }
      }
      corners.sort((a, b) => (a.d + Math.abs(a.cx - (sx + vw / 2)) * 0.55) - (b.d + Math.abs(b.cx - (sx + vw / 2)) * 0.55));
      const pick = corners[0];
      if (!pick) {
        if (speechOn && this.bubble) this.bubble.show('…', anchorAnchor(), 700);
        return false;
      }
      this.walker.facing = pick.cx > this.walker.feetX ? 1 : -1;
      this.actor.setFacing(this.walker.facing).setExpression('focused').setPose('cast');
      state.phase = 'reach';
      state.target = pick.q;
      state.anchor = { x: pick.cx, y: pick.cy };
      state.fromX = this.walker.feetX;
      state.fromY = this.walker.feetY;
    } else if (verb === 'search') {
      const sx = window.scrollX || 0;
      const vw = window.innerWidth || 1280;
      const plats = this._visiblePlats().filter((p) => p.el.tagName !== 'BUTTON');
      const cands = plats.map((q) => {
        const side = (q.x + q.w / 2) >= this.walker.feetX ? 1 : -1;
        const pad = Math.min(40, Math.max(8, q.w * 0.25));
        const tx = pxClamp(this.walker.feetX + side * 400, q.x + pad, q.x + q.w - pad);
        const ty = q.y + Math.min(40, q.h / 2);
        return { q, tx, ty, d: Math.hypot(tx - (this.walker.feetX + side * 46), ty - (this.walker.feetY - 64)) };
      }).filter((c) => c.tx > sx + 44 && c.tx < sx + vw - 44);
      const far = cands.filter((c) => c.d > 240 && c.d < 680)
        .sort((a, b) => (Math.abs(a.d - 410) + (curPlat && a.q.el === curPlat.el ? 160 : 0))
          - (Math.abs(b.d - 410) + (curPlat && b.q.el === curPlat.el ? 160 : 0)));
      const pick = far[0] || cands.sort((a, b) => b.d - a.d)[0];
      if (!pick) return false;
      this.walker.facing = pick.tx > this.walker.feetX ? 1 : -1;
      this.actor.setFacing(this.walker.facing).setExpression('focused').setPose('cast');
      state.phase = 'search';
      state.target = pick.q;
      state.tx = pick.tx;
      state.ty = pick.ty;
    } else {
      // grab
      const sx = window.scrollX || 0;
      const vw = window.innerWidth || 1280;
      const allPlats = this._visiblePlats();
      const plats = allPlats.filter((p) => !curPlat || p.el !== curPlat.el);
      const cands = plats.map((q) => {
        const side = (q.x + q.w / 2) >= this.walker.feetX ? 1 : -1;
        const pad = Math.min(26, Math.max(6, q.w * 0.22));
        const tx = pxClamp(this.walker.feetX + side * 460, q.x + pad, q.x + q.w - pad);
        const ty = q.y + Math.min(30, q.h / 2);
        return { q, tx, ty, d: Math.hypot(tx - (this.walker.feetX + side * 71), ty - (this.walker.feetY - 50)) };
      }).filter((c) => c.tx > sx + 36 && c.tx < sx + vw - 36);
      const far = cands.filter((c) => c.d > 280 && c.d < 700)
        .sort((a, b) => Math.abs(a.d - 470) - Math.abs(b.d - 470));
      const pick = far[0] || cands.sort((a, b) => b.d - a.d)[0];
      if (!pick) return false;
      this.walker.facing = pick.tx > this.walker.feetX ? 1 : -1;
      this.actor.setFacing(this.walker.facing).setExpression('focused').setPose('cast');
      state.phase = 'aim';
      state.target = pick.q;
      state.tx = pick.tx;
      state.ty = pick.ty;
    }

    this._active = state;
    this._startLoop(onComplete, onCancel);
    return true;
  }

  _startLoop(onComplete, onCancel) {
    if (typeof requestAnimationFrame !== 'function') return;
    this._lastNow = performance.now();
    const tick = (now) => {
      const c = this._active;
      if (!c) return;
      const dt = Math.min(3, (now - this._lastNow) / 16.7);
      this._lastNow = now;
      c.t += dt;

      const x = this.walker.feetX;
      const y = this.walker.feetY;
      const dir = this.walker.facing;

      // phase progression
      if (c.phase === 'aim' && c.t > 22) { c.phase = 'extend'; c.t = 0; }
      else if (c.phase === 'extend' && c.t >= 6) {
        c.phase = 'hold'; c.t = 0;
        const cols = ['#58b368', '#8fd07a', '#3e8e4f', rgbCss(this.actor.color)];
        this.actor.spawnParticles(c.tx, c.ty, 'leaf', 4, 1.7, cols, 2.0);
        this.actor.spawnParticles(c.tx, c.ty, 'chip', 4, 1.9, cols);
        const pull = Math.max(-26, Math.min(26, (x - c.tx) * 0.12));
        this._touchHostStyle(
          c.target?.el, 'transform', `translate(${pull}px, 3px) scale(0.994)`,
          'transform .14s cubic-bezier(.2,2.2,.4,1)', 190, c.fxMode, c.reduced,
        );
        c.grabbed = { x: c.tx, y: c.ty, kind: 'chip', color: rgbCss(sampleElementColor(c.target?.el, this.actor.naturalColor)) };
        this.actor.setExpression('happy');
      } else if (c.phase === 'hold' && c.t > 16) { c.phase = 'retract'; c.t = 0; }
      else if (c.phase === 'retract' && c.t >= 13) { c.phase = 'gulp'; c.t = 0; }
      else if (c.phase === 'gulp' && c.t > 22) { return this._finish(onComplete); }
      else if (c.phase === 'camo' && c.t > 176) { return this._finish(onComplete); }
      else if (c.phase === 'shade' && c.t > 205) { return this._finish(onComplete); }
      else if (c.phase === 'shed') {
        if (c.t >= 20 && c.t - dt < 20) {
          this.actor.spawnParticles(x, y - 48, 'speck', 18, 2.1, ['#d6eadf', '#ffffff', rgbCss(this.actor.color)], 1.2);
          this.actor.spawnParticles(x, y - 48, 'bit', 10, 1.7, ['#ffffff', '#c8e4d4'], 1.4);
          this.actor.setFlash(800, 0.18);
        }
        if (c.t > 178) return this._finish(onComplete);
      } else if (c.phase === 'search') {
        if (c.t > 114) {
          c.phase = 'lock'; c.t = 0;
          this.actor.spawnParticles(c.tx, c.ty, 'star', 5, 1.5, ['#ffb020', '#ff6b5e'], 1.5);
          this.actor.setExpression('happy');
          if (c.speechOn && this.bubble) {
            const petH2 = this.actor.metrics?.h || 112;
            this.bubble.show(c.getLocale() === 'zh-CN' ? '找到了！' : 'Found it!', {
              x: x - (window.scrollX || 0),
              y: y - (window.scrollY || 0) - petH2 - 12,
            }, 1300);
          }
        }
      } else if (c.phase === 'lock' && c.t > 38) {
        return this._finish(onComplete);
      } else if (c.phase === 'reach' && c.t > 38) {
        c.phase = 'grip'; c.t = 0;
        const a = c.anchor;
        this.actor.spawnParticles(a.x, a.y, 'leaf', 6, 1.9, ['#58b368', '#8fd07a', '#3e8e4f'], 2.0);
        this.actor.addStain(a.x, a.y + 10, 40, rgbCss(mixColor(this.actor.color, [255, 255, 255], 0.3)), 0.22);
        c.tugTouch = this._touchHostStyle(
          c.target?.el, 'transform', 'translateY(4px)', 'transform .25s ease-out', 0, c.fxMode, c.reduced,
        );
      } else if (c.phase === 'grip' && c.t > 16) {
        c.phase = 'hang'; c.t = 0;
        const a = c.anchor;
        c.R = Math.max(150, Math.min(255, Math.hypot(c.fromX - a.x, c.fromY - 40 - a.y), (window.scrollY || 0) + window.innerHeight - 70 - a.y));
        c.th0 = Math.atan2(c.fromX - a.x, (c.fromY - 40) - a.y);
        c.th0 = Math.max(-0.82, Math.min(0.82, c.th0));
        if (Math.abs(c.th0) < 0.5) c.th0 = (c.th0 < 0 ? -1 : 1) * 0.5;
        this.actor.setExpression('happy');
      } else if (c.phase === 'hang') {
        const DUR = 190;
        const kk = Math.min(1, c.t / DUR);
        const liftRaw = Math.min(1, c.t / 46);
        const lift = liftRaw * liftRaw * (3 - 2 * liftRaw);
        const th = c.th0 * Math.cos(kk * Math.PI * 1.15) * (0.35 + 0.65 * lift);
        const a = c.anchor;
        const hangX = a.x + Math.sin(th) * c.R;
        const hangY = a.y + Math.cos(th) * c.R + 42;
        const prevX = this.walker.feetX;
        const prevY = this.walker.feetY;
        this.walker.feetX = c.fromX + (hangX - c.fromX) * lift;
        this.walker.feetY = c.fromY + (hangY - c.fromY) * lift + Math.sin(lift * Math.PI) * 14;
        this.walker._vx = (this.walker.feetX - prevX) / Math.max(dt, 0.01);
        this.walker._vy = (this.walker.feetY - prevY) / Math.max(dt, 0.01);
        this.walker.facing = this.walker._vx >= 0 ? 1 : -1;
        this.walker._syncActor();
        if (kk >= 1) {
          if (c.tugTouch) c.tugTouch.restore();
          this.actor.spawnParticles(a.x, a.y, 'leafB', 7, 1.8, ['#58b368', '#8fd07a'], 1.6);
          const doneTarget = c.target;
          this.actor.setCastVisual(null);
          this._active = null;
          this.walker._fallFromY = this.walker.feetY - 30;
          this.walker._enterFall(this.walker._vx * 1.1, Math.min(this.walker._vy, 2));
          if (c.speechOn && this.bubble) {
            const petH3 = this.actor.metrics?.h || 112;
            this.bubble.show('♪', { x: this.walker.feetX - (window.scrollX || 0), y: this.walker.feetY - (window.scrollY || 0) - petH3 - 12 }, 800);
          }
          if (onComplete) onComplete('tailwrap', doneTarget);
          return;
        }
      }

      // push visual frame to pure PixelPuppetActor
      this._pushVisualFrame(c, now);
      if (this.bubble && this.bubble.isActive()) {
        const lift = c.phase === 'shade' ? 74 : 24;
        const petH4 = this.actor.metrics?.h || 112;
        this.bubble.position({
          x: this.walker.feetX - (window.scrollX || 0),
          y: this.walker.feetY - (window.scrollY || 0) - petH4 - lift,
        });
      }
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  _finish(onComplete) {
    const c = this._active;
    this._active = null;
    this._raf = 0;
    this.actor.setCastVisual(null).setPose('stand');
    if (c && onComplete) onComplete(c.id, c.target);
  }

  _pushVisualFrame(c, now) {
    const camoing = c.phase === 'camo';
    const shading = c.phase === 'shade';
    const hanging = ['hang', 'reach', 'grip'].includes(c.phase);
    const searching = ['search', 'lock'].includes(c.phase);
    const shedding = c.phase === 'shed';
    const aimK = c.phase === 'aim' ? Math.min(1, c.t / 22) : 0;
    const gulpK = c.phase === 'gulp' ? Math.sin(Math.min(1, c.t / 20) * Math.PI) : 0;
    const shiverK = shedding && c.t < 24 ? Math.sin(c.t * 2.4) * (1 - c.t / 24) : 0;
    const lockK = c.phase === 'lock' ? Math.min(1, c.t / 10) : 0;

    let lookA = null;
    let lookB = null;
    if (searching) {
      const k = c.phase === 'lock' ? 1 : Math.min(1, c.t / 112);
      const sweep = Math.sin(c.t / 11) * (1 - k * 0.8);
      const lockX = Math.max(-1, Math.min(1, (c.tx - this.walker.feetX) / 240)) * this.walker.facing;
      const lockY = Math.max(-0.8, Math.min(0.8, (c.ty - (this.walker.feetY - 64)) / 200));
      lookA = { x: sweep + lockX * k * k, y: Math.cos(c.t / 15) * 0.5 * (1 - k) + lockY * k };
      lookB = { x: -sweep * 0.92 + lockX * k * k, y: -Math.cos(c.t / 13) * 0.55 * (1 - k) + lockY * k };
    } else if (['aim', 'extend', 'hold'].includes(c.phase)) {
      const lx = Math.max(-1, Math.min(1, (c.tx - this.walker.feetX) / 240)) * this.walker.facing;
      const ly = Math.max(-0.8, Math.min(0.8, (c.ty - (this.walker.feetY - 66)) / 200));
      lookA = { x: lx, y: ly };
      lookB = { x: lx * 0.9, y: ly };
    }

    this.actor.setCastVisual({
      t: c.t,
      sit: shading,
      armUp: shading,
      armMode: shading ? 'leaf' : null,
      armK: shading ? Math.min(1, c.t / 22) : 1,
      headX: -aimK * 1.6 + lockK * 1.8 + shiverK * 0.7,
      gulp: gulpK,
      aimDip: aimK * 1.1,
      bob: aimK ? aimK * 1.7 : c.phase === 'extend' ? -0.9 : gulpK ? -gulpK * 0.7 : ['reach', 'grip'].includes(c.phase) ? 2.2 : 0,
      rock: searching ? Math.sin(c.t / 13) * 0.55 : null,
      mouthOpen: ['aim', 'extend', 'hold', 'retract'].includes(c.phase),
      blush: shading,
      lidDroop: shading ? 0.42 : null,
      ripple: camoing ? (c.t % 58) / 58 : null,
      rippleOffsetHue: camoing ? [0, 24, -20][Math.floor(c.t / 58) % 3] : null,
      pattern: camoing ? (Math.floor(c.t / 58) % 2) : 0,
      puff: camoing ? Math.sin(Math.min(1, c.t / 176) * Math.PI) : null,
      hang: c.phase === 'hang',
      tailHide: hanging,
      anchorX: c.anchor ? c.anchor.x : 0,
      anchorY: c.anchor ? c.anchor.y : 0,
      shedCanvas: shedding ? c.shedCanvas : null,
      shedOutline: shedding ? c.shedOutline : null,
      lookA,
      lookB,
      renderOverlay: (ctx, frameCtx) => {
        const { sx, sy, dir, scrollX, scrollY, palette: P, drawStamp } = frameCtx;
        const stamps = this.actor.stamps || FALLBACK_STAMPS;
        const tongueCol = this.actor.colors?.tongue || '#e2547a';
        const tongueDark = this.actor.colors?.tongueDark || '#b93a5c';
        const petH5 = this.actor.metrics?.h || 112;
        if (shading) {
          const unfurl = Math.min(1, c.t / 24);
          const grow = unfurl < 1 ? (1 + 2.7 * Math.pow(unfurl - 1, 3) + 1.7 * Math.pow(unfurl - 1, 2)) : 1;
          const swayA = Math.sin(now / 640) * 0.045 + dir * -0.16;
          const cxp = sx + dir * 40;
          const cyp = Math.max(76, sy - petH5 - 4) + Math.sin(now / 520) * 2;
          ctx.fillStyle = 'rgba(38,50,56,0.22)';
          for (let ry = 0; ry < 3; ry++) {
            for (let rx = -72; rx < 72; rx += 6) {
              if (Math.abs(rx) > 72 - ry * 16) continue;
              if (((rx / 6 + ry) | 0) % 2 === 0) ctx.fillRect(sx + rx, sy - 5 + ry * 3, 6, 3);
            }
          }
          ctx.save();
          ctx.translate(cxp, cyp);
          ctx.rotate(swayA);
          ctx.scale(dir * grow, grow);
          const LW = 148, LH = 56;
          for (let ry = 0; ry < LH; ry += 3) {
            const v = ry / LH;
            const half = Math.pow(Math.sin(Math.pow(v, 0.62) * Math.PI * 0.94), 0.72) * LW / 2;
            const curl = Math.pow(Math.abs(v - 0.45), 2) * 26;
            for (let rx = -half; rx < half; rx += 3) {
              const edgeK = Math.abs(rx) / Math.max(1, half);
              const ly = ry - LH / 2 - edgeK * edgeK * 13 + curl * 0.3;
              const edge = edgeK > 0.93 || ry < 5 || ry > LH - 8;
              const vein = Math.abs(rx) < 3 || (Math.abs(Math.abs(rx) - (LH - ry) * 1.35) < 3 && ry > 10);
              ctx.fillStyle = edge ? '#1f5c33' : vein ? '#9bd984' : ((rx / 3 + ry / 3) | 0) % 2 ? '#58b368' : '#4da65e';
              if (pxHash2(rx | 0, ry | 0) < 7) ctx.fillStyle = '#3e8e4f';
              ctx.fillRect(rx, ly, 3, 3);
            }
          }
          ctx.fillStyle = '#2f7a44'; ctx.fillRect(-2.5, LH / 2 - 4, 5, 24);
          ctx.fillStyle = '#58b368'; ctx.fillRect(-2.5, LH / 2 - 4, 2, 24);
          ctx.restore();
        }
        if (hanging && c.anchor) {
          const a = c.anchor;
          const reachK = c.phase === 'reach' ? pxEaseOut(Math.min(1, c.t / 38)) : 1;
          const gripK = c.phase === 'grip' ? Math.min(1, c.t / 16) : c.phase === 'hang' ? 1 : 0;
          const rear = { x: this.walker.feetX - dir * 50, y: this.walker.feetY - 40 };
          const tipX = rear.x + (a.x - rear.x) * reachK;
          const tipY = rear.y + (a.y - rear.y) * reachK;
          const sag = Math.sin(reachK * Math.PI) * 58;
          const n = Math.max(6, Math.round(Math.hypot(tipX - rear.x, tipY - rear.y) / 4));
          const tube = (px2, py2, w, i) => {
            ctx.fillStyle = P.outline; ctx.fillRect(px2 - w / 2 - 1, py2 - w / 2 - 1, w + 2, w * 0.86 + 2);
            ctx.fillStyle = (i % 7 === 3 || i % 7 === 4) ? P.bar : P.body;
            ctx.fillRect(px2 - w / 2, py2 - w / 2, w, w * 0.86);
            ctx.fillStyle = P.light; ctx.fillRect(px2 - w / 2, py2 - w / 2, w, 2.2);
          };
          for (let i = 0; i <= n; i++) {
            const kk = i / n;
            const px2 = rear.x + (tipX - rear.x) * kk - scrollX;
            const py2 = rear.y + (tipY - rear.y) * kk + Math.sin(kk * Math.PI) * sag * (c.phase === 'reach' ? 1 : 0.22) - scrollY + Math.sin(now / 90 + kk * 7) * 1.3 * kk;
            tube(px2, py2, 11.5 - kk * 8, i);
          }
          if (reachK > 0.8) {
            const coilK = Math.min(1, (reachK - 0.8) / 0.2) * 0.7 + gripK * 0.3;
            const steps = Math.round(52 * coilK);
            for (let st = 0; st < steps; st++) {
              const kk2 = st / 52;
              const ang = -Math.PI / 2 - kk2 * Math.PI * 4.1;
              const rr = (29 - kk2 * 19) * (1 - gripK * 0.16);
              tube(a.x - scrollX + Math.cos(ang) * rr, a.y - scrollY + Math.sin(ang) * rr * 0.74, 8.5 - kk2 * 5.2, st + 7);
            }
          }
        }
        if (searching) {
          const locking = c.phase === 'lock';
          const k = locking ? 1 : Math.min(1, c.t / 112);
          const sweep = Math.sin(c.t / 11) * 130 * (1 - k * 0.85);
          const fx = c.tx + sweep * 0.55;
          const fy = c.ty + Math.cos(c.t / 14) * 30 * (1 - k);
          const br = locking ? 34 - Math.min(1, c.t / 12) * 9 : 50 - k * 14;
          const bx = (locking ? c.tx : fx) - scrollX;
          const byy = (locking ? c.ty : fy) - scrollY;
          const L = 20, T = 6;
          ctx.fillStyle = locking ? '#ff6b5e' : '#ffb020';
          for (const [cx0, cy0, sx2, sy2] of [[-1, -1, 1, 1], [1, -1, -1, 1], [-1, 1, 1, -1], [1, 1, -1, -1]]) {
            const x0 = bx + cx0 * br;
            const y0 = byy + cy0 * br;
            ctx.fillRect(x0 - (sx2 < 0 ? L : 0), y0 - (sy2 < 0 ? T : 0), L, T);
            ctx.fillRect(x0 - (sx2 < 0 ? T : 0), y0 - (sy2 < 0 ? L : 0), T, L);
          }
        }
        if (c.phase === 'aim') {
          const pulse = 1 + Math.sin(now / 90) * 0.15;
          drawStamp({
            x: c.tx - scrollX,
            y: c.ty - scrollY - 8,
            stamp: stamps.chip,
            color: rgbCss(sampleElementColor(c.target?.el, this.actor.naturalColor)),
            size: 8 * pulse,
            rot: 0.2,
            life: 1,
          });
        }
        if (['extend', 'hold', 'retract'].includes(c.phase)) {
          const m = { x: this.walker.feetX + dir * 71, y: this.walker.feetY - 50 };
          let k = 1;
          if (c.phase === 'extend') { const u = Math.min(1, c.t / 6); k = 1 - Math.pow(1 - u, 2.4); }
          else if (c.phase === 'retract') { const u = Math.min(1, c.t / 13); k = 1 - (u * u * (3 - 2 * u)); }
          const tipX = m.x + (c.tx - m.x) * k;
          const tipY = m.y + (c.ty - m.y) * k - Math.sin(k * Math.PI) * 10;
          const n = Math.max(4, Math.round(Math.hypot(tipX - m.x, tipY - m.y) / 3));
          for (let i = 0; i <= n; i++) {
            const kk = i / n;
            const px2 = m.x + (tipX - m.x) * kk - scrollX;
            const py2 = m.y + (tipY - m.y) * kk - Math.sin(kk * Math.PI) * 10 * k - scrollY + Math.sin(now / 55 + kk * 9) * 1.5 * kk;
            const w = 10.5 - kk * 6;
            ctx.fillStyle = tongueDark; ctx.fillRect(px2 - w / 2 - 1, py2 - w / 2 - 0.5, w + 2, w * 0.8 + 1.5);
            ctx.fillStyle = tongueCol; ctx.fillRect(px2 - w / 2, py2 - w / 2, w, w * 0.8);
            ctx.fillStyle = 'rgba(255,214,224,0.85)'; ctx.fillRect(px2 - w / 2, py2 - w / 2, w, 2.2);
          }
          drawStamp({ x: tipX - scrollX, y: tipY - scrollY, stamp: stamps.drop, color: tongueCol, size: 7, rot: 0, life: 1 });
          if (c.grabbed && c.phase !== 'extend') {
            const swing = c.phase === 'retract' ? Math.sin(c.t / 3.2) * 7 : 0;
            drawStamp({
              x: tipX - scrollX + swing,
              y: tipY - scrollY + 18,
              stamp: stamps[c.grabbed.kind] || stamps.chip,
              color: c.grabbed.color || '#ffb020',
              size: 10,
              rot: Math.sin(now / 90) * 0.4,
              life: 1,
            });
          }
        }
      },
    });
  }
}

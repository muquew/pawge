/**
 * PhysicalGlyphToy（蓝图 8.5 第 3 项；动词 pluck）：
 * T2 用文字租约隐去原字，覆盖层按原字体画刚体字块，在宠物头顶颠球，再沿贝塞尔磁吸归位；
 * 与原位像素对齐后才释放隐字，视觉无缝。合成层等级退为“标题被顶得晃一晃”，覆盖层画字块迸出的星点。
 */
import type { EntityId, GlyphLease, Rect2D } from '@pawge/contracts';
import { OVERLAY_DARK, OVERLAY_LIGHT, center, clamp, easeInOutCubic, quadBezier, type EffectOutcome, type Point2D, type SkillEffects, type VerbTier } from './core.js';
import { DomElasticReactor } from './elastic.js';

export interface PluckOptions {
  readonly targetId?: EntityId | null | undefined;
  readonly prefer?: 'start' | 'end' | 'nearPoint' | undefined;
  /** prefer 为 nearPoint 时的视口坐标 */
  readonly point?: Point2D | undefined;
  /** 颠球次数 */
  readonly juggles?: number | undefined;
  /** 每次抛多高（0.4–1，缺省 1 是大约一个半身高）：小的抛得低、转得慢，字不会在旁边的字堆里乱翻 */
  readonly toss?: number | undefined;
  /** 接字点（视口坐标，每帧取值）；缺省为宠物头顶 */
  readonly catchAt?: (() => Point2D) | undefined;
  /**
   * 先被拽到接字点（舌头卷回来）用的秒数：这段时间里字从原位直直地被拉到接字点，每帧把字的位置交给 onPull
   * （舌尖跟着字走），到了再颠。缺省 0：字自己蹦起来再落到接字点上
   */
  readonly pullSec?: number | undefined;
  readonly onPull?: ((p: Point2D) => void) | undefined;
  /** 每接住一次（从 1 数）：宠物跟着点一下头 */
  readonly onCatch?: ((n: number) => void) | undefined;
  /** 颠够了先停在接字点上端详多久（秒），再送回去；缺省 0 */
  readonly restSec?: number | undefined;
  /** 停下来端详的那一刻 */
  readonly onRest?: (() => void) | undefined;
  /** 颠完送回原位的每一帧：字的位置与进度 k（0→1）。舌头可以跟着把字推回去，字不自己飘回去 */
  readonly onReturn?: ((p: Point2D, k: number) => void) | undefined;
}

export const GLYPH_GRAVITY = 1500;
export const GLYPH_POP_VY = -520;
const RETURN_SEC = 0.6;
const MAX_TOY_SEC = 9;

export class PhysicalGlyphToy {
  readonly #fx: SkillEffects;

  constructor(fx: SkillEffects) {
    this.#fx = fx;
  }

  async play(o: PluckOptions = {}): Promise<EffectOutcome> {
    const fx = this.#fx;
    const id = o.targetId === undefined ? fx.ctx.targetPlatformId : o.targetId;
    let tier: VerbTier = fx.tierFor('pluck', id);
    if (tier === 'pose' || id === null) return fx.poseOnly(0.6);
    let lease: GlyphLease | null = null;
    if (tier === 'proxy') {
      lease = fx.glyph(id, { prefer: o.prefer, x: o.point?.x, y: o.point?.y, maxDurationMs: (MAX_TOY_SEC + 1) * 1000 });
      if (!lease) tier = 'composite';
    }
    if (!lease) {
      // 降级：合成层把标题顶得晃一晃；覆盖层迸出星点
      if (tier === 'composite') {
        const r = await new DomElasticReactor(fx).play({ verb: 'bump', targetId: id, strength: 0.8 });
        if (r.tier !== 'pose' || r.aborted) return fx.outcome(r.tier);
      }
      return this.#sparkle(id);
    }
    return this.#juggle(lease, o);
  }

  async #juggle(lease: GlyphLease, o: PluckOptions): Promise<EffectOutcome> {
    const fx = this.#fx;
    const juggles = Math.round(clamp(o.juggles ?? 3, 1, 8));
    const catchAt = o.catchAt ?? (() => fx.head());
    // 高度和初速度的平方成正比
    const toss = clamp(o.toss ?? 1, 0.4, 1);
    const popVy = GLYPH_POP_VY * Math.sqrt(toss);
    const pullSec = Math.max(0, o.pullSec ?? 0);
    const restSec = clamp(o.restSec ?? 0, 0, 3);
    const { onPull, onReturn } = o;
    const o0 = lease.getCurrentOriginRect();
    if (!o0) {
      lease.release();
      return fx.outcome('overlay');
    }
    const size = { w: o0.width, h: o0.height };
    const start = center(o0);
    const state = { x: start.x, y: start.y, vx: 0, vy: popVy * 0.8, rot: 0, vr: 0, scale: 1 };
    // 被舌头拽过来的那一段（pullSec）：从原位直直地被拉到接字点，越拉越快；到了轻轻往上一抛，接着颠
    let pullT = pullSec > 0 ? 0 : -1;
    let bounces = 0;
    // 端详着的时间，颠够了从 0 数起
    let restT = -1;
    let returnFrom: Point2D | null = null;
    let returnT = 0;
    let rotFrom = 0;
    const st = { done: false };
    const removeLayer = fx.layer({
      renderForegroundProps: (ctx2d) => {
        if (!lease.active) return null;
        lease.drawProxy(ctx2d, state.x, state.y, state.rot, state.scale);
        const ext = Math.max(size.w, size.h) * 0.9 * state.scale + 4;
        return { x: state.x - ext, y: state.y - ext, width: ext * 2, height: ext * 2 };
      },
      // 访客可以拍打正在颠的字块
      hitTestProp: (x, y) => lease.active && Math.abs(x - state.x) <= size.w / 2 + 6 && Math.abs(y - state.y) <= size.h / 2 + 6,
    });
    fx.sound('pop', 0.45);
    await fx.frames(MAX_TOY_SEC, (dt) => {
      if (!lease.active) return false; // 用户触碰、复制或宿主改写：字已当帧复原
      const origin = lease.getCurrentOriginRect();
      if (!origin) return false;
      if (pullT >= 0) {
        pullT += dt;
        const u = Math.min(1, pullT / pullSec);
        const head = catchAt();
        const k = u * u;
        state.x = start.x + (head.x - start.x) * k;
        state.y = start.y + (head.y - size.h / 2 - start.y) * k;
        state.rot = -0.5 * Math.sin(Math.PI * u);
        onPull?.({ x: state.x, y: state.y });
        if (u >= 1) {
          pullT = -1;
          state.vx = 0;
          state.vy = popVy * 0.7;
          state.vr = 4 * toss;
        }
        return true;
      }
      if (restT >= 0 && restT < restSec) {
        // 搁在接字点上，跟着头轻轻晃
        restT += dt;
        const head = catchAt();
        state.x += (head.x - state.x) * (1 - Math.exp(-dt / 0.08));
        state.y = head.y - size.h / 2;
        state.rot += (0.1 * Math.sin(restT * 5) - state.rot) * (1 - Math.exp(-dt / 0.1));
        if (restT >= restSec) {
          returnFrom = { x: state.x, y: state.y };
          rotFrom = state.rot;
          returnT = 0;
        }
        return true;
      }
      if (returnFrom === null) {
        const head = catchAt();
        // 宠物追着字块挪头：水平方向轻微吸向头顶
        state.vx += (head.x - state.x) * 4 * dt;
        state.vx *= Math.exp(-2 * dt);
        state.vy += GLYPH_GRAVITY * dt;
        state.x += state.vx * dt;
        state.y += state.vy * dt;
        state.vr *= Math.exp(-1.5 * dt);
        state.rot += state.vr * dt;
        const catchY = head.y - size.h / 2;
        if (state.vy > 0 && state.y >= catchY) {
          state.y = catchY;
          bounces++;
          o.onCatch?.(bounces);
          fx.ctx.puppet.triggerImpulse('poke', 0.5);
          fx.sound('pop', 0.3);
          if (bounces >= juggles && restSec > 0) {
            restT = 0;
            state.rot = Math.atan2(Math.sin(state.rot), Math.cos(state.rot));
            o.onRest?.();
          } else if (bounces >= juggles) {
            returnFrom = { x: state.x, y: state.y };
            rotFrom = state.rot;
            returnT = 0;
          } else {
            state.vy = popVy * (0.85 + 0.1 * Math.sin(bounces * 2.3));
            state.vx += ((start.x - state.x) * 0.6 + 40 * Math.sin(bounces * 1.7)) * toss;
            state.vr += 6 * toss * Math.sin(bounces * 2.9);
          }
        }
        return true;
      }
      // 磁吸归位：终点取原位的实时中心（页面可能已滚动），最后一帧精确对齐
      returnT += dt;
      const k = easeInOutCubic(returnT / RETURN_SEC);
      const to = center(origin);
      const p = quadBezier(returnFrom, to, 60, k);
      state.x = p.x;
      state.y = p.y;
      state.rot = rotFrom * (1 - k);
      state.scale = 1 + 0.15 * Math.sin(Math.PI * k);
      if (returnT >= RETURN_SEC) {
        state.x = to.x;
        state.y = to.y;
        state.rot = 0;
        state.scale = 1;
        st.done = true;
        onReturn?.({ x: state.x, y: state.y }, 1);
        return false;
      }
      onReturn?.({ x: state.x, y: state.y }, k);
      return true;
    });
    // 像素对齐的那一帧已画出，下一帧释放隐字：原字在原位重新显示
    if (st.done && !fx.aborted) await fx.ctx.waitSeconds(0);
    lease.release();
    removeLayer();
    return fx.outcome(st.done ? 'proxy' : 'overlay');
  }

  async #sparkle(id: EntityId): Promise<EffectOutcome> {
    const fx = this.#fx;
    let k = 0;
    const removeLayer = fx.layer({
      renderForegroundProps: (ctx2d) => {
        const r = fx.rectOf(id);
        return r ? drawSparkles(ctx2d, r, k) : null;
      },
    });
    fx.sound('chirp', 0.35);
    await fx.frames(0.8, (_dt, t) => {
      k = t / 0.8;
      return t < 0.8;
    });
    removeLayer();
    return fx.outcome('overlay');
  }
}

/** 覆盖层：从文字上方迸出的五角星点，上升并淡出 */
export function drawSparkles(ctx: CanvasRenderingContext2D, r: Rect2D, k: number): Rect2D | null {
  if (k >= 1) return null;
  const n = 5;
  const span = Math.min(r.width, 160);
  const x0 = r.x + Math.min(24, r.width / 4);
  ctx.save();
  ctx.globalAlpha = 1 - k;
  for (let i = 0; i < n; i++) {
    const x = x0 + (span * i) / (n - 1);
    const y = r.y + r.height * 0.3 - 30 * k - 10 * Math.sin(i * 1.9);
    const s = 5 + 3 * Math.sin(i * 2.7 + k * 6);
    ctx.beginPath();
    for (let j = 0; j < 10; j++) {
      const a = -Math.PI / 2 + (j * Math.PI) / 5;
      const rr = j % 2 === 0 ? s : s * 0.45;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = OVERLAY_LIGHT;
    ctx.strokeStyle = OVERLAY_DARK;
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
  return { x: x0 - 12, y: r.y - 50, width: span + 24, height: r.height + 60 };
}

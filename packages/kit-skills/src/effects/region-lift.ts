/**
 * RegionLiftActor（蓝图 8.5 第 4 项；动词 lift）：
 * T2 用整块租约让原元素隐形留位，代理体（画布复绘或样式内联克隆）被宠物叼起、晃一晃再放回原位。
 * 合成层等级退为“被拽得一倾”，覆盖层画出被拎起时的轮廓光圈。
 */
import type { EntityId, Rect2D, RegionLease } from '@pawge/contracts';
import { OVERLAY_DARK, OVERLAY_LIGHT, center, clamp, easeInOutCubic, easeOutCubic, quadBezier, type EffectOutcome, type Point2D, type SkillEffects, type VerbTier } from './core.js';
import { DomElasticReactor } from './elastic.js';

export interface LiftOptions {
  readonly targetId?: EntityId | null | undefined;
  /** 叼着走的秒数 */
  readonly carrySec?: number | undefined;
  /** 叼住点：缺省为宠物头顶；给函数时每帧取值 */
  readonly anchor?: (() => Point2D) | undefined;
  /** 叼住点和原物的关系：over（缺省）原物底边搁在叼住点上（顶在头上）；at 原物中心就在叼住点（含在嘴里） */
  readonly hold?: 'over' | 'at' | undefined;
  /** 叼着时是原物的几倍大：缺省 1.06（拎起来稍微凑近一点）；含在嘴里的小徽章缩小些，看着才像含着而不是顶着个大圆盘 */
  readonly heldScale?: number | undefined;
  /**
   * 什么时候放回去：每帧问一次，答 true 就开始放（宠物走回原物旁边了）。缺省叼满 carrySec 就放；给了它，carrySec 是最多叼多久。
   * 不然时间一到，原物从宠物嘴里飞回老远的原处，像弹回去的
   */
  readonly putWhen?: (() => boolean) | undefined;
  /** 每帧原物（代理）中心到了哪、在哪一段：pick 被叼起、hold 叼着、put 放回（舌头之类跟着它走） */
  readonly onMove?: ((p: Point2D, phase: 'pick' | 'hold' | 'put') => void) | undefined;
}

const PICK_SEC = 0.4;
/** 叼着东西走到这么快（px/s）就颠得最厉害 */
const HELD_SWAY_SPEED = 40;
/** 最多叼多久（秒）：叼着逛一圈、停下来看看，还要走回去 */
const MAX_CARRY_SEC = 9;
const PUT_SEC = 0.55;

export class RegionLiftActor {
  readonly #fx: SkillEffects;

  constructor(fx: SkillEffects) {
    this.#fx = fx;
  }

  async play(o: LiftOptions = {}): Promise<EffectOutcome> {
    const fx = this.#fx;
    const id = o.targetId === undefined ? fx.ctx.targetPlatformId : o.targetId;
    let tier: VerbTier = fx.tierFor('lift', id);
    if (tier === 'pose' || id === null) return fx.poseOnly(0.6);
    const carrySec = clamp(o.carrySec ?? 1.4, 0.2, MAX_CARRY_SEC);
    let lease: RegionLease | null = null;
    if (tier === 'proxy') {
      lease = fx.region(id, Math.ceil((PICK_SEC + carrySec + PUT_SEC + 1.5) * 1000));
      if (!lease) tier = 'composite';
    }
    if (!lease) {
      if (tier === 'composite') {
        const r = await new DomElasticReactor(fx).play({ verb: 'tilt', targetId: id, strength: 0.9 });
        if (r.tier !== 'pose' || r.aborted) return fx.outcome(r.tier);
      }
      return this.#halo(id);
    }
    return this.#carry(lease, o.anchor ?? (() => fx.head()), carrySec, o.hold ?? 'over', clamp(o.heldScale ?? 1.06, 0.3, 1.5), o.putWhen, o.onMove);
  }

  async #carry(
    lease: RegionLease,
    anchor: () => Point2D,
    carrySec: number,
    hold: 'over' | 'at',
    heldScale: number,
    putWhen: (() => boolean) | undefined,
    onMove: LiftOptions['onMove'],
  ): Promise<EffectOutcome> {
    const fx = this.#fx;
    const o0 = lease.getCurrentOriginRect();
    if (!o0) {
      lease.release();
      return fx.outcome('overlay');
    }
    const pose = { x: center(o0).x, y: center(o0).y, rot: 0, scale: 1 };
    const paint = lease.strategy === 'paint';
    const removeLayer = paint
      ? fx.layer({
          renderForegroundProps: (ctx2d) => {
            if (!lease.active) return null;
            lease.moveProxy(pose.x, pose.y, pose.rot, pose.scale, ctx2d);
            const ext = Math.hypot(o0.width, o0.height) * 0.6 * pose.scale + 6;
            return { x: pose.x - ext, y: pose.y - ext, width: ext * 2, height: ext * 2 };
          },
        })
      : null;
    fx.ctx.puppet.triggerImpulse('poke', 0.6);
    fx.sound('pop', 0.4);
    let putFrom: Point2D | null = null;
    let putAt: number | null = null;
    // 叼着走起来，东西跟着颠多少（0–1）
    let sway = 0;
    const st = { done: false };
    const total = PICK_SEC + carrySec + PUT_SEC;
    await fx.frames(total + 0.5, (dt, t) => {
      if (!lease.active) return false;
      const origin = lease.getCurrentOriginRect();
      if (!origin) return false;
      const home = center(origin);
      const a = anchor();
      const held = hold === 'at' ? a : { x: a.x, y: a.y - (origin.height * heldScale) / 2 + 4 };
      let phase: 'pick' | 'hold' | 'put' = 'put';
      if (t < PICK_SEC) {
        phase = 'pick';
        const k = easeOutCubic(t / PICK_SEC);
        const p = quadBezier(home, held, 30, k);
        pose.x = p.x;
        pose.y = p.y;
        pose.scale = 1 + (heldScale - 1) * k;
        pose.rot = 0.12 * k;
      } else if (putAt === null && t < PICK_SEC + carrySec && putWhen?.() !== true) {
        phase = 'hold';
        const u = t - PICK_SEC;
        pose.x = held.x;
        if (hold === 'at') {
          // 叼在嘴里的：站着就一动不动，走起来才跟着步子轻轻一颠，不自己在嘴边翘来翘去
          const going = Math.min(1, Math.abs(fx.ctx.locomotion.getState().vx) / HELD_SWAY_SPEED);
          sway += (going - sway) * (1 - Math.exp(-dt / 0.12));
          pose.y = held.y + Math.sin(u * 9) * 1.5 * sway;
          pose.rot += (0.05 * Math.cos(u * 7.5) * sway - pose.rot) * (1 - Math.exp(-dt / 0.1));
        } else {
          pose.y = held.y + Math.sin(u * 9) * 2;
          pose.rot = 0.12 * Math.cos(u * 7.5);
        }
        pose.scale = heldScale;
      } else {
        putAt ??= t;
        putFrom ??= { x: pose.x, y: pose.y };
        const k = easeInOutCubic((t - putAt) / PUT_SEC);
        const p = quadBezier(putFrom, home, 40, k);
        pose.x = p.x;
        pose.y = p.y;
        pose.rot *= 1 - k;
        pose.scale = 1 + (heldScale - 1) * (1 - k);
        if (k >= 1) {
          pose.x = home.x;
          pose.y = home.y;
          pose.rot = 0;
          pose.scale = 1;
          st.done = true;
        }
      }
      if (!paint) lease.moveProxy(pose.x, pose.y, pose.rot, pose.scale);
      onMove?.({ x: pose.x, y: pose.y }, phase);
      return !st.done;
    });
    if (st.done && !fx.aborted) await fx.ctx.waitSeconds(0);
    lease.release();
    removeLayer?.();
    if (st.done) fx.ctx.puppet.triggerImpulse('land', 0.3);
    return fx.outcome(st.done ? 'proxy' : 'overlay');
  }

  async #halo(id: EntityId): Promise<EffectOutcome> {
    const fx = this.#fx;
    let k = 0;
    const removeLayer = fx.layer({
      renderForegroundProps: (ctx2d) => {
        const r = fx.rectOf(id);
        return r ? drawLiftHalo(ctx2d, r, k) : null;
      },
    });
    await fx.frames(0.9, (_dt, t) => {
      k = t / 0.9;
      return t < 0.9;
    });
    removeLayer();
    return fx.outcome('overlay');
  }
}

/** 覆盖层：被拎起时一圈虚线轮廓光圈，先扩后收 */
export function drawLiftHalo(ctx: CanvasRenderingContext2D, r: Rect2D, k: number): Rect2D | null {
  if (k >= 1) return null;
  const grow = 4 + 6 * Math.sin(Math.PI * k);
  ctx.save();
  ctx.globalAlpha = Math.sin(Math.PI * Math.min(1, k * 1.2));
  ctx.setLineDash([6, 4]);
  ctx.lineDashOffset = -k * 40;
  ctx.lineWidth = 4;
  ctx.strokeStyle = OVERLAY_DARK;
  ctx.strokeRect(r.x - grow, r.y - grow, r.width + grow * 2, r.height + grow * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = OVERLAY_LIGHT;
  ctx.strokeRect(r.x - grow, r.y - grow, r.width + grow * 2, r.height + grow * 2);
  ctx.restore();
  const e = grow + 4;
  return { x: r.x - e, y: r.y - e, width: r.width + e * 2, height: r.height + e * 2 };
}

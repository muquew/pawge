/**
 * LensMagnifier（蓝图 8.5 第 5 项；动词 lens）：
 * T1 对真实元素施加 scale + 圆形 clip-path，镜片里放大的是页面真实内容；覆盖层画镜框、镜柄与反光。
 * 覆盖层等级只画镜框与反光（不放大）；纯姿态只给躯体冲量。
 */
import type { CompositeLease, CompositeStyle, EntityId, Rect2D } from '@pawge/contracts';
import { clamp, easeInOutCubic, type EffectOutcome, type Point2D, type SkillEffects, type VerbTier } from './core.js';

export interface LensOptions {
  readonly targetId?: EntityId | null | undefined;
  /** 镜片半径（屏幕像素），缺省按目标短边取 */
  readonly radiusPx?: number | undefined;
  /** 放大倍率 1.2..3 */
  readonly zoom?: number | undefined;
  readonly durationSec?: number | undefined;
  /** 镜片中心的轨迹：u ∈ [0,1] → 目标内的相对坐标（0..1）；缺省为水平扫过中线 */
  readonly path?: ((u: number) => Point2D) | undefined;
}

const FADE_SEC = 0.25;

/** 以镜片中心 c（元素局部坐标）放大 zoom 倍，并只露出屏幕上半径 radius 的圆 */
export function lensStyle(local: Point2D, radius: number, zoom: number): CompositeStyle {
  const ox = local.x.toFixed(1);
  const oy = local.y.toFixed(1);
  return {
    scale: zoom.toFixed(4),
    transformOrigin: `${ox}px ${oy}px`,
    // clip-path 在元素局部坐标中、先于变换：局部半径 radius / zoom 放大后正好是屏幕上的 radius
    clipPath: `circle(${(radius / zoom).toFixed(2)}px at ${ox}px ${oy}px)`,
  };
}

export function drawLensFrame(ctx: CanvasRenderingContext2D, c: Point2D, radius: number, alpha: number): Rect2D | null {
  if (alpha <= 0) return null;
  ctx.save();
  ctx.globalAlpha = alpha;
  // 镜柄
  const ang = Math.PI / 4;
  const hx0 = c.x + Math.cos(ang) * radius;
  const hy0 = c.y + Math.sin(ang) * radius;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgb(92, 64, 40)';
  ctx.lineWidth = Math.max(6, radius * 0.16);
  ctx.beginPath();
  ctx.moveTo(hx0, hy0);
  ctx.lineTo(hx0 + Math.cos(ang) * radius * 0.7, hy0 + Math.sin(ang) * radius * 0.7);
  ctx.stroke();
  // 镜框
  ctx.strokeStyle = 'rgb(60, 66, 76)';
  ctx.lineWidth = Math.max(4, radius * 0.08);
  ctx.beginPath();
  ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
  ctx.stroke();
  // 反光
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.lineWidth = Math.max(2, radius * 0.05);
  ctx.beginPath();
  ctx.arc(c.x, c.y, radius * 0.72, Math.PI * 1.1, Math.PI * 1.45);
  ctx.stroke();
  ctx.restore();
  const e = radius * 1.9 + 8;
  return { x: c.x - radius - 8, y: c.y - radius - 8, width: e + radius, height: e + radius };
}

export class LensMagnifier {
  readonly #fx: SkillEffects;

  constructor(fx: SkillEffects) {
    this.#fx = fx;
  }

  async play(o: LensOptions = {}): Promise<EffectOutcome> {
    const fx = this.#fx;
    const id = o.targetId === undefined ? fx.ctx.targetPlatformId : o.targetId;
    const r0 = fx.rectOf(id);
    let tier: VerbTier = fx.tierFor('lens', id);
    if (tier === 'pose' || !r0 || id === null) return fx.poseOnly(0.5);
    const zoom = clamp(o.zoom ?? 1.8, 1.2, 3);
    const duration = clamp(o.durationSec ?? 2.4, 0.6, 8);
    const radiusOf = (r: Rect2D): number => clamp(o.radiusPx ?? Math.min(r.width, r.height) * 0.45, 16, 120);
    const path = o.path ?? ((u: number): Point2D => ({ x: 0.15 + 0.7 * easeInOutCubic(u), y: 0.5 }));

    let lease: CompositeLease | null = null;
    if (tier !== 'overlay') {
      lease = fx.composite(id, 'clip', Math.ceil((duration + 1) * 1000));
      if (!lease) tier = 'overlay';
    }
    let c: Point2D = { x: r0.x, y: r0.y };
    let radius = radiusOf(r0);
    let alpha = 0;
    const removeLayer = fx.layer({ renderForegroundProps: (ctx2d) => drawLensFrame(ctx2d, c, radius, alpha) });
    fx.sound('chirp', 0.3);
    await fx.frames(duration + 0.05, (_dt, t) => {
      const r = fx.rectOf(id);
      if (!r) return false;
      const u = clamp(t / duration, 0, 1);
      const rel = path(u);
      radius = radiusOf(r);
      const local = { x: clamp(rel.x, 0, 1) * r.width, y: clamp(rel.y, 0, 1) * r.height };
      c = { x: r.x + local.x, y: r.y + local.y };
      alpha = Math.min(1, t / FADE_SEC, (duration - t) / FADE_SEC);
      if (lease) {
        if (!lease.active) {
          lease = null;
          tier = 'overlay';
        } else {
          // 入场与退场时倍率随镜框一起渐变，避免内容突跳
          const z = 1 + (zoom - 1) * clamp(alpha, 0, 1);
          lease.set(lensStyle(local, radius, z));
        }
      }
      return t < duration;
    });
    lease?.release();
    removeLayer();
    return fx.outcome(tier);
  }
}

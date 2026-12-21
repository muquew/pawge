/**
 * LensMagnifier（蓝图 8.5 第 5 项；动词 lens）：覆盖层画镜片、镜框、镜柄与反光，镜柄朝着拿镜子的宠物。
 * 不再对真实元素施加 scale + 圆形 clip-path：clip-path 只能裁整个元素，镜片外面的内容会整块消失（代码块只剩镜片里一圈字）。
 * 镜片的路径缺省在宠物所在的那一侧来回扫，不跑到离宠物几百像素外。纯姿态只给躯体冲量。
 */
import type { EntityId, Rect2D } from '@pawge/contracts';
import { clamp, type EffectOutcome, type Point2D, type SkillEffects, type VerbTier } from './core.js';

export interface LensOptions {
  readonly targetId?: EntityId | null | undefined;
  /** 镜片半径（屏幕像素），缺省按目标短边取 */
  readonly radiusPx?: number | undefined;
  readonly durationSec?: number | undefined;
  /** 镜片中心的轨迹：u ∈ [0,1] → 目标内的相对坐标（0..1）；缺省在宠物正上方左右扫一小段 */
  readonly path?: ((u: number) => Point2D) | undefined;
}

/** 缺省路径在宠物两侧各扫这么宽（相对目标宽度，至少一个镜片宽） */
const SWEEP_HALF = 0.18;

const FADE_SEC = 0.25;

/** 镜框、镜柄外面那圈纸色描边：颜色和每边宽度 */
const LENS_HALO = 'rgba(251, 248, 240, 0.95)';
const LENS_HALO_PX = 2;

export function drawLensFrame(ctx: CanvasRenderingContext2D, c: Point2D, radius: number, alpha: number, holder?: Point2D | null): Rect2D | null {
  if (alpha <= 0) return null;
  ctx.save();
  ctx.globalAlpha = alpha;
  // 镜片：淡淡一层玻璃（中间亮、边上暗一点），字照样看得清
  const glass = ctx.createRadialGradient(c.x - radius * 0.3, c.y - radius * 0.3, radius * 0.1, c.x, c.y, radius);
  glass.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
  glass.addColorStop(1, 'rgba(170, 200, 230, 0.12)');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
  ctx.fill();
  // 镜柄：朝着拿镜子的宠物
  const ang = holder ? Math.atan2(holder.y - c.y, holder.x - c.x) : Math.PI / 4;
  const hx0 = c.x + Math.cos(ang) * radius;
  const hy0 = c.y + Math.sin(ang) * radius;
  ctx.lineCap = 'round';
  const handleW = Math.max(6, radius * 0.16);
  const frameW = Math.max(4, radius * 0.08);
  const handle = (): void => {
    ctx.beginPath();
    ctx.moveTo(hx0, hy0);
    ctx.lineTo(hx0 + Math.cos(ang) * radius * 0.7, hy0 + Math.sin(ang) * radius * 0.7);
    ctx.stroke();
  };
  const frame = (): void => {
    ctx.beginPath();
    ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
    ctx.stroke();
  };
  // 一圈纸色的描边垫在镜框和镜柄底下：深色代码块上也看得出镜子（深色镜框落在深底上就没了），浅色页面上它和纸融在一起
  ctx.strokeStyle = LENS_HALO;
  ctx.lineWidth = handleW + LENS_HALO_PX * 2;
  handle();
  ctx.lineWidth = frameW + LENS_HALO_PX * 2;
  frame();
  ctx.strokeStyle = 'rgb(92, 64, 40)';
  ctx.lineWidth = handleW;
  handle();
  // 镜框
  ctx.strokeStyle = 'rgb(60, 66, 76)';
  ctx.lineWidth = frameW;
  frame();
  // 反光
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.lineWidth = Math.max(2, radius * 0.05);
  ctx.beginPath();
  ctx.arc(c.x, c.y, radius * 0.72, Math.PI * 1.1, Math.PI * 1.45);
  ctx.stroke();
  ctx.restore();
  const reach = radius * 1.7 + 8 + LENS_HALO_PX;
  const m = 8 + LENS_HALO_PX;
  const x0 = Math.min(c.x - radius, c.x + Math.cos(ang) * reach) - m;
  const y0 = Math.min(c.y - radius, c.y + Math.sin(ang) * reach) - m;
  const x1 = Math.max(c.x + radius, c.x + Math.cos(ang) * reach) + m;
  const y1 = Math.max(c.y + radius, c.y + Math.sin(ang) * reach) + m;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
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
    const tier: VerbTier = fx.tierFor('lens', id);
    if (tier === 'pose' || !r0 || id === null) return fx.poseOnly(0.5);
    const duration = clamp(o.durationSec ?? 2.4, 0.6, 8);
    const radiusOf = (r: Rect2D): number => clamp(o.radiusPx ?? Math.min(r.width, r.height) * 0.45, 16, 120);
    const holder = (): Point2D => {
      const s = fx.ctx.locomotion.getState();
      return { x: s.x, y: s.y - 40 };
    };
    // 缺省路径：从宠物正上方往两侧各扫一小段再回来（宽卡片上不跑到另一头去）
    const h0 = holder();
    const mid = clamp((h0.x - r0.x) / Math.max(1, r0.width), 0, 1);
    const half = Math.max(SWEEP_HALF, radiusOf(r0) / Math.max(1, r0.width));
    const path = o.path ?? ((u: number): Point2D => ({ x: mid + half * Math.sin(u * Math.PI * 2), y: 0.5 }));

    let c: Point2D = { x: r0.x, y: r0.y };
    let radius = radiusOf(r0);
    let alpha = 0;
    let hand: Point2D | null = h0;
    const removeLayer = fx.layer({ renderForegroundProps: (ctx2d) => drawLensFrame(ctx2d, c, radius, alpha, hand) });
    fx.sound('chirp', 0.3);
    await fx.frames(duration + 0.05, (_dt, t) => {
      const r = fx.rectOf(id);
      if (!r) return false;
      const u = clamp(t / duration, 0, 1);
      const rel = path(u);
      radius = radiusOf(r);
      c = { x: r.x + clamp(rel.x, 0, 1) * r.width, y: r.y + clamp(rel.y, 0, 1) * r.height };
      hand = holder();
      alpha = Math.min(1, t / FADE_SEC, (duration - t) / FADE_SEC);
      return t < duration;
    });
    removeLayer();
    return fx.outcome('overlay');
  }
}

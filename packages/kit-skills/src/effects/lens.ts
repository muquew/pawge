/**
 * LensMagnifier（蓝图 8.5 第 5 项；动词 lens）：覆盖层画镜片、镜框、镜柄与反光，镜柄朝着拿镜子的宠物。
 * 不再对真实元素施加 scale + 圆形 clip-path：clip-path 只能裁整个元素，镜片外面的内容会整块消失（代码块只剩镜片里一圈字）。
 * 镜片里的放大：向沙箱要一份原物不动的整块代理（keepOrigin），按镜片中心放大 MAGNIFY 倍、只画进镜片那个圆；
 * 要不到（策略不许、元素太复杂）就只有镜框；照到一半那一块不许碰了，镜子当场收回，不拿着空镜框接着走。
 * 镜片的路径缺省在宠物身边那一行字上来回扫，不跑到离宠物几百像素外、也不扫到没有字的空白处。纯姿态只给躯体冲量。
 */
import type { EntityId, Rect2D, RegionLease } from '@pawge/contracts';
import { center, clamp, clamp01, easeOutCubic, type EffectOutcome, type Point2D, type SkillEffects, type VerbTier } from './core.js';

export interface LensOptions {
  readonly targetId?: EntityId | null | undefined;
  /** 镜片半径（屏幕像素），缺省按目标短边取 */
  readonly radiusPx?: number | undefined;
  readonly durationSec?: number | undefined;
  /** 镜片中心的轨迹：u ∈ [0,1] → 目标内的相对坐标（0..1）；缺省在宠物正上方左右扫一小段 */
  readonly path?: ((u: number) => Point2D) | undefined;
  /** 拿镜子的手在哪儿（镜柄朝着它）；缺省是宠物身子中间 */
  readonly holder?: (() => Point2D) | undefined;
  /** 每帧报一次镜柄末端在哪儿、镜子这会儿多实（0..1，淡入淡出）：镜柄离手还差多少（px，0 = 就在手里）：手够不着时，宠物拿它把手（丝带、尾巴）接到镜柄上 */
  readonly onMove?: ((grip: Point2D, alpha: number, short: number) => void) | undefined;
  /** 从拿镜子的手里长出来、用完缩回手里，不是凭空浮在字上 */
  readonly fromHand?: boolean | undefined;
  /** 每帧问一次：说了“是”就提前收起来（缩回手里、淡出），不等到 durationSec */
  readonly until?: (() => boolean) | undefined;
  /** 镜框和镜柄的颜色；缺省是深灰镜框、木头镜柄 */
  readonly colors?: LensColors | undefined;
}

export interface LensColors {
  readonly frame: string;
  readonly handle: string;
}

/** 镜柄末端离镜片中心几个镜片半径 */
export const LENS_GRIP = 1.7;

/** 缺省路径在宠物两侧各扫这么宽（相对目标宽度，至少一个镜片宽） */
const SWEEP_HALF = 0.18;

/** 镜片里放大几倍 */
export const MAGNIFY = 1.7;

const FADE_SEC = 0.25;

/** 从手里长出来、缩回手里各用多久，起头有多大（相对镜片半径） */
const GROW_SEC = 0.4;
const SHRINK_SEC = 0.35;
const GROW_FROM = 0.25;

const LENS_COLORS: LensColors = { frame: 'rgb(60, 66, 76)', handle: 'rgb(92, 64, 40)' };

/** 镜框、镜柄外面那圈纸色描边：颜色和每边宽度 */
const LENS_HALO = 'rgba(251, 248, 240, 0.95)';
const LENS_HALO_PX = 2;

/** 镜柄有多长（从镜片中心量，px）：手就在跟前时短一些，免得从手里穿过去、戳到宠物脸上 */
function gripReach(c: Point2D, radius: number, holder: Point2D | null | undefined): number {
  const most = radius * LENS_GRIP;
  return holder ? Math.min(most, Math.max(radius * 1.15, Math.hypot(holder.x - c.x, holder.y - c.y))) : most;
}

export function drawLensFrame(ctx: CanvasRenderingContext2D, c: Point2D, radius: number, alpha: number, holder?: Point2D | null, colors: LensColors = LENS_COLORS): Rect2D | null {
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
  const grip = gripReach(c, radius, holder);
  const handle = (): void => {
    ctx.beginPath();
    ctx.moveTo(hx0, hy0);
    ctx.lineTo(c.x + Math.cos(ang) * grip, c.y + Math.sin(ang) * grip);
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
  ctx.strokeStyle = colors.handle;
  ctx.lineWidth = handleW;
  handle();
  // 镜框
  ctx.strokeStyle = colors.frame;
  ctx.lineWidth = frameW;
  frame();
  // 反光
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.lineWidth = Math.max(2, radius * 0.05);
  ctx.beginPath();
  ctx.arc(c.x, c.y, radius * 0.72, Math.PI * 1.1, Math.PI * 1.45);
  ctx.stroke();
  ctx.restore();
  const reach = grip + 8 + LENS_HALO_PX;
  const m = 8 + LENS_HALO_PX;
  const x0 = Math.min(c.x - radius, c.x + Math.cos(ang) * reach) - m;
  const y0 = Math.min(c.y - radius, c.y + Math.sin(ang) * reach) - m;
  const x1 = Math.max(c.x + radius, c.x + Math.cos(ang) * reach) + m;
  const y1 = Math.max(c.y + radius, c.y + Math.sin(ang) * reach) + m;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * 缺省路径：在离宠物最近的那一行字上，从它正上方往两侧各扫一小段再回来（宽卡片上不跑到另一头去，
 * 也不扫到一行字后面的空白里）。没有逐行外框时按整个元素框。
 */
function sweepNear(r: Rect2D, radius: number, h: Point2D, lines: ReadonlyArray<Rect2D>): (u: number) => Point2D {
  const w = Math.max(1, r.width);
  const hh = Math.max(1, r.height);
  let line: Rect2D | null = null;
  let best = Infinity;
  for (const l of lines) {
    if (l.width < 2 || l.height < 2) continue;
    const dx = Math.max(0, l.x - h.x, h.x - (l.x + l.width));
    const dy = Math.max(0, l.y - h.y, h.y - (l.y + l.height));
    const d = Math.hypot(dx, dy * 1.5);
    if (d < best) {
      best = d;
      line = l;
    }
  }
  // 字排出框外去的行：镜片只在框里
  const x0 = line ? Math.max(line.x, r.x) : r.x;
  const x1 = line ? Math.min(line.x + line.width, r.x + r.width) : r.x + r.width;
  const y = line ? line.y + line.height / 2 : r.y + r.height / 2;
  // the middle of the sweep: over the pet, but the lens's centre stays on the words
  const span = Math.min(Math.max(SWEEP_HALF * w, radius), Math.max(0, (x1 - x0) / 2));
  const mid = clamp(h.x, x0 + span, Math.max(x0 + span, x1 - span));
  return (u: number): Point2D => ({ x: (mid + span * Math.sin(u * Math.PI * 2) - r.x) / w, y: (y - r.y) / hh });
}

/** 这一块露在窗口里的部分（一点没露就是它自己）：很长的一块，正中间多半在窗口外面 */
function shownPart(r: Rect2D, vis: Rect2D): Rect2D {
  const [x0, y0] = [Math.max(r.x, vis.x), Math.max(r.y, vis.y)];
  const [x1, y1] = [Math.min(r.x + r.width, vis.x + vis.width), Math.min(r.y + r.height, vis.y + vis.height)];
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : r;
}

/** 镜片缺省最大多少：拿镜子的宠物身高七十来像素，再大就把它自己盖住、伸到窗口外面去了 */
const RADIUS_MAX = 48;

/** 镜片缺省最小多少：再小就只装得下一个字，放大了也读不出什么。比一行字高一点没关系 */
const RADIUS_MIN = 30;

/** 镜片缺省多大：按目标短边取 */
export function lensRadius(r: Rect2D): number {
  return clamp(Math.min(r.width, r.height) * 0.45, RADIUS_MIN, RADIUS_MAX);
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
    const radiusOf = (r: Rect2D): number => o.radiusPx === undefined ? lensRadius(r) : clamp(o.radiusPx, 16, 120);
    const holder = o.holder ?? ((): Point2D => {
      const s = fx.ctx.locomotion.getState();
      return { x: s.x, y: s.y - 40 };
    });
    const h0 = holder();
    const lines = fx.ctx.world.domSandbox.textLines?.(id) ?? [];
    const path = o.path ?? sweepNear(r0, radiusOf(r0), h0, lines.length > 0 ? lines : [shownPart(r0, fx.ctx.world.viewport.visible)]);
    // 镜片里那一块放大的像：原物不动的整块代理（只读复绘或克隆体），按镜片中心放大、只露镜片那个圆
    const lease: RegionLease | null = tier === 'proxy' ? fx.region(id, Math.ceil((duration + 1) * 1000), true) : null;
    const paint = lease?.strategy === 'paint';

    let c: Point2D = { x: r0.x, y: r0.y };
    let radius = radiusOf(r0);
    let alpha = 0;
    let hand: Point2D | null = h0;
    /** 什么时候收完 */
    let end = duration;
    const magnified = (ctx2d?: CanvasRenderingContext2D): void => {
      if (!lease?.active) return;
      const or = lease.getCurrentOriginRect();
      if (!or) return;
      const oc = center(or);
      // 镜片中心不动，周围的东西离它 MAGNIFY 倍远：原物中心挪到这里、放大 MAGNIFY 倍
      const glass = Math.max(0, radius - 1) * Math.min(1, alpha * 1.4);
      lease.moveProxy(c.x + (oc.x - c.x) * MAGNIFY, c.y + (oc.y - c.y) * MAGNIFY, 0, MAGNIFY, ctx2d, { x: c.x, y: c.y, r: glass });
    };
    const removeLayer = fx.layer({
      renderForegroundProps: (ctx2d) => {
        if (paint && alpha > 0) magnified(ctx2d);
        return drawLensFrame(ctx2d, c, radius, alpha, hand, o.colors);
      },
    });
    fx.sound('chirp', 0.3);
    await fx.frames(duration + 0.05, (_dt, t) => {
      const r = fx.rectOf(id);
      if (!r) return false;
      const u = clamp(t / duration, 0, 1);
      const rel = path(u);
      radius = radiusOf(r);
      c = { x: r.x + clamp(rel.x, 0, 1) * r.width, y: r.y + clamp(rel.y, 0, 1) * r.height };
      hand = holder();
      if (end === duration && (o.until?.() === true || lease?.active === false)) end = Math.min(duration, t + SHRINK_SEC);
      alpha = clamp(Math.min(t, end - t) / (o.fromHand === true ? FADE_SEC / 2 : FADE_SEC), 0, 1);
      if (o.fromHand === true) {
        const k = Math.min(easeOutCubic(clamp01(t / GROW_SEC)), easeOutCubic(clamp01((end - t) / SHRINK_SEC)));
        c = { x: hand.x + (c.x - hand.x) * k, y: hand.y + (c.y - hand.y) * k };
        radius *= GROW_FROM + (1 - GROW_FROM) * k;
      }
      const ang = Math.atan2(hand.y - c.y, hand.x - c.x);
      const grip = gripReach(c, radius, hand);
      o.onMove?.({ x: c.x + Math.cos(ang) * grip, y: c.y + Math.sin(ang) * grip }, alpha, Math.max(0, Math.hypot(hand.x - c.x, hand.y - c.y) - grip));
      if (lease && !paint) magnified();
      return t < end;
    });
    const shown = lease?.active === true;
    lease?.release();
    removeLayer();
    return fx.outcome(shown ? 'proxy' : 'overlay');
  }
}

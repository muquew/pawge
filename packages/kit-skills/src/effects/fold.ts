/**
 * PaperCornerFolder（蓝图 8.5 第 2 项；动词 fold）：
 * T1 以 WAAPI clip-path 真切掉卡片一角，覆盖层同步画出翻起的纸背与投影；翻折大小由拖拽量驱动。
 * 覆盖层等级只画翻起的纸背（不切原元素）；纯姿态只给躯体冲量。
 */
import type { CompositeLease, EntityId, Rect2D } from '@pawge/contracts';
import { Spring, clamp, clamp01, easeOutCubic, type EffectOutcome, type SkillEffects, type VerbTier } from './core.js';

export type FoldCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface FoldOptions {
  readonly targetId?: EntityId | null | undefined;
  readonly corner?: FoldCorner | undefined;
  /** 翻折程度 0..1（拖拽距离驱动）；给函数时每帧取值，t 为已过秒数 */
  readonly pull?: number | ((t: number) => number) | undefined;
  /** 翻到位后保持的秒数（pull 为函数时由函数决定何时松手：返回 0 即开始回落） */
  readonly holdSec?: number | undefined;
}

/** 翻折三角形直角边的上限：取短边的 40%，且不超过 96px */
export const FOLD_MAX_RATIO = 0.4;
export const FOLD_MAX_PX = 96;
const FOLD_IN_SEC = 0.35;

/** 卡角三角形：在元素局部坐标里的三个顶点（角点、横边点、竖边点） */
export function foldGeometry(w: number, h: number, corner: FoldCorner, f: number): { readonly corner: readonly [number, number]; readonly a: readonly [number, number]; readonly b: readonly [number, number] } {
  const right = corner.endsWith('right');
  const bottom = corner.startsWith('bottom');
  const cx = right ? w : 0;
  const cy = bottom ? h : 0;
  const sx = right ? -1 : 1;
  const sy = bottom ? -1 : 1;
  return { corner: [cx, cy], a: [cx + sx * f, cy], b: [cx, cy + sy * f] };
}

/**
 * 裁剪多边形向卡片外多留的边（px）：clip-path 以边框盒为界，贴边裁会连卡片自己的外阴影、描边阴影与溢出内容一起裁掉。
 * 多边形向外放出这一圈，只有折角沿折线延长出去的那一刀真正切到东西。
 */
export const FOLD_BLEED_PX = 160;

/** 切掉卡角的 clip-path（元素局部像素坐标，顺时针五边形；四周放出 bleed，折线沿 45° 延长到放出的边上） */
export function foldClipPath(w: number, h: number, corner: FoldCorner, f: number, bleed: number = FOLD_BLEED_PX): string {
  const px = (v: number): string => `${v.toFixed(1)}px`;
  const m = bleed;
  const pts: Array<readonly [number, number]> = (() => {
    switch (corner) {
      case 'top-left':
        return [[f + m, -m], [w + m, -m], [w + m, h + m], [-m, h + m], [-m, f + m]];
      case 'top-right':
        return [[-m, -m], [w - f - m, -m], [w + m, f + m], [w + m, h + m], [-m, h + m]];
      case 'bottom-right':
        return [[-m, -m], [w + m, -m], [w + m, h - f - m], [w - f - m, h + m], [-m, h + m]];
      case 'bottom-left':
        return [[-m, -m], [w + m, -m], [w + m, h + m], [f + m, h + m], [-m, h - f - m]];
    }
  })();
  return `polygon(${pts.map(([x, y]) => `${px(x)} ${px(y)}`).join(', ')})`;
}

/** 纸面比这还暗（亮度 0–255）就是深色纸：再压暗一层看不出来，纸背改成往亮里提 */
const DARK_PAPER = 80;
const EDGE_ON_LIGHT = 'rgba(0, 0, 0, 0.18)';
const EDGE_ON_DARK = 'rgba(255, 255, 255, 0.38)';

/** 纸背的颜色和它的描边 */
function paperBack(rgba: readonly [number, number, number, number] | null): { readonly back: string; readonly edge: string } {
  const [r, g, b] = rgba ?? [255, 255, 255, 255];
  const rgb = (...c: readonly [number, number, number]): string => `rgb(${c.map((v) => String(Math.round(v))).join(', ')})`;
  const lift = (v: number): number => v + (255 - v) * 0.25;
  if (0.299 * r + 0.587 * g + 0.114 * b < DARK_PAPER) return { back: rgb(lift(r), lift(g), lift(b)), edge: EDGE_ON_DARK };
  // 纸背比正面略暗、略暖
  return { back: rgb(r * 0.9, g * 0.88, b * 0.82), edge: EDGE_ON_LIGHT };
}

/** 翻起的纸背：角点沿折线镜像后的三角形，带一道投影 */
export function drawFoldFlap(ctx: CanvasRenderingContext2D, r: Rect2D, corner: FoldCorner, f: number, color: string, edge: string = EDGE_ON_LIGHT): Rect2D | null {
  if (f < 0.5) return null;
  const g = foldGeometry(r.width, r.height, corner, f);
  // 角点关于折线 a-b 的镜像：等腰直角三角形，镜像点 = a + b - corner
  const mx = g.a[0] + g.b[0] - g.corner[0];
  const my = g.a[1] + g.b[1] - g.corner[1];
  ctx.save();
  ctx.translate(r.x, r.y);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = Math.min(12, 2 + f * 0.12);
  ctx.shadowOffsetX = (mx - g.corner[0]) * 0.04;
  ctx.shadowOffsetY = (my - g.corner[1]) * 0.04;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(g.a[0], g.a[1]);
  ctx.lineTo(g.b[0], g.b[1]);
  ctx.lineTo(mx, my);
  ctx.closePath();
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  const xs = [g.a[0], g.b[0], mx];
  const ys = [g.a[1], g.b[1], my];
  const x0 = Math.min(...xs) - 14;
  const y0 = Math.min(...ys) - 14;
  return { x: r.x + x0, y: r.y + y0, width: Math.max(...xs) - x0 + 28, height: Math.max(...ys) - y0 + 28 };
}

export class PaperCornerFolder {
  readonly #fx: SkillEffects;

  constructor(fx: SkillEffects) {
    this.#fx = fx;
  }

  async play(o: FoldOptions = {}): Promise<EffectOutcome> {
    const fx = this.#fx;
    const id = o.targetId === undefined ? fx.ctx.targetPlatformId : o.targetId;
    const p = fx.platform(id);
    const resp = fx.response(id);
    let tier: VerbTier = fx.tierFor('fold', id);
    if (tier === 'pose' || !p || !resp || id === null) return fx.poseOnly(0.6);
    const corner = o.corner ?? 'top-right';
    const holdSec = clamp(o.holdSec ?? 1.2, 0, 6);
    const pullAt = (t: number): number => clamp01(typeof o.pull === 'function' ? o.pull(t) : (o.pull ?? 0.8));
    const maxF = (r: Rect2D): number => Math.min(FOLD_MAX_PX, Math.min(r.width, r.height) * FOLD_MAX_RATIO);
    const spring = new Spring(resp.spring.stiffness, resp.spring.damping);
    const { back, edge } = paperBack(p.surfaceColor);

    let lease: CompositeLease | null = null;
    if (tier !== 'overlay') {
      lease = fx.composite(id, 'clip', Math.ceil((FOLD_IN_SEC + holdSec + spring.settleSec + 2) * 1000));
      if (!lease) tier = 'overlay';
    }
    fx.sound(resp.sound, 0.5);

    let f = 0;
    const removeLayer = fx.layer({
      renderForegroundProps: (ctx2d) => {
        const r = fx.rectOf(id);
        return r ? drawFoldFlap(ctx2d, r, corner, f, back, edge) : null;
      },
    });

    // 阶段：翻起 → 保持（可由 pull 驱动）→ 松手后按材质弹簧回落（带一次小回摆）
    let releaseAt: number | null = null;
    let peak = 0;
    await fx.frames(FOLD_IN_SEC + holdSec + spring.settleSec + 6, (_dt, t) => {
      const r = fx.rectOf(id);
      if (!r) return false;
      const live = pullAt(t);
      if (releaseAt === null) {
        const k = easeOutCubic(t / FOLD_IN_SEC);
        f = maxF(r) * live * k;
        const timedOut = typeof o.pull !== 'function' && t >= FOLD_IN_SEC + holdSec;
        const letGo = typeof o.pull === 'function' && t >= FOLD_IN_SEC && live <= 0;
        if (timedOut || letGo || t >= FOLD_IN_SEC + 6) {
          releaseAt = t;
          fx.sound(resp.sound, 0.3);
          peak = Math.max(f, maxF(r) * 0.15);
        }
      } else {
        const u = t - releaseAt;
        // 回落：指数收拢 + 弹簧回摆（摆过头时纸角不切，只画纸背）
        const back = Math.exp(-u * (spring.damping > 0 ? spring.damping / 2 : 12)) + 0.15 * spring.at(u);
        f = Math.max(0, peak * back);
        if (u >= Math.max(0.25, spring.settleSec)) f = 0;
      }
      if (lease) {
        if (!lease.active) {
          lease = null;
          tier = 'overlay';
        } else lease.set({ clipPath: foldClipPath(r.width, r.height, corner, f) });
      }
      return !(releaseAt !== null && f <= 0);
    });
    lease?.release();
    removeLayer();
    return fx.outcome(tier);
  }
}

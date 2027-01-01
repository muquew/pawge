import type { PetWorld, Rect2D, RenderPipeline, SlotSurfaces } from '@pawge/contracts';
import { createFxLayers, eraseOccluders, type FxLayers, type Occluder, type RenderFrame } from './fx-layers.js';
import { intersects, onCanvasPixel, screenCell, snapShift, union } from './geometry.js';
import type { ParticlePool } from './particles.js';

export interface Canvas2DPipelineOptions {
  /**
   * 像素风：PixelPack.pixelScale（每逻辑像素的屏幕像素数）。给出时关闭图像平滑，
   * 并把角色渲染原点吸附到整格上（格子大小见 geometry.ts 的 screenCell），消灭亚像素游走闪烁（Pass 1）。
   */
  readonly pixelScale?: number | undefined;
  /** 接触阴影的最大不透明度，默认 0.22 */
  readonly shadowOpacity?: number | undefined;
  readonly particles?: ParticlePool | undefined;
  /** 共享的效果层实现；缺省时自行创建 */
  readonly fx?: FxLayers | undefined;
  readonly now?: (() => number) | undefined;
}

/**
 * 接触阴影完全消失的离地高度（px，× scale）。只是“贴地”的影子：离地一高还留着，就成了台面上一块跟身子脱开的灰斑
 * （纸飞机飞过卡片、跳到半空时最明显）
 */
export const SHADOW_FADE_PX = 40;

/** 在吸顶栏上松手，身子用这么久（毫秒）退到栏后面：一帧里擦掉一截，看着像凭空没了 */
const TUCK_MS = 160;

/**
 * 分层 Canvas 2D 标准合成器（蓝图 8.1 第 1 条）：
 * Pass 1 每层按内容包围盒扩缩并预置视口变换（SlotSurface.begin）、像素风吸附；
 * Pass 2 fxUnder 驻留印记；Pass 3 body 层先画接触阴影再画躯体，探头时只擦除目标卡片；
 * Pass 4 fxOver 前景道具与近景粒子；Pass 5 与各层相交的吸顶遮挡终裁（拎在访客手里的身子除外，它在最前面）。
 */
export class Canvas2DPipeline implements RenderPipeline {
  readonly #opts: Canvas2DPipelineOptions;
  readonly #fx: FxLayers;
  readonly #now: () => number;
  /** 最近一帧还拎在手里的时刻；没被拎过为 null */
  #heldAt: number | null = null;
  #surfaces: SlotSurfaces | null = null;

  constructor(opts: Canvas2DPipelineOptions = {}) {
    this.#opts = opts;
    this.#now = opts.now ?? ((): number => performance.now());
    this.#fx = opts.fx ?? createFxLayers({ particles: opts.particles, now: opts.now });
  }

  get fx(): FxLayers {
    return this.#fx;
  }

  mount(surfaces: SlotSurfaces, _viewport: PetWorld['viewport']): { readonly gl: WebGL2RenderingContext | null } {
    this.#surfaces = surfaces;
    return { gl: null };
  }

  render(frame: RenderFrame): void {
    const surfaces = this.#surfaces;
    if (!surfaces) return;
    this.#fx.renderUnder(surfaces, frame);
    this.#renderBody(surfaces, frame);
    this.#fx.renderOver(surfaces, frame);
  }

  dispose(): void {
    this.#fx.dispose();
    this.#surfaces = null;
  }

  #renderBody(surfaces: SlotSurfaces, frame: RenderFrame): void {
    const { puppet, loco, snapshot, viewport } = frame;
    const paint = puppet.getPaintBounds();
    if (!paint || !puppet.render2D) return;
    const body = puppet.getBounds() ?? paint;
    const scale = viewport.scale;
    // on a wall or hanging under a card it touches no floor: a shadow on whatever is below reads as a stray grey smudge.
    // Behind the edge it looks out over, its feet are out of sight, and so is what lies under them
    const fade = loco.stance === 'climbing' || puppet.hidesFeet?.() === true ? 0 : Math.max(0, 1 - loco.groundDistancePx / (SHADOW_FADE_PX * scale));
    // Narrower than the body (feet, not the tail or the arms), and it shrinks as the pet leaves the ground
    const rx = body.width * SHADOW_WIDTH * (0.6 + 0.4 * fade);
    const ry = Math.max(2 * scale, rx * 0.22);
    const sy = loco.y + loco.groundDistancePx;
    const shadow: Rect2D = { x: loco.x - rx, y: sy - ry, width: rx * 2, height: ry * 2 };
    const layer = surfaces.body;
    const ctx = layer.begin(union(paint, shadow) ?? paint) as CanvasRenderingContext2D;

    // Pass 3a: the shared contact shadow (2.4 item 2; bodies never draw their own). A flat, hard-edged ellipse in
    // the brand's elevation language (no blur), on the pixel grid for pixel bodies. Standing on a card it is cut to
    // the card: never past its left or right edge, and only above its top edge (the page is seen side-on, so the
    // shadow lies on the strip of surface behind the feet, not as a stain down the card's face).
    const ground = loco.anchorPlatformId === null ? undefined : snapshot.platforms.find((p) => p.id === loco.anchorPlatformId);
    const clip = ground && loco.groundDistancePx < 1 ? { x0: ground.rect.x, x1: ground.rect.x + ground.rect.width, y1: ground.rect.y } : null;
    // Asleep in an inner scroller: whatever has scrolled out of that box is not drawn, body and shadow alike
    const box = loco.bodyClip ?? null;
    if (box) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(box.x, box.y, box.width, box.height);
      ctx.clip();
    }
    // 像素风：影子、吸附和身子用同一个格子（屏幕上实际的大小）
    const px = this.#opts.pixelScale;
    const cell = px !== undefined && px > 0 ? screenCell(px, scale, layer.dpr) : null;
    if (fade > 0) drawContactShadow(ctx, loco.x, sy, rx, ry, (this.#opts.shadowOpacity ?? 0.16) * fade, cell, clip);

    // 拎在手里的在最前面，松手后再退到吸顶栏后面。影子落在页面上，一直在栏后面，所以画身子之前先把它擦掉
    const alwaysFront = (o: Occluder): boolean => o.alwaysFront && o.id !== loco.peekOccluderId;
    const behind = this.#behindBars(loco.stance === 'dragged');
    if (behind < 1) eraseOccluders(ctx, layer.rect, snapshot.occluders, alwaysFront);

    // Pass 1：像素风原点吸附
    ctx.save();
    if (cell !== null) {
      ctx.imageSmoothingEnabled = false;
      ctx.translate(snapShift(loco.x, cell), snapShift(loco.y, cell));
    }
    // Pass 3b：躯体
    puppet.render2D(ctx, viewport);
    ctx.restore();
    if (box) ctx.restore();

    // Pass 3c：探头时只擦除目标卡片（只裁躲在卡后的躯体）
    if (loco.peekOccluderId !== null) eraseOccluders(ctx, layer.rect, snapshot.occluders, (o) => o.id === loco.peekOccluderId && intersects(o.rect, paint));
    // Pass 5：吸顶遮挡终裁
    eraseOccluders(ctx, layer.rect, snapshot.occluders, alwaysFront, behind);
  }

  /** 身子有几成在吸顶栏后面：拎着为 0，松手后 TUCK_MS 里升到 1，平时为 1 */
  #behindBars(held: boolean): number {
    if (held) {
      this.#heldAt = this.#now();
      return 0;
    }
    if (this.#heldAt === null) return 1;
    const t = (this.#now() - this.#heldAt) / TUCK_MS;
    if (t < 1) return Math.max(0, t);
    this.#heldAt = null;
    return 1;
  }
}

/** Warm near-black: a neutral black shadow reads grey and dirty on paper-coloured pages */
const SHADOW_RGB = '24, 17, 10';
/** Shadow half-width as a share of the body's width */
const SHADOW_WIDTH = 0.3;

function drawContactShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha: number,
  cell: number | null,
  clip: { readonly x0: number; readonly x1: number; readonly y1: number } | null,
): void {
  ctx.save();
  if (clip) {
    const top = cy - ry - 1;
    ctx.beginPath();
    ctx.rect(clip.x0, top, Math.max(0, clip.x1 - clip.x0), Math.max(0, Math.min(cy + ry + 1, clip.y1) - top));
    ctx.clip();
  }
  ctx.fillStyle = `rgba(${SHADOW_RGB}, ${String(alpha)})`;
  if (cell !== null) {
    // Whole pixel cells, one tone
    const g = cell;
    const { x: x0, y: y0 } = onCanvasPixel(ctx, Math.round(cx / g) * g, Math.round(cy / g) * g);
    const cols = Math.max(2, Math.round(rx / g));
    const rows = Math.max(1, Math.round(ry / g));
    for (let j = -rows; j < rows; j++) {
      for (let i = -cols; i < cols; i++) {
        const u = (i + 0.5) / cols;
        const v = (j + 0.5) / rows;
        if (u * u + v * v > 1) continue;
        ctx.fillRect(x0 + i * g, y0 + j * g, g, g);
      }
    }
  } else {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function createCanvas2DPipeline(opts: Canvas2DPipelineOptions = {}): Canvas2DPipeline {
  return new Canvas2DPipeline(opts);
}

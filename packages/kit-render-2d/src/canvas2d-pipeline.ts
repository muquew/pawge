import type { PetWorld, Rect2D, RenderPipeline, SlotSurfaces } from '@pawge/contracts';
import { createFxLayers, eraseOccluders, type FxLayers, type RenderFrame } from './fx-layers.js';
import { intersects, union } from './geometry.js';
import type { ParticlePool } from './particles.js';

export interface Canvas2DPipelineOptions {
  /**
   * 像素风：PixelPack.pixelScale（每逻辑像素的屏幕像素数）。给出时关闭图像平滑，
   * 并把角色渲染原点按 round(pixelScale × viewport.scale) 取整吸附，消灭亚像素游走闪烁（Pass 1）。
   */
  readonly pixelScale?: number | undefined;
  /** 接触阴影的最大不透明度，默认 0.22 */
  readonly shadowOpacity?: number | undefined;
  readonly particles?: ParticlePool | undefined;
  /** 共享的效果层实现；缺省时自行创建 */
  readonly fx?: FxLayers | undefined;
  readonly now?: (() => number) | undefined;
}

/** 接触阴影完全消失的离地高度（px，× scale） */
export const SHADOW_FADE_PX = 240;

/**
 * 分层 Canvas 2D 标准合成器（蓝图 8.1 第 1 条）：
 * Pass 1 每层按内容包围盒扩缩并预置视口变换（SlotSurface.begin）、像素风吸附；
 * Pass 2 fxUnder 驻留印记；Pass 3 body 层先画接触阴影再画躯体，探头时只擦除目标卡片；
 * Pass 4 fxOver 前景道具与近景粒子；Pass 5 与各层相交的吸顶遮挡终裁。
 */
export class Canvas2DPipeline implements RenderPipeline {
  readonly #opts: Canvas2DPipelineOptions;
  readonly #fx: FxLayers;
  #surfaces: SlotSurfaces | null = null;

  constructor(opts: Canvas2DPipelineOptions = {}) {
    this.#opts = opts;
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
    const fade = Math.max(0, 1 - loco.groundDistancePx / (SHADOW_FADE_PX * scale));
    const rx = (body.width / 2) * (0.6 + 0.4 * fade);
    const ry = Math.max(2 * scale, rx * 0.22);
    const sy = loco.y + loco.groundDistancePx;
    const shadow: Rect2D = { x: loco.x - rx, y: sy - ry, width: rx * 2, height: ry * 2 };
    const layer = surfaces.body;
    const ctx = layer.begin(union(paint, shadow) ?? paint) as CanvasRenderingContext2D;

    // Pass 3a: the shared contact shadow (2.4 item 2; bodies never draw their own). Soft for vector bodies, stepped
    // on the pixel grid for pixel bodies, so the shadow speaks the same language as the body above it.
    if (fade > 0) drawContactShadow(ctx, loco.x, sy, rx, ry, (this.#opts.shadowOpacity ?? 0.22) * fade, this.#opts.pixelScale, scale);

    // Pass 1：像素风原点吸附
    const px = this.#opts.pixelScale;
    ctx.save();
    if (px !== undefined && px > 0) {
      ctx.imageSmoothingEnabled = false;
      const grid = Math.max(1, Math.round(px * scale));
      const dx = Math.round(loco.x / grid) * grid - loco.x;
      const dy = Math.round(loco.y / grid) * grid - loco.y;
      ctx.translate(dx, dy);
    }
    // Pass 3b：躯体
    puppet.render2D(ctx, viewport);
    ctx.restore();

    // Pass 3c：探头时只擦除目标卡片（只裁躲在卡后的躯体）
    if (loco.peekOccluderId !== null) eraseOccluders(ctx, layer.rect, snapshot.occluders, (o) => o.id === loco.peekOccluderId && intersects(o.rect, paint));
    // Pass 5：吸顶遮挡终裁
    eraseOccluders(ctx, layer.rect, snapshot.occluders, (o) => o.alwaysFront && o.id !== loco.peekOccluderId);
  }
}

/** Warm near-black: a neutral black shadow reads grey and dirty on paper-coloured pages */
const SHADOW_RGB = '24, 17, 10';

function drawContactShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, alpha: number, pixelScale: number | undefined, scale: number): void {
  ctx.save();
  if (pixelScale !== undefined && pixelScale > 0) {
    // Two tones of whole pixel cells: a darker core where the feet are, a lighter rim
    const g = Math.max(1, Math.round(pixelScale * scale));
    const x0 = Math.round(cx / g) * g;
    const y0 = Math.round(cy / g) * g;
    const cols = Math.max(2, Math.round(rx / g));
    const rows = Math.max(1, Math.round(ry / g));
    for (let j = -rows; j < rows; j++) {
      for (let i = -cols; i < cols; i++) {
        const u = (i + 0.5) / cols;
        const v = (j + 0.5) / rows;
        const d = u * u + v * v;
        if (d > 1) continue;
        ctx.fillStyle = `rgba(${SHADOW_RGB}, ${String(alpha * (d < 0.42 ? 1.15 : 0.6))})`;
        ctx.fillRect(x0 + i * g, y0 + j * g, g, g);
      }
    }
  } else {
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    grad.addColorStop(0, `rgba(${SHADOW_RGB}, ${String(alpha * 1.25)})`);
    grad.addColorStop(0.45, `rgba(${SHADOW_RGB}, ${String(alpha * 0.85)})`);
    grad.addColorStop(1, `rgba(${SHADOW_RGB}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function createCanvas2DPipeline(opts: Canvas2DPipelineOptions = {}): Canvas2DPipeline {
  return new Canvas2DPipeline(opts);
}

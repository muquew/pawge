import type { PageSnapshot, PetWorld, Rect2D, RenderPipeline, SlotSurfaces } from '@pawge/contracts';
import { QuadProgram } from './gl.js';

export type RenderFrame = Parameters<RenderPipeline['render']>[0];

/**
 * fxUnder / fxOver 两层的绘制器（结构类型）：由宠物包传入 kit-render-2d 的 createFxLayers()，
 * 3D 宠物因此与 2D 宠物共用同一套印记、道具与粒子代码，而两个工具包之间不互引（蓝图 8.2）。
 */
export interface BodyFxLayers {
  renderUnder(surfaces: SlotSurfaces, frame: RenderFrame): void;
  renderOver(surfaces: SlotSurfaces, frame: RenderFrame): void;
  dispose(): void;
}

export interface WebGLBodyPipelineOptions {
  readonly fx: BodyFxLayers;
  /** 接触阴影的最大不透明度，默认 0.22（与 2D 管线一致） */
  readonly shadowOpacity?: number | undefined;
}

/** 接触阴影完全消失的离地高度（px，× scale），与 2D 管线一致 */
export const SHADOW_FADE_PX = 40;
/** Shadow half-width as a share of the body's width, as in kit-render-2d */
const SHADOW_WIDTH = 0.3;

type Occluder = PageSnapshot['occluders'][number];

function intersects(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function union(a: Rect2D, b: Rect2D): Rect2D {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

function isGl(ctx: unknown): ctx is WebGL2RenderingContext {
  return typeof WebGL2RenderingContext !== 'undefined' && ctx instanceof WebGL2RenderingContext;
}

/** 舞台在上下文丢失时抛出 ERR_SURFACE_UNAVAILABLE（SurfaceUnavailableError），这里按错误码识别，不依赖舞台包 */
function isSurfaceUnavailable(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { readonly code?: unknown }).code === 'ERR_SURFACE_UNAVAILABLE';
}

/**
 * WebGL2 躯体合成管线（蓝图 8.1、8.2）：
 * Pass 2 fxUnder 印记（2D）→ Pass 3 body 层 WebGL2：躯体（含探头卡片与吸顶遮挡的深度遮挡面片）后补接触阴影
 * （阴影放在躯体之后、经深度测试只落在躯体之外，结果与先画阴影一致）→ Pass 4 fxOver 道具与粒子（2D，含吸顶终裁）。
 * 上下文丢失期间跳过 body 层（fx 层照常），恢复后由躯体与本管线各自按需重建 GPU 资源。
 */
export class WebGLBodyPipeline implements RenderPipeline {
  readonly #opts: WebGLBodyPipelineOptions;
  #surfaces: SlotSurfaces | null = null;
  #gl: WebGL2RenderingContext | null = null;
  #shadow: QuadProgram | null = null;
  /** 已经把 gl 交给过躯体的 mount（mount 时上下文不可用的情况下，恢复后补交一次） */
  #puppetHasGl = false;
  #lostFrames = 0;

  constructor(opts: WebGLBodyPipelineOptions) {
    this.#opts = opts;
  }

  get fx(): BodyFxLayers {
    return this.#opts.fx;
  }

  /** 连续因上下文不可用而跳过 body 的帧数（诊断用） */
  get lostFrames(): number {
    return this.#lostFrames;
  }

  mount(surfaces: SlotSurfaces, _viewport: PetWorld['viewport']): { readonly gl: WebGL2RenderingContext | null } {
    this.#surfaces = surfaces;
    let gl: WebGL2RenderingContext | null = null;
    try {
      const ctx = surfaces.body.begin({ x: 0, y: 0, width: 1, height: 1 });
      gl = isGl(ctx) ? ctx : null;
    } catch (e) {
      if (!isSurfaceUnavailable(e)) throw e;
    }
    this.#gl = gl;
    this.#puppetHasGl = gl !== null;
    return { gl };
  }

  render(frame: RenderFrame): void {
    const surfaces = this.#surfaces;
    if (!surfaces) return;
    this.#opts.fx.renderUnder(surfaces, frame);
    this.#renderBody(surfaces, frame);
    this.#opts.fx.renderOver(surfaces, frame);
  }

  dispose(): void {
    const gl = this.#gl;
    if (gl && this.#shadow) this.#shadow.dispose(gl);
    this.#shadow = null;
    this.#opts.fx.dispose();
    this.#surfaces = null;
    this.#gl = null;
  }

  #renderBody(surfaces: SlotSurfaces, frame: RenderFrame): void {
    const { puppet, loco, snapshot, viewport } = frame;
    const paint = puppet.getPaintBounds();
    if (!paint) return;
    const body = puppet.getBounds() ?? paint;
    const scale = viewport.scale;
    // on a wall or hanging under a card it touches no floor: a shadow on whatever is below reads as a stray grey smudge
    // (and behind the edge it looks out over, its feet are out of sight)
    const fade = loco.stance === 'climbing' || puppet.hidesFeet?.() === true ? 0 : Math.max(0, 1 - loco.groundDistancePx / (SHADOW_FADE_PX * scale));
    // Same shadow as the 2D pets have (kit-render-2d): narrower than the body, flat, hard-edged
    const rx = body.width * SHADOW_WIDTH * (0.6 + 0.4 * fade);
    const ry = Math.max(2 * scale, rx * 0.22);
    const sy = loco.y + loco.groundDistancePx;
    const shadow: Rect2D = { x: loco.x - rx, y: sy - ry, width: rx * 2, height: ry * 2 };
    // On a card it stays on the card: not past its sides, and not down its face
    const ground = loco.groundDistancePx < 1 ? snapshot.platforms.find((p) => p.id === loco.anchorPlatformId)?.rect : undefined;
    const layer = surfaces.body;
    let ctx: CanvasRenderingContext2D | WebGL2RenderingContext;
    try {
      ctx = layer.begin(union(paint, shadow));
    } catch (e) {
      if (!isSurfaceUnavailable(e)) throw e;
      this.#lostFrames++;
      return;
    }
    if (!isGl(ctx) || ctx.isContextLost()) {
      if (isGl(ctx)) this.#lostFrames++;
      return; // 替身画布（测试）或上下文刚丢失：不绘制
    }
    this.#lostFrames = 0;
    const gl = ctx;
    if (gl !== this.#gl || !this.#puppetHasGl) {
      // mount 时上下文不可用，或换了上下文：补交给躯体
      this.#gl = gl;
      this.#shadow = null;
      puppet.mount(viewport, gl);
      this.#puppetHasGl = true;
    }
    const rect = layer.rect;
    // 生效遮挡：探头目标卡片（只在与躯体相交时）+ 与本层相交的吸顶遮挡体
    const occluders: Occluder[] = [];
    for (const o of snapshot.occluders) {
      if (o.id === loco.peekOccluderId ? intersects(o.rect, paint) : o.alwaysFront && intersects(o.rect, rect)) occluders.push(o);
    }
    // Asleep in an inner scroller: whatever has scrolled out of that box is not drawn, body and shadow alike. The stage
    // clears the whole canvas at the start of a frame, so the scissor must not outlive this one
    const box = loco.bodyClip ?? null;
    if (box) {
      const k = gl.drawingBufferWidth / rect.width;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.round((box.x - rect.x) * k), Math.round(gl.drawingBufferHeight - (box.y + box.height - rect.y) * k), Math.max(0, Math.round(box.width * k)), Math.max(0, Math.round(box.height * k)));
    }
    puppet.renderWebGL2?.(gl, rect, occluders, viewport);

    // 接触阴影：深度放在最远处，只落在躯体与遮挡框之外
    if (fade > 0) {
      if (!this.#shadow?.isValid(gl)) this.#shadow = new QuadProgram(gl, 'shadow');
      const alpha = (this.#opts.shadowOpacity ?? 0.16) * fade;
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      this.#shadow.draw(gl, rect, shadow, (u) => {
        gl.uniform1f(u.u_depth, 0.999);
        gl.uniform1f(u.u_alpha, alpha);
        gl.uniform3f(u.u_clip, ground ? ground.x : -1e6, ground ? ground.x + ground.width : 1e6, ground ? ground.y : 1e6);
      });
      gl.depthMask(true);
    }
    if (box) gl.disable(gl.SCISSOR_TEST);
  }
}

export function createWebGLBodyPipeline(opts: WebGLBodyPipelineOptions): WebGLBodyPipeline {
  return new WebGLBodyPipeline(opts);
}

import type { Rect2D, SlotSurface, SlotSurfaces, SurfaceLayer } from '@pawge/contracts';
import { FX_IDLE_GRACE_MS, MAX_SURFACE_DPR, SURFACE_GRID_PX, SURFACE_OFFSCREEN_MARGIN_PX, SURFACE_PAD_PX } from './constants.js';

/** 舞台提供给画布的环境：当前 dpr、单调时钟、视口尺寸，以及舞台共用的 WebGL 画布池 */
export interface SurfaceEnv {
  dpr(): number;
  now(): number;
  viewport(): { readonly width: number; readonly height: number };
  readonly glPool?: WebGLCanvasPool | undefined;
}

/** 池里最多留几张带上下文的 WebGL 画布：同屏同时用 3D 方案的槽位通常不超过两个 */
export const GL_POOL_SIZE = 2;

/**
 * WebGL 画布池（实施计划 P4.4）：画布一旦取得 webgl2 上下文就不能改作 2d，换回 3D 方案时如果每次都新建，
 * 浏览器的活动上下文会越积越多（WEBGL_lose_context 模拟的丢失仍可恢复，WebKit 依旧把它算作活动上下文，
 * 直到垃圾回收），高频换皮会触发“too many active WebGL contexts”。回收的画布带着上下文进池，下次直接复用；
 * 池满或舞台销毁时才真正交还上下文。
 */
export class WebGLCanvasPool {
  readonly #free: Array<{ readonly canvas: HTMLCanvasElement; readonly ctx: WebGL2RenderingContext }> = [];

  take(): { readonly canvas: HTMLCanvasElement; readonly ctx: WebGL2RenderingContext } | null {
    for (let e = this.#free.pop(); e; e = this.#free.pop()) if (!e.ctx.isContextLost()) return e;
    return null;
  }

  give(canvas: HTMLCanvasElement, ctx: WebGL2RenderingContext): void {
    if (ctx.isContextLost()) return;
    if (this.#free.length < GL_POOL_SIZE) this.#free.push({ canvas, ctx });
    else loseGL(ctx);
  }

  get size(): number {
    return this.#free.length;
  }

  dispose(): void {
    for (const e of this.#free.splice(0)) loseGL(e.ctx);
  }
}

function loseGL(ctx: WebGL2RenderingContext): void {
  if (!ctx.isContextLost()) ctx.getExtension('WEBGL_lose_context')?.loseContext();
}

export class SurfaceUnavailableError extends Error {
  readonly code = 'ERR_SURFACE_UNAVAILABLE' as const;
}

/** 内容包围盒 → 画布覆盖区域：外扩 16px、对齐 32px 网格、裁到视口外 256px 以内（蓝图 3.1） */
export function surfaceRectFor(content: Rect2D, viewport: { readonly width: number; readonly height: number }): Rect2D {
  const valid = Number.isFinite(content.x) && Number.isFinite(content.y) && Number.isFinite(content.width) && Number.isFinite(content.height) && content.width > 0 && content.height > 0;
  if (!valid) return { x: 0, y: 0, width: 0, height: 0 };
  const m = SURFACE_OFFSCREEN_MARGIN_PX;
  const left = Math.max(-m, content.x - SURFACE_PAD_PX);
  const top = Math.max(-m, content.y - SURFACE_PAD_PX);
  const right = Math.min(viewport.width + m, content.x + content.width + SURFACE_PAD_PX);
  const bottom = Math.min(viewport.height + m, content.y + content.height + SURFACE_PAD_PX);
  if (right <= left || bottom <= top) return { x: 0, y: 0, width: 0, height: 0 };
  const g = SURFACE_GRID_PX;
  const x = Math.floor(left / g) * g;
  const y = Math.floor(top / g) * g;
  return { x, y, width: Math.ceil(right / g) * g - x, height: Math.ceil(bottom / g) * g - y };
}

type Ctx = CanvasRenderingContext2D | WebGL2RenderingContext;

class CanvasSurface implements SlotSurface {
  readonly layer: SurfaceLayer;
  readonly canvas: HTMLCanvasElement;
  readonly #mode: 'canvas2d' | 'webgl2';
  readonly #env: SurfaceEnv;
  #ctx: Ctx | null = null;
  #rect: Rect2D = { x: 0, y: 0, width: 0, height: 0 };
  #dpr: number;
  #physW = -1;
  #physH = -1;
  #lost = false;
  /** 画布自身监听的统一撤销口：销毁时一次撤掉，换上下文 30 轮也不留下监听（实施计划 P4.4） */
  readonly #listeners = new AbortController();
  lastUsed: number;

  constructor(doc: Document, layer: SurfaceLayer, mode: 'canvas2d' | 'webgl2', env: SurfaceEnv) {
    this.layer = layer;
    this.#mode = mode;
    this.#env = env;
    this.#dpr = Math.min(MAX_SURFACE_DPR, env.dpr());
    this.lastUsed = env.now();
    const pooled = mode === 'webgl2' ? (env.glPool?.take() ?? null) : null;
    const c = pooled?.canvas ?? doc.createElement('canvas');
    if (pooled) this.#ctx = pooled.ctx;
    c.dataset['layer'] = layer;
    c.setAttribute('role', 'presentation');
    c.width = 0;
    c.height = 0;
    if (mode === 'webgl2') {
      const signal = this.#listeners.signal;
      c.addEventListener(
        'webglcontextlost',
        (e) => {
          e.preventDefault();
          this.#lost = true;
        },
        { signal },
      );
      c.addEventListener(
        'webglcontextrestored',
        () => {
          this.#lost = false;
          this.#physW = -1;
        },
        { signal },
      );
    }
    this.canvas = c;
  }

  get rect(): Rect2D {
    return this.#rect;
  }

  get dpr(): number {
    return this.#dpr;
  }

  setDpr(dpr: number): void {
    const next = Math.min(MAX_SURFACE_DPR, dpr);
    if (next === this.#dpr) return;
    this.#dpr = next;
    this.#physW = -1; // 下一次 begin 按新 dpr 重配物理像素
  }

  begin(contentBounds: Rect2D): Ctx {
    const ctx = this.#context();
    const r = surfaceRectFor(contentBounds, this.#env.viewport());
    const pw = Math.round(r.width * this.#dpr);
    const ph = Math.round(r.height * this.#dpr);
    const style = this.canvas.style;
    if (pw !== this.#physW || ph !== this.#physH) {
      this.canvas.width = pw; // 改尺寸同时清空
      this.canvas.height = ph;
      style.width = `${String(r.width)}px`;
      style.height = `${String(r.height)}px`;
      this.#physW = pw;
      this.#physH = ph;
    } else {
      this.#clear(ctx);
    }
    if (r.x !== this.#rect.x || r.y !== this.#rect.y) style.transform = `translate3d(${String(r.x)}px, ${String(r.y)}px, 0)`;
    this.#rect = r;
    if (this.#mode === 'webgl2') {
      (ctx as WebGL2RenderingContext).viewport(0, 0, pw, ph);
    } else {
      const c2 = ctx as CanvasRenderingContext2D;
      c2.globalAlpha = 1;
      c2.globalCompositeOperation = 'source-over';
      c2.setTransform(this.#dpr, 0, 0, this.#dpr, -r.x * this.#dpr, -r.y * this.#dpr);
    }
    return ctx;
  }

  /** 立即取得上下文：WebGL2 不可用时在分配阶段就以 ERR_SURFACE_UNAVAILABLE 失败，而不是等到第一帧 */
  ensureContext(): void {
    this.#context();
  }

  destroy(): void {
    this.#listeners.abort();
    this.canvas.width = 0; // 立即交还显存
    this.canvas.height = 0;
    this.canvas.remove();
    // WebGL 上下文不等垃圾回收：进池复用，池满则主动交还（见 WebGLCanvasPool）
    if (this.#mode === 'webgl2' && this.#ctx) {
      const gl = this.#ctx as WebGL2RenderingContext;
      if (this.#env.glPool) this.#env.glPool.give(this.canvas, gl);
      else loseGL(gl);
    }
    this.#ctx = null;
  }

  #context(): Ctx {
    if (this.#lost) throw new SurfaceUnavailableError(`WebGL2 上下文已丢失（${this.layer}）`);
    if (this.#ctx) return this.#ctx;
    const ctx = this.#mode === 'webgl2' ? this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true }) : this.canvas.getContext('2d');
    if (!ctx) throw new SurfaceUnavailableError(`无法创建 ${this.#mode} 上下文（${this.layer}）`);
    this.#ctx = ctx;
    return ctx;
  }

  #clear(ctx: Ctx): void {
    if (this.#mode === 'webgl2') {
      const gl = ctx as WebGL2RenderingContext;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    } else {
      const c2 = ctx as CanvasRenderingContext2D;
      c2.setTransform(1, 0, 0, 1, 0, 0);
      c2.clearRect(0, 0, this.#physW, this.#physH);
    }
  }
}

/**
 * 槽位分层画布组（蓝图 2.1、3.1）：body 常驻，fxUnder / fxOver 惰性创建，
 * 按 fxUnder → body → fxOver 的层叠顺序插在槽位容器里。
 */
export class DomSlotSurfaces implements SlotSurfaces {
  readonly body: CanvasSurface;
  readonly container: HTMLElement;
  readonly #doc: Document;
  readonly #env: SurfaceEnv;
  readonly #fx = new Map<'fxUnder' | 'fxOver', CanvasSurface>();

  constructor(container: HTMLElement, renderMode: 'canvas2d' | 'webgl2', env: SurfaceEnv) {
    this.container = container;
    this.#doc = container.ownerDocument;
    this.#env = env;
    this.body = new CanvasSurface(this.#doc, 'body', renderMode, env);
    if (renderMode === 'webgl2') {
      try {
        this.body.ensureContext();
      } catch (err) {
        this.body.destroy();
        throw err;
      }
    }
    container.append(this.body.canvas);
  }

  acquire(layer: 'fxUnder' | 'fxOver'): SlotSurface {
    let s = this.#fx.get(layer);
    if (!s) {
      s = new CanvasSurface(this.#doc, layer, 'canvas2d', this.#env);
      if (layer === 'fxUnder') this.container.insertBefore(s.canvas, this.body.canvas);
      else this.container.append(s.canvas);
      this.#fx.set(layer, s);
    }
    s.lastUsed = this.#env.now();
    return s;
  }

  releaseIdle(): void {
    const now = this.#env.now();
    for (const [layer, s] of this.#fx) {
      if (now - s.lastUsed > FX_IDLE_GRACE_MS) {
        s.destroy();
        this.#fx.delete(layer);
      }
    }
  }

  /** 当前存活的效果层（诊断与测试用） */
  liveLayers(): ReadonlyArray<'fxUnder' | 'fxOver'> {
    return [...this.#fx.keys()];
  }

  setDpr(dpr: number): void {
    this.body.setDpr(dpr);
    for (const s of this.#fx.values()) s.setDpr(dpr);
  }

  destroy(): void {
    for (const s of this.#fx.values()) s.destroy();
    this.#fx.clear();
    this.body.destroy();
    this.container.remove();
  }
}

import type { Rect2D } from '@pawge/contracts';

/** 拾取画布的边长（蓝图 8.1 第 3 条：128 × 128 离屏） */
export const HIT_SIZE = 128;
/** 像素级轮廓拾取的 alpha 阈值 */
export const HIT_ALPHA = 16;
/** 轮廓往外放宽的像素：细铁丝弯的回形针，点在两根铁丝中间也算点中它 */
export const HIT_SLOP_PX = 3;

/**
 * 放宽时问的那些点：里外两圈，各八个方向。只问上下左右，凸出来的尖角（头冠、尾巴梢）斜着差一点就点不中；
 * 只问外圈，一两个像素细的地方会被整个跨过去
 */
const SLOP_POINTS: ReadonlyArray<readonly [number, number]> = [HIT_SLOP_PX, HIT_SLOP_PX / 2].flatMap((r) => {
  const d = r * Math.SQRT1_2;
  return [[r, 0], [-r, 0], [0, r], [0, -r], [d, d], [-d, d], [d, -d], [-d, -d]] as const;
});

/**
 * 像素级轮廓拾取：把躯体按绘制包围盒等比缩进 128 × 128 离屏画布，读回 alpha > 16 的像素做命中检测。
 * 只在躯体外观变化（version 变化）时重绘与读回，命中检测本身只是查几次数组。
 */
export class HitTestHelper {
  /** 持有画布引用，避免上下文随画布被回收 */
  #canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  #ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
  #alpha: Uint8Array = new Uint8Array(HIT_SIZE * HIT_SIZE);
  #bounds: Rect2D | null = null;
  #version = -1;
  #scale = 1;

  /**
   * draw 以视口坐标绘制躯体（与 render2D 相同的坐标系）；helper 负责把 bounds 映射进 128 × 128。
   * version 不变时直接复用上次的读回结果。
   */
  update(bounds: Rect2D | null, version: number, draw: (ctx: CanvasRenderingContext2D) => void): void {
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
      this.#bounds = null;
      return;
    }
    if (version === this.#version && this.#bounds && sameSize(this.#bounds, bounds)) {
      this.#bounds = bounds;
      return;
    }
    const ctx = this.#context();
    if (!ctx) {
      this.#bounds = null;
      return;
    }
    this.#version = version;
    this.#bounds = bounds;
    this.#scale = HIT_SIZE / Math.max(bounds.width, bounds.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, HIT_SIZE, HIT_SIZE);
    ctx.setTransform(this.#scale, 0, 0, this.#scale, -bounds.x * this.#scale, -bounds.y * this.#scale);
    draw(ctx as CanvasRenderingContext2D);
    const data = ctx.getImageData(0, 0, HIT_SIZE, HIT_SIZE).data;
    for (let i = 0; i < HIT_SIZE * HIT_SIZE; i++) this.#alpha[i] = data[i * 4 + 3] ?? 0;
  }

  /** 躯体平移但外观不变时，只移动包围盒 */
  translate(bounds: Rect2D): void {
    if (this.#bounds && sameSize(this.#bounds, bounds)) this.#bounds = bounds;
  }

  hitTest(x: number, y: number): boolean {
    if (this.#inked(x, y)) return true;
    for (const [dx, dy] of SLOP_POINTS) if (this.#inked(x + dx, y + dy)) return true;
    return false;
  }

  #inked(x: number, y: number): boolean {
    const b = this.#bounds;
    if (!b) return false;
    const u = Math.floor((x - b.x) * this.#scale);
    const v = Math.floor((y - b.y) * this.#scale);
    if (u < 0 || v < 0 || u >= HIT_SIZE || v >= HIT_SIZE) return false;
    return (this.#alpha[v * HIT_SIZE + u] ?? 0) > HIT_ALPHA;
  }

  get ready(): boolean {
    return this.#canvas !== null;
  }

  dispose(): void {
    this.#canvas = null;
    this.#ctx = null;
    this.#bounds = null;
    this.#version = -1;
  }

  #context(): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
    if (this.#ctx) return this.#ctx;
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(HIT_SIZE, HIT_SIZE);
      this.#canvas = c;
      this.#ctx = c.getContext('2d', { willReadFrequently: true });
    } else if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = HIT_SIZE;
      c.height = HIT_SIZE;
      this.#canvas = c;
      this.#ctx = c.getContext('2d', { willReadFrequently: true });
    }
    return this.#ctx;
  }
}

function sameSize(a: Rect2D, b: Rect2D): boolean {
  return Math.abs(a.width - b.width) < 0.01 && Math.abs(a.height - b.height) < 0.01;
}

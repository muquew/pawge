/** 按内容包围盒自适应的分层槽位画布（蓝图 2.1）。 */
import type { Rect2D } from './primitives.js';

export type SurfaceLayer = 'fxUnder' | 'body' | 'fxOver';

export interface SlotSurface {
  readonly layer: SurfaceLayer;
  readonly canvas: HTMLCanvasElement;
  readonly rect: Rect2D;   // 当前覆盖的视口区域（CSS 像素）
  readonly dpr: number;    // 上限 2
  /** 为本帧准备绘制：按需扩缩画布、清除脏区并预置视口坐标变换（2D）或视口/裁剪（WebGL2） */
  begin(contentBounds: Rect2D): CanvasRenderingContext2D | WebGL2RenderingContext;
}

export interface SlotSurfaces {
  readonly body: SlotSurface;
  /** 惰性申请；无存活效果时自动回收，返回的引用在回收后失效 */
  acquire(layer: 'fxUnder' | 'fxOver'): SlotSurface;
  /** 回收持续 200ms 未申请的效果层；舞台在每拍 onFrame 之后对到期槽位调用，重复调用无副作用 */
  releaseIdle(): void;
}

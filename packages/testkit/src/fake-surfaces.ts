import type { Rect2D, SlotSurface, SlotSurfaces, SurfaceLayer } from '@pawge/contracts';
import { createRecordingContext2D, type RecordingContext2D } from './recording-context.js';

/** 可检视的槽位画布替身：记录每层的申请、回收与每帧内容包围盒（蓝图 2.1） */
export interface FakeSurfaceLayer extends SlotSurface {
  readonly recorder: RecordingContext2D;
  readonly beginBounds: Rect2D[];
  readonly released: boolean;
}

export interface FakeSlotSurfaces extends SlotSurfaces {
  readonly body: FakeSurfaceLayer;
  /** 当前存活的效果层 */
  live(layer: 'fxUnder' | 'fxOver'): FakeSurfaceLayer | null;
  readonly log: Array<{ readonly op: 'acquire' | 'release'; readonly layer: SurfaceLayer }>;
  readonly renderMode: 'canvas2d' | 'webgl2';
}

function makeLayer(layer: SurfaceLayer, dpr: number): FakeSurfaceLayer & { markReleased(): void } {
  const fakeCanvas = { width: 0, height: 0, style: {} } as unknown as HTMLCanvasElement;
  const recorder = createRecordingContext2D(fakeCanvas);
  const beginBounds: Rect2D[] = [];
  let rect: Rect2D = { x: 0, y: 0, width: 0, height: 0 };
  let released = false;
  return {
    layer,
    canvas: fakeCanvas,
    get rect() {
      return rect;
    },
    dpr,
    recorder,
    beginBounds,
    get released() {
      return released;
    },
    markReleased() {
      released = true;
    },
    begin(contentBounds) {
      if (released) throw new Error(`SlotSurface(${layer}) 已被回收，引用失效（蓝图 2.1）`);
      beginBounds.push(contentBounds);
      // 真实槽位画布每次 begin() 都会清空：这里也只留本帧的绘制记录，否则 drivePet 长跑（60fps × 600s）
      // 会攒下几千万条调用，浏览器卡在垃圾回收里（Firefox 上表现为测试永不结束）
      recorder.calls.length = 0;
      const pad = 16;
      const grid = 32;
      rect = {
        x: contentBounds.x - pad,
        y: contentBounds.y - pad,
        width: Math.ceil((contentBounds.width + pad * 2) / grid) * grid,
        height: Math.ceil((contentBounds.height + pad * 2) / grid) * grid,
      };
      recorder.ctx.setTransform(dpr, 0, 0, dpr, -rect.x * dpr, -rect.y * dpr);
      return recorder.ctx;
    },
  };
}

/**
 * @param renderMode 'webgl2' 时 body.begin() 仍返回记录式 2D 上下文（替身不模拟 WebGL），
 *                   用于只检查调用顺序的测试；真实 WebGL 行为在浏览器测试中验证。
 */
export function createFakeSurfaces(renderMode: 'canvas2d' | 'webgl2' = 'canvas2d', dpr = 1): FakeSlotSurfaces {
  const body = makeLayer('body', dpr);
  const fx = new Map<'fxUnder' | 'fxOver', ReturnType<typeof makeLayer>>();
  const log: Array<{ op: 'acquire' | 'release'; layer: SurfaceLayer }> = [];
  const usedThisFrame = new Set<'fxUnder' | 'fxOver'>();
  return {
    body,
    renderMode,
    log,
    live(layer) {
      return fx.get(layer) ?? null;
    },
    acquire(layer) {
      usedThisFrame.add(layer);
      const existing = fx.get(layer);
      if (existing) return existing;
      const created = makeLayer(layer, dpr);
      fx.set(layer, created);
      log.push({ op: 'acquire', layer });
      return created;
    },
    releaseIdle() {
      for (const layer of ['fxUnder', 'fxOver'] as const) {
        const l = fx.get(layer);
        if (l && !usedThisFrame.has(layer)) {
          l.markReleased();
          fx.delete(layer);
          log.push({ op: 'release', layer });
        }
      }
      usedThisFrame.clear();
    },
  };
}

import type { PuppetAdapter, Rect2D, SlotSurface, SlotSurfaces, SurfaceLayer } from '@pawge/contracts';
import { createFakePuppet } from '@pawge/testkit';

export interface RealLayer extends SlotSurface {
  readonly ctx: CanvasRenderingContext2D;
  /** 读取视口坐标 (x, y) 处像素的 alpha */
  alphaAt(x: number, y: number): number;
}

/** 真实画布版的槽位画布（与舞台相同的 16px 边距、32px 网格、视口变换），用于像素采样 */
export function realSurfaces(dpr = 1): SlotSurfaces & { readonly layers: Map<SurfaceLayer, RealLayer> } {
  const layers = new Map<SurfaceLayer, RealLayer>();
  const make = (layer: SurfaceLayer): RealLayer => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no 2d');
    let rect: Rect2D = { x: 0, y: 0, width: 0, height: 0 };
    const l: RealLayer = {
      layer,
      canvas,
      ctx,
      dpr,
      get rect() {
        return rect;
      },
      begin(b) {
        rect = { x: Math.floor(b.x - 16), y: Math.floor(b.y - 16), width: Math.ceil((b.width + 32) / 32) * 32, height: Math.ceil((b.height + 32) / 32) * 32 };
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, -rect.x * dpr, -rect.y * dpr);
        return ctx;
      },
      alphaAt(x, y) {
        const px = Math.floor((x - rect.x) * dpr);
        const py = Math.floor((y - rect.y) * dpr);
        if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return 0;
        return ctx.getImageData(px, py, 1, 1).data[3] ?? 0;
      },
    };
    layers.set(layer, l);
    return l;
  };
  const body = make('body');
  return {
    layers,
    body,
    acquire(layer) {
      return layers.get(layer) ?? make(layer);
    },
    releaseIdle() {
      // 像素测试里不回收
    },
  };
}

/** 画一个实心矩形躯体（脚底中心原点，宽 40 高 72）的测试木偶 */
export function boxPuppet(x = 400, y = 600): PuppetAdapter {
  const base = createFakePuppet();
  const bounds: Rect2D = { x: x - 20, y: y - 72, width: 40, height: 72 };
  return {
    ...base,
    getBounds: () => bounds,
    getPaintBounds: () => ({ x: bounds.x - 4, y: bounds.y - 4, width: bounds.width + 8, height: bounds.height + 8 }),
    render2D(ctx) {
      ctx.fillStyle = '#336';
      ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
    },
  };
}

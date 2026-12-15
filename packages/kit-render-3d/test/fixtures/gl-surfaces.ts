import type { Rect2D, SlotSurface, SlotSurfaces } from '@pawge/contracts';
import { createFakeSurfaces } from '@pawge/testkit';

/** 与舞台同语义的错误：上下文丢失期间 begin() 抛出 */
export class FakeSurfaceUnavailable extends Error {
  readonly code = 'ERR_SURFACE_UNAVAILABLE' as const;
}

export interface GlSlotSurfaces extends SlotSurfaces {
  readonly canvas: HTMLCanvasElement;
  readonly gl: WebGL2RenderingContext;
  lost: boolean;
}

/**
 * 真实 WebGL2 的 body 层（与 packages/stage 的 CanvasSurface 同一套规则：按内容包围盒外扩 16px、对齐 32px 网格，
 * 尺寸不变时清除颜色与深度，丢失期间抛 ERR_SURFACE_UNAVAILABLE）；fx 层用 testkit 的记录式替身。
 */
export function createGlSurfaces(dpr = 1): GlSlotSurfaces {
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  let why = '';
  canvas.addEventListener('webglcontextcreationerror', (e: Event) => {
    why = (e as Event & { readonly statusMessage?: string }).statusMessage ?? '';
  });
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error(`WebGL2 不可用：${why || '无原因'}`);
  const fx = createFakeSurfaces('canvas2d', dpr);
  let rect: Rect2D = { x: 0, y: 0, width: 0, height: 0 };
  let physW = -1;
  let physH = -1;
  const state = { lost: false };
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    state.lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    state.lost = false;
    physW = -1;
  });
  const body: SlotSurface = {
    layer: 'body',
    canvas,
    get rect() {
      return rect;
    },
    dpr,
    begin(content) {
      if (state.lost) throw new FakeSurfaceUnavailable('lost');
      const pad = 16;
      const g = 32;
      const x = Math.floor((content.x - pad) / g) * g;
      const y = Math.floor((content.y - pad) / g) * g;
      const r: Rect2D = { x, y, width: Math.ceil((content.x + content.width + pad) / g) * g - x, height: Math.ceil((content.y + content.height + pad) / g) * g - y };
      const pw = Math.round(r.width * dpr);
      const ph = Math.round(r.height * dpr);
      if (pw !== physW || ph !== physH) {
        canvas.width = pw;
        canvas.height = ph;
        physW = pw;
        physH = ph;
      } else {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      }
      rect = r;
      gl.viewport(0, 0, pw, ph);
      return gl;
    },
  };
  return {
    body,
    canvas,
    gl,
    get lost() {
      return state.lost;
    },
    set lost(v: boolean) {
      state.lost = v;
    },
    acquire: (layer) => fx.acquire(layer),
    releaseIdle: () => {
      fx.releaseIdle();
    },
  };
}

/** 读取 body 层某个视口坐标处的像素（RGBA 0-255，预乘） */
export function pixelAt(s: GlSlotSurfaces, x: number, y: number): [number, number, number, number] {
  const gl = s.gl;
  const r = s.body.rect;
  const px = Math.floor((x - r.x) * s.body.dpr);
  const py = Math.floor((y - r.y) * s.body.dpr);
  const out = new Uint8Array(4);
  gl.readPixels(px, s.canvas.height - 1 - py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
  return [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0, out[3] ?? 0];
}

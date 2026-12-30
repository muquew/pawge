import type { Rect2D } from '@pawge/contracts';

export function union(a: Rect2D | null, b: Rect2D | null): Rect2D | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

export function intersects(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 像素风里一个美术像素占几个 CSS 像素：取整，每格一样大 */
export function pixelCell(pixelScale: number, scale: number): number {
  return Math.max(1, Math.round(pixelScale * scale));
}

/** 舞台给画布的屏幕倍率最多到这么多（契约 SlotSurface.dpr 的上限）：再高的屏幕由浏览器放大 */
const MAX_DENSITY = 2;

/**
 * 屏幕上一个美术像素实际多大（CSS 像素）。上屏时每格凑成整数个画布像素，1.25 倍这样的屏幕上比 pixelCell 大或小一截。
 * density：一个 CSS 像素合几个画布像素。身子和接在身子上的一切（舌头、影子、尾巴勾着的下沿）都照这一个数算，
 * 各算各的就对不上：舌头从嘴角外面长出来，尾巴钩子浮在卡片里
 */
export function screenCell(pixelScale: number, scale: number, density: number): number {
  // 1.25 倍正好是 2.5 格：从画布变换里反推的倍率差最后一位，就会一边进一边舍，加一点点让两边都进
  return Math.max(1, Math.round(pixelCell(pixelScale, scale) * density + 1e-4)) / density;
}

/** 同一个数，照视口算：手里没有画布的地方（运动、技能）用 */
export function viewportCell(pixelScale: number, viewport: { readonly scale: number; readonly dpr: number }): number {
  return screenCell(pixelScale, viewport.scale, canvasDensity(viewport.dpr));
}

/** 舞台画布在这样的屏幕上一个 CSS 像素合几个画布像素 */
export function canvasDensity(dpr: number): number {
  return Math.min(MAX_DENSITY, dpr > 0 ? dpr : 1);
}

/** 把 (x, y) 挪到画布的整数像素上，画出来的整格才不糊（画布左上角在分数倍率的屏幕上不一定落在整像素上） */
export function onCanvasPixel(ctx: CanvasRenderingContext2D, x: number, y: number): { readonly x: number; readonly y: number } {
  const m = ctx.getTransform();
  if (m.b !== 0 || m.c !== 0 || m.a === 0 || m.d === 0) return { x, y };
  return { x: (Math.round(m.a * x + m.e) - m.e) / m.a, y: (Math.round(m.d * y + m.f) - m.f) / m.d };
}

/** 把一个坐标吸到整格上要挪多少。管线上屏时照它挪，拾取时照它找回画在哪儿，两边得是同一个数 */
export function snapShift(v: number, cell: number): number {
  return Math.round(v / cell) * cell - v;
}

export function inflate(r: Rect2D, by: number): Rect2D {
  return { x: r.x - by, y: r.y - by, width: r.width + by * 2, height: r.height + by * 2 };
}

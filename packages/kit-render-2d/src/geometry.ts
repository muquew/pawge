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

/** 把一个坐标吸到整格上要挪多少。管线上屏时照它挪，拾取时照它找回画在哪儿，两边得是同一个数 */
export function snapShift(v: number, cell: number): number {
  return Math.round(v / cell) * cell - v;
}

export function inflate(r: Rect2D, by: number): Rect2D {
  return { x: r.x - by, y: r.y - by, width: r.width + by * 2, height: r.height + by * 2 };
}

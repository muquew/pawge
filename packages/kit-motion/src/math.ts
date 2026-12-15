import type { Rect2D } from '@pawge/contracts';

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function overlaps(a: Rect2D, b: Rect2D): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function contains(r: Rect2D, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
}

/** 宠物以脚底中心为原点的身体框 */
export function bodyRect(x: number, y: number, width: number, height: number): Rect2D {
  return { x: x - width / 2, y: y - height, width, height };
}

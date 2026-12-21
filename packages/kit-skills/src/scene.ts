/**
 * 同一个场景：页面上把目标框在里面的最小那块台面（一张卡片、一块演示场景）。宠物站的地方也在它里面，才算走到了
 * 目标那儿；站在隔壁卡片上隔着卡片的边去够，看着就是在别的卡片里演。技能的“走近”用它挑落脚处
 */
import type { PageSnapshot, Rect2D } from '@pawge/contracts';

type Platform = PageSnapshot['platforms'][number];

/** inner 整个在 outer 里（允许 slack 像素的出入：描边、取整） */
export function rectInside(outer: Rect2D, inner: Rect2D, slack = 1): boolean {
  return inner.x >= outer.x - slack && inner.y >= outer.y - slack && inner.x + inner.width <= outer.x + outer.width + slack && inner.y + inner.height <= outer.y + outer.height + slack;
}

/** 把 rect 框在里面的最小那块台面（不算视口底边的地面、不算和它一样大的自己）；没有就是 null */
export function sceneAround(snapshot: PageSnapshot, rect: Rect2D): Platform | null {
  let best: Platform | null = null;
  for (const q of snapshot.platforms) {
    if (q.semantic === 'edge' || q.rect.width * q.rect.height <= rect.width * rect.height + 4) continue;
    if (!rectInside(q.rect, rect)) continue;
    if (!best || q.rect.width * q.rect.height < best.rect.width * best.rect.height) best = q;
  }
  return best;
}

/** 站在 standId 上算不算在 scene 这个场景里（scene 为 null：页面上没有框住目标的东西，哪儿都算） */
export function standsIn(snapshot: PageSnapshot, scene: Platform | null, standId: Platform['id'] | null): boolean {
  if (scene === null) return true;
  if (standId === null) return false;
  if (standId === scene.id) return true;
  const q = snapshot.platforms.find((p) => p.id === standId);
  return q !== undefined && q.semantic !== 'edge' && rectInside(scene.rect, q.rect);
}

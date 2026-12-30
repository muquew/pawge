import type { EntityId, PageSnapshot } from '@pawge/contracts';
import { carryX, spanOf } from './bed.js';
import { findPlatform, segmentAt, standable, type Platform } from './surfaces.js';

/** 原地换上的那一块，顶边和脚差在这么多以内 */
const SAME_TOP_PX = 4;
/** 一起挪的：挪得一样远，差在这么多以内 */
const TOGETHER_PX = 2;

type Rect = Platform['rect'];

const within = (r: Rect, o: Rect): boolean => r.x >= o.x - 1 && r.y >= o.y - 1 && r.x + r.width <= o.x + o.width + 1 && r.y + r.height <= o.y + o.height + 1;
const over = (a: Rect, b: Rect): boolean => a.x < b.x + b.width && b.x < a.x + a.width;

/** 这一帧里整页、它所在的一层层滚动区有没有滚过；没给滚到哪儿的说不准，也算滚过 */
function scrolled(was: PageSnapshot, now: PageSnapshot, parent: EntityId | null): boolean {
  if (was.scrollY === undefined || now.scrollY === undefined || Math.abs(was.scrollY - now.scrollY) > 0.5) return true;
  for (let id = parent, depth = 0; id !== null && depth < 16; depth++) {
    const at: EntityId = id;
    const [a, b] = [was, now].map((s) => s.scrollContainers.find((c) => c.id === at));
    if (!a || !b || a.scrollTop !== b.scrollTop || a.scrollLeft !== b.scrollLeft) return true;
    id = b.parentId;
  }
  return false;
}

/** 网页重新摆过以后，站在 (x, y) 的脚下是什么 */
export interface Reshuffled {
  /** 原地换上了另一块站得住的 */
  readonly to: Platform | null;
  /** 只有它自己去了别处：别的都没跟着挪同样远（横着去了另一列），或者和别的换了上下次序 */
  readonly alone: boolean;
}

/**
 * 网页把东西重新摆了一遍（换了排序、卡片拖进另一列、最上面插进一条），`on` 这块一帧就到了老远（`far` 以上）。
 * 没重新摆的、是页面在滚、窗口改了大小的，返回 null
 */
export function reshuffled(was: PageSnapshot, now: PageSnapshot, on: EntityId, x: number, y: number, far: number): Reshuffled | null {
  if (was.platforms === now.platforms) return null;
  const from = findPlatform(was, on);
  const at = findPlatform(now, on) ?? now.ledges?.find((p) => p.id === on);
  if (!from || !at || at.semantic === 'edge' || at.isFixed) return null;
  const dy = at.rect.y - from.rect.y;
  if (Math.abs(carryX(x, spanOf(was, from), at, now, 0) - x) + Math.abs(dy) < far) return null;
  if (was.viewport.width !== now.viewport.width || was.viewport.height !== now.viewport.height || scrolled(was, now, at.scrollParentId)) return null;
  const here = (p: Platform): boolean => p.id !== on && p.semantic !== 'edge' && standable(p) && Math.abs(p.rect.y - y) <= SAME_TOP_PX && segmentAt(p, x, 1) >= 0;
  const to = now.platforms.find(here) ?? now.ledges?.find(here) ?? null;
  const dx = at.rect.x - from.rect.x;
  let [others, together, passed] = [0, 0, false];
  for (const p of now.platforms) {
    if (p.id === on || p.semantic === 'edge' || p.isFixed) continue;
    const q = findPlatform(was, p.id)?.rect;
    if (!q || within(q, from.rect) || within(from.rect, q)) continue;
    others++;
    if (Math.abs(p.rect.x - q.x - dx) <= TOGETHER_PX && Math.abs(p.rect.y - q.y - dy) <= TOGETHER_PX) together++;
    passed ||= over(q, from.rect) && over(p.rect, at.rect) && (q.y - from.rect.y) * (p.rect.y - at.rect.y) < 0;
  }
  return { to, alone: passed || (Math.abs(dx) >= far * 2 && together * 2 < others) };
}

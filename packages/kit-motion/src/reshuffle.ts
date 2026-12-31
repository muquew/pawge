import type { EntityId, PageSnapshot } from '@pawge/contracts';
import { carryX, spanOf } from './bed.js';
import { findPlatform, levelAt, segmentAt, standable, type Platform } from './surfaces.js';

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

/**
 * 这一样东西能站的是哪一块：自己挑地方时不算台面、访客放它上去才站得住的（PageSnapshot.ledges），两边记的不是同一块
 * （浅色的代码框，那边只量了字，这边才是整个框；歪着的卡片，那边只认得出最高的一头）。前后得拿同一块比，
 * 不然什么也没动，看着却像一下到了老远。歪着的照 x 处的高低算
 */
export function footing(page: PageSnapshot, id: EntityId, x: number): Platform | null {
  const p = findPlatform(page, id);
  const q = page.ledges?.find((l) => l.id === id);
  return q && overrides(q, p) ? levelAt(q, x) : p;
}

/** ledge `q` 和台面 `p` 是同一样东西，站在上面的照 `q` 算吗：没有那块台面、它一截能站的都没有、上沿歪着的，都照 `q` */
export function overrides(q: Platform, p: Platform | null | undefined): boolean {
  return (p?.walkableSegments.length ?? 0) === 0 || (q.topLine !== undefined && q.walkableSegments.length > 0);
}

/** 歪着的那块照 x 处放平以前的外框；平的就是它自己 */
const frameOf = (page: PageSnapshot, p: Platform): Rect => (p.topLine && page.ledges?.find((q) => q.id === p.id)?.rect) ?? p.rect;

/** 网页重新摆过以后，站在 (x, y) 的脚下是什么 */
export interface Reshuffled {
  /** 原地还站得住：脚下还是原来那块（往旁边挪了、变窄了，没挪出脚底下），或者换上了另一块 */
  readonly to: Platform | null;
  /** 只有它自己去了别处：横着去了另一列，或者和别的换了上下次序。动了的大半都跟它挪得一样，就是整页一起挪，不算 */
  readonly alone: boolean;
}

/**
 * 网页把东西重新摆了一遍（换了排序、卡片拖进另一列、最上面插进一条、边栏一下打开），`on` 这块一帧就到了老远：
 * 它顶上的身子跟着去要挪 `far` 以上。没重新摆的、是页面在滚、窗口改了大小的，返回 null。
 * y 给 null：不是站在它上面的（正爬着它的侧边），只问它是不是自己走了
 */
export function reshuffled(was: PageSnapshot, now: PageSnapshot, on: EntityId, x: number, y: number | null, far: number): Reshuffled | null {
  if (was.platforms === now.platforms) return null;
  const from = footing(was, on, x);
  if (!from || from.semantic === 'edge' || from.isFixed) return null;
  if (was.viewport.width !== now.viewport.width || was.viewport.height !== now.viewport.height || scrolled(was, now, from.scrollParentId)) return null;
  const under = (p: Platform): boolean => y !== null && standable(p) && Math.abs(p.rect.y - y) <= SAME_TOP_PX && segmentAt(p, x, 1) >= 0;
  const ledges = (): Platform[] => (now.ledges ?? []).map((q) => levelAt(q, x));
  const at = footing(now, on, x);
  // 那块没了（删掉了一条，下面的顶上来）：原地有别的站得住就站那块上，没有的照平常脚下没了算
  if (!at) {
    const next = (p: Platform): boolean => p.semantic !== 'edge' && under(p);
    const to = now.platforms.find(next) ?? ledges().find(next) ?? null;
    return to && { to, alone: false };
  }
  if (at.isFixed) return null;
  // 歪着的只往旁边挪，x 处的高低也跟着变：挪了多远看整个外框，不看那一点
  const [a, b] = [frameOf(now, at), frameOf(was, from)];
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const carried = Math.abs(carryX(x, spanOf(was, from), at, now, 0) - x);
  if (carried + Math.abs(at.rect.y - from.rect.y) < far) return null;
  // 在原处歪过去、转正了：中心没怎么动，脚跟着那条边走就是
  if ((at.topLine ?? from.topLine) && Math.abs(dx + (a.width - b.width) / 2) + Math.abs(dy + (a.height - b.height) / 2) < far) return null;
  const beneath = y !== null && at.topLine !== undefined && standable(at) && Math.abs(dy) <= SAME_TOP_PX && segmentAt(at, x, 1) >= 0;
  if (under(at) || beneath) return { to: at, alone: false };
  // 它自己里头的东西不算换上来的：整张卡片往上让了一截，不留在原处、半截插在卡片里
  const here = (p: Platform): boolean => p.id !== on && p.semantic !== 'edge' && !within(p.rect, a) && under(p);
  const to = now.platforms.find(here) ?? ledges().find(here) ?? null;
  let [others, movers, together, passed] = [0, 0, 0, false];
  for (const p of now.platforms) {
    if (p.id === on || p.semantic === 'edge' || p.isFixed) continue;
    const q = findPlatform(was, p.id)?.rect;
    if (!q || within(q, b) || within(b, q)) continue;
    others++;
    // 一动没动的（页头上的按钮、钉在原处的图标）不算跟它不一样
    if (Math.abs(p.rect.x - q.x) + Math.abs(p.rect.y - q.y) > TOGETHER_PX) movers++;
    if (Math.abs(p.rect.x - q.x - dx) <= TOGETHER_PX && Math.abs(p.rect.y - q.y - dy) <= TOGETHER_PX) together++;
    passed ||= over(q, b) && over(p.rect, a) && (q.y - b.y) * (p.rect.y - a.y) < 0;
  }
  // 两头都挪了老远才是去了别处；只有一头动，是被挤窄了。一张别的都没有，说不准
  const gone = carried >= far * 2 && Math.min(Math.abs(dx), Math.abs(dx + a.width - b.width)) >= far * 2;
  return { to, alone: others > 0 && together * 2 <= movers && (passed || gone) };
}

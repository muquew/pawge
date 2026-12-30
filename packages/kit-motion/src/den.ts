import type { PageSnapshot, Rect2D } from '@pawge/contracts';
import { clipOf } from './bed.js';
import { cutOut, findPlatform, HEAD_CUT_PX, isBox, segmentAt, withHeadroom, type Platform } from './surfaces.js';

type Occluder = PageSnapshot['occluders'][number];

/** 躲在卡片上沿后面偷看的身段（像素） */
export interface PeekBody {
  /** 整个身子画出来有多高 */
  readonly tall: number;
  /** 画出来的半身宽 */
  readonly half: number;
  /** 偷看时从上沿露出来的有多高 */
  readonly show: number;
}

/**
 * 从这张卡片的上沿后面探头的地方：离 x 最近、露出来的那点头不挡字的一点。身子藏在卡片后面，上面只要空得下一个头，
 * 所以紧挨着标题、挤在一列里的卡片也行，不必站得下整个身子。压着上一张卡片的下边不要紧：头本来就在它前面。
 * 没有外框的字块（看不见边）、比身子矮的、大半在画面外面（或者它那个内层滚动区外面）的卡片不行；圆角那一截也不去，肩膀会露在圆角外面
 */
export function peekSpot(page: PageSnapshot, card: Occluder, body: PeekBody, x: number, visible: Rect2D, free: (x: number) => boolean): { readonly p: Platform; readonly x: number } | null {
  const raw = findPlatform(page, card.id);
  if (!raw || card.alwaysFront || !isBox(raw) || raw.framed === false || card.rect.height < body.tall) return null;
  const pane = clipOf(page, raw);
  const top = Math.max(visible.y, pane?.y ?? -Infinity);
  const bottom = Math.min(visible.y + visible.height, pane ? pane.y + pane.height : Infinity);
  if (raw.rect.y - body.show < top || raw.rect.y + body.tall > bottom) return null;
  const p = headRoom(page, card.id, body);
  const lo = Math.max(card.rect.x + card.borderRadius, visible.x) + body.half;
  const hi = Math.min(card.rect.x + card.rect.width - card.borderRadius, visible.x + visible.width) - body.half;
  let best: number | null = null;
  for (const [a, b] of p?.walkableSegments ?? []) {
    const [x0, x1] = [Math.max(a, lo), Math.min(b, hi)];
    if (x0 > x1) continue;
    const at = Math.min(x1, Math.max(x0, x));
    if (free(at) && (best === null || Math.abs(at - x) < Math.abs(best - x))) best = at;
  }
  return best === null ? null : { p: raw, x: best };
}

/** 这张卡片的上沿，只留下探着头也不挡字的几截。紧挨在上面、总盖在它前面的一条（正文栏底下的面包屑）那儿也不去：头会被切掉半边 */
function headRoom(page: PageSnapshot, id: Platform['id'], body: PeekBody): Platform | null {
  const p = findPlatform(withHeadroom(page, body.show, body.half, true), id);
  if (!p) return null;
  const top = p.rect.y;
  const fronts = page.occluders.filter((o) => o.alwaysFront && o.id !== id && o.rect.y < top - 1 && o.rect.y + o.rect.height > top - body.show + HEAD_CUT_PX);
  return { ...p, walkableSegments: cutOut(p.walkableSegments, fronts.map(({ rect: r }) => [r.x - body.half, r.x + r.width + body.half] as const)) };
}

/** 从 x 处探着的头这会儿挡不挡字：躲着的时候页面上可能又冒出一行字来 */
export function headFits(page: PageSnapshot, id: Platform['id'], body: PeekBody, x: number): boolean {
  const p = headRoom(page, id, body);
  return p !== null && segmentAt(p, x, 1) >= 0;
}

/** 脚在 (x, y) 时，身子有没有挡在这张卡片前面：挡着就不能从那儿躲到它后面去，也不能从它后面出来站到那儿，不然身子凭空少一截、多一截 */
export function inFrontOf(card: Rect2D, x: number, y: number, body: PeekBody): boolean {
  return x + body.half > card.x && x - body.half < card.x + card.width && y > card.y + 1 && y - body.tall < card.y + card.height - 1;
}

/** 从卡片后面跳出来（或跳进去）的一段弧线，走了 u（0–1）时的位置：两头钉在起点、终点上，页面滚着也落得准；中间高出 rise */
export function arcAt(from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }, rise: number, u: number): { x: number; y: number } {
  return { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u - 4 * rise * u * (1 - u) };
}

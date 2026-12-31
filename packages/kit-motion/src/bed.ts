import type { EntityId, PageSnapshot, Rect2D } from '@pawge/contracts';
import { findPlatform, levelAt, topAt, type Platform } from './surfaces.js';

/** 台面的横向范围；left 是它所在的一层层滚动区这会儿一共往右滚了多少 */
export interface Span {
  readonly x: number;
  readonly width: number;
  readonly left: number;
}

/** 台面这一头离裁剪框的边这么近，就当是被框切掉的（内层滚动区把它滚出去了一截），不是台面自己的边 */
const CLIPPED_PX = 1;
/** 床不见了、可它该在的地方就在画面里：等这么久（秒）还没有，才算真没了（页面重建节点、重新扫描时会空一两帧） */
const LOST_SEC = 0.4;
/** 从画外滚回来、感知还没重新认出它：慢设备上要多等一会儿 */
const LOST_ON_RETURN_SEC = 1.5;
/** 床面离页头、底部条的边这么近，也算在它们后面：贴着边的那一线感知量不准 */
const BEHIND_PX = 4;
/** 换了节点的同一张卡片：顶边差在这么多以内 */
const SAME_TOP_PX = 4;

/** 台面所在的滚动区（感知给的裁剪框）；没有就是 null */
export function clipOf(page: PageSnapshot | null, p: { readonly scrollParentId: EntityId | null }): Rect2D | null {
  if (p.scrollParentId === null) return null;
  return page?.scrollContainers.find((c) => c.id === p.scrollParentId)?.clipRect ?? null;
}

export function spanOf(page: PageSnapshot | null, p: Platform): Span {
  let left = 0;
  for (let id = p.scrollParentId, depth = 0; page && id !== null && depth < 16; depth++) {
    const at: EntityId = id;
    const c = page.scrollContainers.find((q) => q.id === at);
    left += c?.scrollLeft ?? 0;
    id = c?.parentId ?? null;
  }
  return { x: p.rect.x, width: p.rect.width, left };
}

/**
 * 脚下的台面挪了、宽窄变了：站在 x 的身子跟着挪到哪儿。
 * 两头动得不一样多时，跟着动得少的那一头（窗口拉窄、边栏展开时，页面往往只有一头在动；两头一起往里收就留在原地），
 * 再收进台面里（inset：离两头至少这么远）。只看原来和现在，不看中间怎么变过来的：页面变回原样，人也回到原处。
 * 滚动区横着滚的时候，被框切掉的那一头不算数：它停在框边上，动的是另一头
 */
export function carryX(x: number, was: Span, now: Platform, page: PageSnapshot | null, inset: number): number {
  const { x: left, width } = now.rect;
  const right = left + width;
  const wasRight = was.x + was.width;
  const dl = left - was.x;
  const dr = right - wasRight;
  const slid = was.left - spanOf(page, now).left;
  const clip = slid === 0 ? null : clipOf(page, now);
  const cutLeft = clip !== null && Math.min(left, was.x) <= clip.x + CLIPPED_PX;
  const cutRight = clip !== null && Math.max(right, wasRight) >= clip.x + clip.width - CLIPPED_PX;
  const same = Math.abs(width - was.width) < 0.5;
  const moved = Math.abs(dl) + Math.abs(dr);
  const by = cutLeft && cutRight ? slid : cutLeft ? dr : cutRight || same ? dl : (dl * Math.abs(dr) + dr * Math.abs(dl)) / moved;
  // 原来就让框切在外面的（睡着滚出去了）留在外面；没切掉的那一头才往里收
  if (x < was.x || x > wasRight || (same && !cutLeft && !cutRight)) return x + by;
  const pad = Math.min(inset, width / 2);
  return Math.min(Math.max(x + by, cutLeft ? -Infinity : left + pad), cutRight ? Infinity : right - pad);
}

/** 一帧里滚动带来的位移：整页滚动加上它所在的一层层滚动区 */
interface Scroll {
  readonly y: number | null;
  readonly chain: ReadonlyMap<EntityId, { readonly top: number; readonly left: number }>;
}

function scrollOf(page: PageSnapshot, parent: EntityId | null): Scroll {
  const chain = new Map<EntityId, { top: number; left: number }>();
  for (let id = parent; id !== null && !chain.has(id); ) {
    const c = page.scrollContainers.find((q) => q.id === id);
    if (!c) break;
    chain.set(id, { top: c.scrollTop, left: c.scrollLeft });
    id = c.parentId;
  }
  return { y: page.scrollY ?? null, chain };
}

/**
 * 睡着的身子躺在哪儿：一块台面上的一个点。页面怎么滚、怎么改版，它都跟着这张床走，绝不自己换到别处。
 * 床滚出了感知的范围，按页面滚过的距离记着它在哪儿，滚回来原样还在；节点重建了，认同一个位置上的那块。
 * 只有该看得见它、却找不到它了，才算没了（gone）
 */
export class Bed {
  /** 台面没了、在同一处认出另一块时会换；null 是页面上一块台面都没有时的屏幕底边 */
  id: EntityId | null;
  x: number;
  y: number;
  /** 床没了：该把它叫醒了 */
  gone = false;
  /** 从画外滚回来、还没重新认出来：先别画，免得躺在别的东西上 */
  hidden = false;
  /** 躺下时它在哪儿、台面有多宽：台面变宽变窄都从这儿算起 */
  #home: { readonly x: number; readonly span: Span };
  /** 台面最近一次量到的横向范围，和它在哪个滚动区里 */
  #span: Span;
  #parent: EntityId | null;
  #fixed: boolean;
  #scroll: Scroll;
  /** 躺下时离滚动区四边多远（左、右、上）：身子本来就伸出框外的那一点照样画，滚起来才慢慢收进去 */
  #edges: { readonly l: number; readonly r: number; readonly t: number } | null;
  #lost = 0;
  /** 上一帧快照里有没有它 */
  #present = true;

  constructor(page: PageSnapshot, id: EntityId | null, x: number, y: number, p: Platform | null = findPlatform(page, id)) {
    this.id = id;
    this.x = x;
    this.y = y;
    this.#span = p ? spanOf(page, p) : { x, width: 0, left: 0 };
    this.#home = { x, span: this.#span };
    this.#parent = p?.scrollParentId ?? null;
    this.#fixed = p?.isFixed ?? true;
    this.#scroll = scrollOf(page, this.#parent);
    this.#edges = this.#edgesOf(page);
  }

  #edgesOf(page: PageSnapshot): { readonly l: number; readonly r: number; readonly t: number } | null {
    const c = this.clip(page);
    return c && { l: this.x - c.x, r: c.x + c.width - this.x, t: this.y - c.y };
  }

  /**
   * 身子能画在哪个框里（above、half：画出来的身子从床面往上多高、左右各多宽）；直接躺在页面上时为 null，不裁。
   * 滚动区里的东西滚出框就看不见了，睡在上面的身子也一样，不露在页头、工具栏前面
   */
  window(page: PageSnapshot, above: number, half: number): Rect2D | null {
    if (this.hidden) return { x: 0, y: 0, width: 0, height: 0 };
    const c = this.clip(page);
    const was = this.#edges;
    const now = this.#edgesOf(page);
    if (!c || !was || !now) return null;
    // 原来伸出去多少，减掉往那边滚了多少
    const out = (need: number, start: number, at: number): number => Math.max(0, Math.max(0, need - start) - Math.max(0, start - at));
    const l = out(half, was.l, now.l);
    const r = out(half, was.r, now.r);
    const t = out(above, was.t, now.t);
    return { x: c.x - l, y: c.y - t, width: c.width + l + r, height: c.height + t };
  }

  /** 台面和躺下时不一样宽了 */
  get resized(): boolean {
    return Math.abs(this.#span.width - this.#home.span.width) >= 0.5;
  }

  /** 台面这会儿的横向范围 */
  get span(): Span {
    return this.#span;
  }

  /** 它在不在这个滚动区里（一层套一层的也算） */
  isIn(pane: EntityId): boolean {
    return this.#scroll.chain.has(pane);
  }

  /** 它躺在内层滚动区里时那个区域的框；直接躺在页面上时为 null */
  clip(page: PageSnapshot): Rect2D | null {
    return clipOf(page, { scrollParentId: this.#parent });
  }

  /** 跟上这一帧的页面。view：看得见的窗口；inset：离台面两头至少多远 */
  follow(page: PageSnapshot, dt: number, view: Rect2D, inset: number): void {
    const was = this.#scroll;
    this.#scroll = scrollOf(page, this.#parent);
    let dx = 0;
    let dy = !this.#fixed && was.y !== null && this.#scroll.y !== null ? was.y - this.#scroll.y : 0;
    for (const [id, at] of this.#scroll.chain) {
      const before = was.chain.get(id);
      if (!before) continue;
      dx += before.left - at.left;
      dy += before.top - at.top;
    }
    const y = this.y + dy;
    const p = findPlatform(page, this.id) ?? this.#sameSpot(page, this.x + dx, y);
    if (p) {
      const clip = clipOf(page, p);
      this.x = carryX(this.#home.x, this.#home.span, p, page, inset);
      // 顶边让滚动区切掉了：量到的是框的边，床其实已经滚到框外面去了，按滚过的距离算
      this.y = clip !== null && p.rect.y <= clip.y + CLIPPED_PX && y < clip.y ? y : topAt(p, this.x);
      this.#span = spanOf(page, p);
      if (p.id !== this.id || p.scrollParentId !== this.#parent) {
        this.id = p.id;
        this.#parent = p.scrollParentId;
        this.#scroll = scrollOf(page, this.#parent);
        this.#edges = this.#edgesOf(page);
      }
      this.#fixed = p.isFixed;
      this.#lost = 0;
      this.#present = true;
      this.hidden = false;
      return;
    }
    this.x += dx;
    this.y = y;
    this.#span = { x: this.#span.x + dx, width: this.#span.width, left: this.#span.left - dx };
    if (this.id === null) return;
    const clip = this.clip(page);
    // 床滑到了吸顶页头、底部条后面：本来就看不见，不算没了
    const behind = page.occluders.some((o) => o.alwaysFront && inside(this.x, this.y, { x: o.rect.x, y: o.rect.y - BEHIND_PX, width: o.rect.width, height: o.rect.height + 2 * BEHIND_PX }));
    const due = !behind && inside(this.x, this.y, view) && (clip === null || inside(this.x, this.y, clip));
    if (!due) {
      this.#present = false;
      this.#lost = 0;
      this.hidden = false;
      return;
    }
    this.hidden = !this.#present;
    this.#lost += dt;
    if (this.#lost >= (this.#present ? LOST_SEC : LOST_ON_RETURN_SEC)) this.gone = true;
  }

  /** 同一处的另一块台面：框架把卡片重建了一遍、换了节点，人眼看着还是那张床。装着这张床的滚动区不算 */
  #sameSpot(page: PageSnapshot, x: number, y: number): Platform | null {
    let best: Platform | null = null;
    const off = (p: Platform): number => Math.abs(p.rect.y - y) * 50 + Math.abs(p.rect.width - this.#span.width) + Math.abs(p.rect.x - this.#span.x);
    for (const p of [...page.platforms, ...(page.ledges ?? []).map((q) => levelAt(q, x))]) {
      if (this.#scroll.chain.has(p.id) || p.semantic === 'edge' || p.perch === 'never' || p.framed === false || Math.abs(p.rect.y - y) > SAME_TOP_PX || x < p.rect.x || x > p.rect.x + p.rect.width) continue;
      if (!best || off(p) < off(best)) best = p;
    }
    return best;
  }
}

function inside(x: number, y: number, r: Rect2D): boolean {
  return x >= r.x && x <= r.x + r.width && y > r.y + 1 && y < r.y + r.height - 1;
}

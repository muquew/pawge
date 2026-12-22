import type { EntityId, PageSnapshot, PlatformMaterial, PlatformSemantic, Rect2D } from '@pawge/contracts';
import { MIN_SEGMENT_PX } from './constants.js';

type AvoidReason = PageSnapshot['avoidZones'][number]['reason'];
type DomCaps = PageSnapshot['platforms'][number]['domCapabilities'];

export interface MutRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const INFINITE_CLIP: Rect2D = Object.freeze({ x: -1e7, y: -1e7, width: 2e7, height: 2e7 });

export interface PlatformInfo {
  readonly semantic: PlatformSemantic;
  readonly material: PlatformMaterial;
  readonly materialSource: 'inferred' | 'declared' | 'fallback';
  readonly surfaceColor: readonly [number, number, number, number];
  readonly borderRadius: number;
  readonly perch: 'preferred' | 'normal' | 'never';
  readonly hostCue: string | null;
  readonly domCapabilities: DomCaps;
  readonly climbable: boolean;
  /**
   * 纯文字块（标题、段落、列表项……自身没有底色、边框、阴影）：字实际占的范围，相对元素框左上角。
   * 这类元素的盒子在页面上看不见，所以台面只算字：站立段是第一行字的左右、顶边是第一行字的上沿，也不能当墙爬；
   * 否则宠物会走到短标题右边的空白上、沿段落两侧看不见的墙往上爬。null 表示照元素框算（有可见外框，或量不出字）
   */
  readonly ink: Ink | null;
  /**
   * 纯文字块的字够大（大标题）：站在第一行字上读得出是站在字上。正文、小标题那样的细字撑不住比它高好几倍的宠物，
   * 站上去看着是悬在空中（脚下没有可见的边），只当“字”让开，不当台面。有可见外框（ink 为 null）的不看这一项
   */
  readonly ledge: boolean;
}

/** 字的范围（相对元素框左上角）：整块 l / t / r / b，第一行 fl / fr */
export interface Ink {
  readonly l: number;
  readonly t: number;
  readonly r: number;
  readonly b: number;
  readonly fl: number;
  readonly fr: number;
  /** 整个框都算（贴着外层上沿的工具条），重测时按新框记，不去量里面的字 */
  readonly whole?: boolean;
}

/** 元素框加上字的范围：返回字的外框（视口坐标）与第一行的左右 */
export function inkBox(layout: Rect2D, ink: Ink): { readonly rect: Rect2D; readonly x0: number; readonly x1: number } {
  return {
    rect: { x: layout.x + ink.l, y: layout.y + ink.t, width: ink.r - ink.l, height: ink.b - ink.t },
    x0: layout.x + ink.fl,
    x1: layout.x + ink.fr,
  };
}

/** 从一组区间里挖掉 [a, b]，丢掉短于 min 的碎段 */
export function subtractSpan(segs: ReadonlyArray<readonly [number, number]>, a: number, b: number, min: number): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [];
  for (const [x0, x1] of segs) {
    if (b <= x0 || a >= x1) {
      out.push([x0, x1]);
      continue;
    }
    if (a - x0 >= min) out.push([x0, a]);
    if (x1 - b >= min) out.push([b, x1]);
  }
  return out;
}

export interface OccluderInfo {
  readonly zOrder: number;
  readonly alwaysFront: boolean;
  readonly borderRadius: number;
}

/** 滚动或裁剪容器（overflow 非 visible）：构成滚动树（蓝图 4.2 第 1 条） */
export interface Scroller {
  readonly id: EntityId;
  readonly ref: WeakRef<Element>;
  readonly parent: Scroller | null;
  readonly fixed: boolean;
  /** 边框盒的当前视口坐标 */
  readonly layout: MutRect;
  /** 内容可见区相对边框盒的偏移与尺寸（clientLeft/Top/Width/Height） */
  inset: { l: number; t: number; w: number; h: number };
  scrollLeft: number;
  scrollTop: number;
  /** 与全部祖先求交后的可见裁剪框 */
  clip: Rect2D;
  /** 真正可滚动（overflow auto/scroll），只裁剪的容器不监听滚动 */
  readonly scrollable: boolean;
  readonly children: Set<Scroller>;
  readonly entities: Set<Entity>;
  scrollDirty: boolean;
}

export interface Entity {
  readonly id: EntityId;
  readonly ref: WeakRef<Element>;
  scrollParent: Scroller | null;
  readonly layout: MutRect;
  fixed: boolean;
  sticky: boolean;
  platform: PlatformInfo | null;
  /**
   * 当不了台面的字（太窄、太矮，或不是段落类标签又没有外框）：字的范围，相对元素框左上角。
   * 只用来让宠物的身子和气泡别压住它（PageSnapshot.bareText），不站、不当目标
   */
  bareText: Ink | null;
  occluder: OccluderInfo | null;
  avoid: AvoidReason | null;
  near: boolean;
  dirty: boolean;
  /** 所在的最近 sticky 祖先实体：它吸附时额外的位移要带给子树 */
  stickyHost: Entity | null;
  /** 最近一次测量所在的扫描代数，用来淘汰本轮没再见到的实体 */
  seenPass: number;
}

export function intersect(a: Rect2D, b: Rect2D): Rect2D {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.width, b.x + b.width);
  const btm = Math.min(a.y + a.height, b.y + b.height);
  return { x, y, width: Math.max(0, r - x), height: Math.max(0, btm - y) };
}

export function clipOf(s: Scroller | null): Rect2D {
  return s ? s.clip : INFINITE_CLIP;
}

export function recomputeClip(s: Scroller): void {
  const own: Rect2D = { x: s.layout.x + s.inset.l, y: s.layout.y + s.inset.t, width: s.inset.w, height: s.inset.h };
  s.clip = intersect(clipOf(s.parent), own);
  for (const c of s.children) recomputeClip(c);
}

/** 沿滚动树把位移传播到子树内全部非 fixed 的实体与子容器（O(k)，蓝图 4.2 第 1 条） */
export function translateSubtree(s: Scroller, dx: number, dy: number): void {
  for (const e of s.entities) {
    if (e.fixed) continue;
    e.layout.x -= dx;
    e.layout.y -= dy;
  }
  for (const c of s.children) {
    if (c.fixed) continue;
    c.layout.x -= dx;
    c.layout.y -= dy;
    translateSubtree(c, dx, dy);
  }
}

/** 平台顶边与祖先裁剪求交后的可站立段；顶边被裁掉时为空（滚入遮罩后外露段即时归零） */
export function walkableSegments(visible: Rect2D, layout: Rect2D, clip: Rect2D, radius: number): Array<readonly [number, number]> {
  const top = layout.y;
  if (top < clip.y - 0.5 || top > clip.y + clip.height + 0.5 || visible.width <= 0) return [];
  const inset = Math.min(radius, layout.width / 4);
  const x0 = Math.max(layout.x + inset, clip.x);
  const x1 = Math.min(layout.x + layout.width - inset, clip.x + clip.width);
  return x1 - x0 >= MIN_SEGMENT_PX ? [[x0, x1]] : [];
}

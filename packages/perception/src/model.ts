import type { EntityId, PageSnapshot, PlatformMaterial, PlatformSemantic, Rect2D } from '@pawge/contracts';
import { MIN_SEGMENT_PX, WIDGET_CORNER_PX } from './constants.js';
import type { EdgeRuns, Lid, ProbeProgress, VisibleEdges } from './edges.js';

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
  /** 按样式粗算它画没画出一个和周围分得开的框（edges.ts showsBox）；进了画面以逐点核对的结果（Entity.edges）为准 */
  readonly boxed: boolean;
  /** 自己画了框的：两侧、下沿画没画（edges.ts drawnEdges）；没自己画框的不知道，null */
  readonly drawn: { readonly sides: boolean; readonly bottom: boolean } | null;
  /**
   * 纯文字块（标题、段落、列表项……自身没有底色、边框、阴影）：字实际占的范围，相对元素框左上角。
   * 这类元素的盒子在页面上看不见：不当台面站（脚下没有可见的边，站上去是悬在字上），也不能当墙爬；
   * 快照里的 rect 只是字的外框，身子、气泡照它让开。null 表示照元素框算（有可见外框）
   */
  readonly ink: Ink | null;
  /** 有外框的代码块里字实际占的范围：四周的留白、短的末行后面没有字，身子伸过去不算挡字（PageSnapshot.lines） */
  readonly inner: Ink | null;
}

/** 字的范围（相对元素框左上角）：整块 l / t / r / b，第一行 fl / fr，最后一行的左右 ll / lr 和顶边 lt */
export interface Ink {
  readonly l: number;
  readonly t: number;
  readonly r: number;
  readonly b: number;
  readonly fl: number;
  readonly fr: number;
  readonly ll: number;
  readonly lr: number;
  readonly lt: number;
  /** 整个框都算（贴着外层上沿的工具条），重测时按新框记，不去量里面的字 */
  readonly whole?: boolean;
  /** 中间夹着分隔线、别的块，或者一行当中空着一大截（标题和行尾的 “#”）：隔开的各是一段，段与段之间没有字（上面的 l / t / r / b 仍是整个外框） */
  readonly runs?: readonly Ink[];
}

/** 元素框加上字的范围：返回字的外框（视口坐标）与第一行的左右 */
export function inkBox(layout: Rect2D, ink: Ink): { readonly rect: Rect2D; readonly x0: number; readonly x1: number } {
  return {
    rect: { x: layout.x + ink.l, y: layout.y + ink.t, width: ink.r - ink.l, height: ink.b - ink.t },
    x0: layout.x + ink.fl,
    x1: layout.x + ink.fr,
  };
}

/** 最后一行比整块短这么多（px）才单独算 */
const SHORT_LINE_PX = 24;

/** 字实际占的几块（视口坐标）：最后一行明显短的，拆成“末行以上”和“末行”；不用拆就是一整块 */
export function inkRects(layout: Rect2D, ink: Ink): Rect2D[] {
  if (ink.runs) return ink.runs.flatMap((q) => inkRects(layout, q));
  const whole = inkBox(layout, ink).rect;
  if (ink.lt - ink.t < 8 || ink.r - ink.l - (ink.lr - ink.ll) < SHORT_LINE_PX) return [whole];
  return [
    { x: whole.x, y: whole.y, width: whole.width, height: ink.lt - ink.t },
    { x: layout.x + ink.ll, y: layout.y + ink.lt, width: ink.lr - ink.ll, height: ink.b - ink.lt },
  ];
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

/** 台面只留下上沿看得见的那几段（runs 相对元素框左边） */
export function visibleSegments(segs: ReadonlyArray<readonly [number, number]>, runs: EdgeRuns, left: number): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [];
  for (const [a, b] of segs) {
    for (const [r0, r1] of runs) {
      const x0 = Math.max(a, left + r0);
      const x1 = Math.min(b, left + r1);
      if (x1 - x0 >= MIN_SEGMENT_PX) out.push([x0, x1]);
    }
  }
  return out;
}

/** 只有访客放才站的上沿长什么样（扫描时认出来的） */
export interface LedgeLook {
  readonly semantic: PlatformSemantic;
  readonly material: PlatformMaterial;
  readonly materialSource: 'inferred' | 'declared' | 'fallback';
  readonly surfaceColor: readonly [number, number, number, number];
  readonly borderRadius: number;
  /** 自己画了框（底色、描边、投影）；没画的是图片、视频、嵌进来的页面，要看它这会儿画没画出东西来 */
  readonly boxed: boolean;
}

/**
 * 看得见上沿、宠物自己却不会去站的（PageSnapshot.ledges）：记在元素自己的 Entity 上，位置跟着它走；
 * 看不看得见另外核对（EdgeProbe.ledge），不动台面那一份
 */
export interface Ledge extends LedgeLook {
  /** 上沿哪几段看得见；null 表示还没核对过 */
  edges: EdgeRuns | null;
  /** 先前看得见、这会儿让别的东西盖住了的几截 */
  lids: ReadonlyArray<Lid>;
  stale: boolean;
  /** 上一次核对的时刻，0 是一次都没轮到 */
  at: number;
  readonly progress: ProbeProgress;
  readonly seenPass: number;
}

export interface OccluderInfo {
  readonly zOrder: number;
  readonly alwaysFront: boolean;
  readonly borderRadius: number;
}

/** 滚动或裁剪容器（overflow 非 visible）：构成滚动树（蓝图 4.2 第 1 条） */
export interface Scroller {
  /** 顶替了被换掉的元素时跟着换（同 Entity.id） */
  id: EntityId;
  readonly ref: WeakRef<Element>;
  readonly parent: Scroller | null;
  readonly fixed: boolean;
  /** 边框盒的当前视口坐标 */
  readonly layout: MutRect;
  /** 内容可见区相对边框盒的偏移与尺寸（clientLeft/Top/Width/Height） */
  inset: { l: number; t: number; w: number; h: number };
  scrollLeft: number;
  scrollTop: number;
  /** 里面的 1px 在屏幕上是多少（外面有缩放时不是 1）：滚动距离、内容区尺寸是缩放前的数，位置是缩放后的 */
  scale: number;
  /** 与全部祖先求交后的可见裁剪框 */
  clip: Rect2D;
  /** 真正可滚动（overflow auto/scroll），只裁剪的容器不监听滚动 */
  readonly scrollable: boolean;
  /** 里面的东西滚得走（内容比框高出不少，见 STILL_SCROLL_RATIO） */
  scrolls: boolean;
  readonly children: Set<Scroller>;
  readonly entities: Set<Entity>;
  scrollDirty: boolean;
}

export interface Entity {
  /** 顶替了被换掉的元素时跟着换成它的 id（Perception.#handOver） */
  id: EntityId;
  /**
   * 不是元素自己，是它的下沿：大图、整段底色的下边缘，下面一段常常没有自己的框，那道看得见的边谁也不认领。
   * 单独算一块一道线厚的台面，layout 是那道线；没有对应的元素，不当技能目标
   */
  readonly foot: boolean;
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
  bareText: ReadonlyArray<Ink> | null;
  /** bareText 只量了元素自己直接写着的字（高的容器），里面的块各记各的 */
  bareLoose: boolean;
  /** bareText 是整张的图表、画布，不是一个个字（见 PageSnapshot.backdrops） */
  chart: boolean;
  occluder: OccluderInfo | null;
  avoid: AvoidReason | null;
  ledge: Ledge | null;
  /** 只为 ledge 登记的：别的什么都不是，核对别的台面的边时也不管它 */
  ledgeOnly: boolean;
  /** 只让开底角上的一块，不是整个框（看不见里面的透明大框）：哪一边的角 */
  avoidCorner: 'left' | 'right' | null;
  /** 上沿和两侧哪些看得见（进了画面才核对得出，见 edges.ts）；null 表示还没核对过 */
  edges: VisibleEdges | null;
  /** 核对之后它或它周围变过，要再核对；上一次的结果在那之前照用 */
  edgesStale: boolean;
  /** 上一次核对完的时刻 */
  edgesAt: number;
  /** 这一次核对到哪一点了 */
  readonly edgesProgress: ProbeProgress;
  /** 什么时候登记的；顶替了别的元素时算它的 */
  bornAt: number;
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

/** 框的一个底角：WIDGET_CORNER_PX 见方，框比它小就是整个框 */
export function cornerRect(r: Rect2D, side: 'left' | 'right'): Rect2D {
  const width = Math.min(r.width, WIDGET_CORNER_PX);
  const height = Math.min(r.height, WIDGET_CORNER_PX);
  return { x: side === 'left' ? r.x : r.x + r.width - width, y: r.y + r.height - height, width, height };
}

export function clipOf(s: Scroller | null): Rect2D {
  return s ? s.clip : INFINITE_CLIP;
}

export function recomputeClip(s: Scroller): void {
  const own: Rect2D = { x: s.layout.x + s.inset.l, y: s.layout.y + s.inset.t, width: s.inset.w, height: s.inset.h };
  s.clip = intersect(clipOf(s.parent), own);
  for (const c of s.children) recomputeClip(c);
}

/** 元素已经离开页面，记录还没来得及清 */
export function left(e: Entity): boolean {
  return e.ref.deref()?.isConnected !== true;
}

/** 沿滚动树把位移传播到子树内全部非 fixed、还在页面上的实体与子容器（O(k)，蓝图 4.2 第 1 条） */
export function translateSubtree(s: Scroller, dx: number, dy: number): void {
  for (const e of s.entities) {
    if (e.fixed || left(e)) continue;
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

/** 圆角这一头，弧线比顶边低过 3px 的那一截有多宽：再往外脚下就悬空了 */
export function arcInset(radius: number): number {
  const drop = 3;
  return Math.max(0, radius - Math.sqrt(Math.max(0, 2 * drop * radius - drop * drop)));
}

/** 圆角这一头不能站多宽：小圆角整个让开；大圆角（圆形头像、胶囊）让到弧线只比顶低 3px 的地方 */
export function cornerInset(radius: number): number {
  return Math.max(Math.min(radius, 12), arcInset(radius));
}

/** 平台顶边与祖先裁剪求交后的可站立段；顶边被裁掉时为空（滚入遮罩后外露段即时归零） */
export function walkableSegments(visible: Rect2D, layout: Rect2D, clip: Rect2D, radius: number, inset: number = cornerInset(radius)): Array<readonly [number, number]> {
  const top = layout.y;
  if (top < clip.y - 0.5 || top > clip.y + clip.height + 0.5 || visible.width <= 0) return [];
  const x0 = Math.max(layout.x + inset, clip.x);
  const x1 = Math.min(layout.x + layout.width - inset, clip.x + clip.width);
  return x1 - x0 >= MIN_SEGMENT_PX ? [[x0, x1]] : [];
}

import type { EntityId } from '@pawge/contracts';
import { parentAcrossShadow } from './classify.js';
import { FOLLOW_MAX_MS, FOLLOW_READS, POKE_MS, POKE_READS } from './constants.js';
import { recomputeClip, type Entity, type MutRect, type Scroller } from './model.js';
import { footOf } from './scanner.js';

/** 会挪动盒子的过渡属性；动画结束事件不说动了哪些属性，一律当作挪动过 */
export const BOX_PROPERTY: RegExp = /^(transform|translate|rotate|scale|top|left|right|bottom|inset|margin|padding|width|height|font-size|line-height|letter-spacing)/;

/** 一帧里最多记这么多个刚开始动的：没人要快照时不一直攒着 */
const FOLLOW_MAX_FRESH = 256;
/** 一帧里要问的不多，一个个问；多了就问一回整个文档：正动着的越多，单问一个越慢，几百个一起淡入时能卡住一两百毫秒 */
const ASK_EACH = 8;
/** 挨着外层重新量时，每这么多样量在一起 */
const RESYNC_TOGETHER = 8;
/** 位置差到这么多才算挪了（亚像素取整不算） */
const MOVED_PX = 0.5;

export interface FollowWorld {
  readonly entities: ReadonlyMap<EntityId, Entity>;
  readonly scrollers: ReadonlyMap<EntityId, Scroller>;
  readonly byElement: WeakMap<Element, Entity>;
  /** 核对过、有一截站得住的（宠物自己站的、访客放的都算） */
  readonly stands: (e: Entity) => boolean;
  readonly isFrozen: (id: EntityId) => boolean;
  readonly isFixed: (el: Element) => boolean;
  readonly viewport: () => { readonly width: number; readonly height: number };
}

/** 跟着动的一样东西：台面、上沿、字、回避区，或者一层裁剪容器 */
interface Rider {
  readonly of: Track;
  readonly el: Element;
  readonly entity: Entity | null;
  readonly scroller: Scroller | null;
  readonly layout: MutRect;
  /** 从它往外到正在动的那个元素（含），中间隔着的几层滚动区：里面滚了多少另外算 */
  readonly inner: readonly Scroller[];
  /** 相对正在动的那个元素左上角在哪儿；null 是还没量出来 */
  at: { readonly x: number; readonly y: number } | null;
  /** 量出 at 时正在动的那个元素多大：大小变了（缩放、撑高）里面的就不是整块平移，得自己量 */
  box: { width: number; height: number };
  /** 上一次放到哪儿 */
  x: number;
  y: number;
}

/** 正在动的一个元素 */
interface Track {
  readonly el: Element;
  until: number;
  /** 收到过一段结束：看看还有没有别的在动 */
  check: boolean;
  riders: Rider[];
  /** 里面的要自己量时量到第几个了 */
  turn: number;
}

/** 这一段会挪动盒子，而且有个头：无限循环的（一直在跳的箭头、上下浮着的卡片、走马灯）不追。`endless`：倒过来，只认这一种 */
function moves(a: Animation, endless = false): boolean {
  if (a.playState !== 'running') return false;
  const prop = (a as Partial<CSSTransition>).transitionProperty;
  if (prop !== undefined) return !endless && BOX_PROPERTY.test(prop);
  const effect = a.effect as KeyframeEffect | null;
  if (!effect || (effect.getComputedTiming().iterations === Infinity) !== endless) return false;
  return effect.getKeyframes().some((k) => Object.keys(k).some((p) => BOX_PROPERTY.test(p.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`))));
}

function moving(el: Element): boolean {
  return el.isConnected && el.getAnimations().some((a) => moves(a));
}

/** 它自己或者外面哪一层正没完没了地动着 */
function drifting(el: Element): boolean {
  for (let cur: Element | null = el; cur; cur = parentAcrossShadow(cur)) if (cur.getAnimations().some((a) => moves(a, true))) return true;
  return false;
}

/** 里面滚了多少（屏幕上的像素） */
function scrolled(inner: readonly Scroller[]): { readonly x: number; readonly y: number } {
  let [x, y] = [0, 0];
  for (const s of inner) [x, y] = [x + s.scrollLeft * s.scale, y + s.scrollTop * s.scale];
  return { x, y };
}

/**
 * 台面自己在动时，记着的位置一帧帧跟着走：过渡、动画要到结束才有变更信号，等到那时再重测，站在上面的宠物
 * 先是脚陷进卡片（或者悬空），再一下跳到位。
 * 只跟能站的东西和它外层的动；里面没有能站的、只是淡入淡出换颜色的一回也不量。每帧只量正在动的那个元素自己，里面的整块平移
 */
export class Follower {
  readonly #w: FollowWorld;
  readonly #tracks = new Map<Element, Track>();
  /** 刚开始动、还没看过里面有什么 */
  readonly #fresh = new Set<Element>();
  /** 跟着动的要重新分一遍：有新开始的、有停下的，或者刚扫过一片 */
  #regroup = false;
  #turn = 0;
  #poked: { readonly els: readonly Element[]; readonly until: number } | null = null;

  constructor(world: FollowWorld) {
    this.#w = world;
  }

  get active(): boolean {
    return this.#tracks.size > 0;
  }

  /** 开始了一段过渡、动画（只记一笔，下一帧再看） */
  started(el: Element): void {
    if (this.#fresh.size < FOLLOW_MAX_FRESH) this.#fresh.add(el);
  }

  ended(el: Element): void {
    const t = this.#tracks.get(el);
    if (t) t.check = true;
  }

  /** 鼠标、手指刚离开 `from`、碰到 `to` */
  poked(from: EventTarget | null, to: EventTarget | null, now: number): void {
    const els = [from, to].filter((t) => t instanceof Element);
    if (els.length > 0) this.#poked = { els, until: now + POKE_MS };
  }

  clear(): void {
    this.#tracks.clear();
    this.#fresh.clear();
    this.#poked = null;
  }

  /** 每帧一次，在滚动位移补完之后；返回有没有东西挪了 */
  step(now: number): boolean {
    if (this.#fresh.size === 0 && this.#tracks.size === 0 && this.#poked === null) return false;
    this.#start(now);
    let left = FOLLOW_READS - this.#look(now);
    if (this.#regroup) this.#group();
    const vp = this.#w.viewport();
    const due = [...this.#tracks.values()].filter((t) => t.riders.some((r) => r.entity && this.#w.stands(r.entity) && onScreen(r.layout, vp)));
    let changed = false;
    let done = 0;
    for (const start = this.#turn; done < due.length && left > 0; done++) {
      const t = due[(start + done) % due.length];
      if (!t) continue;
      const over = now >= t.until || (t.check && !moving(t.el));
      t.check = false;
      const read = this.#follow(t, left, vp);
      left -= read.n;
      changed ||= read.changed;
      if (over) this.#drop(t);
    }
    this.#turn = done < due.length ? this.#turn + done : 0;
    // 看不见的不量，到时候照样停
    for (const t of this.#tracks.values()) if (now >= t.until + FOLLOW_MAX_MS || !t.el.isConnected) this.#drop(t);
    return changed;
  }

  /**
   * 刚扫过一片：里面的可能重测过、多了少了，下一帧接着从那儿走。重测过的、新来的在这儿挨着外层再量一回
   * （`together`）：拿扫描那会儿量的配这会儿的外层，整段滑动就一直错着这么多
   */
  resync(): void {
    if (this.#tracks.size === 0) return;
    this.#group();
    for (const t of this.#tracks.values()) {
      const due = t.riders.filter((r) => !r.at || Math.abs(r.layout.x - r.x) > 0.01 || Math.abs(r.layout.y - r.y) > 0.01);
      if (due.length === 0 || !t.el.isConnected) continue;
      let changed = false;
      const place = (r: Rider, q: DOMRect, own: DOMRect | undefined): boolean => {
        // 正借去做动作的记着签发前的几何，不照着这会儿的样子量；刚从网页上摘掉的量不出来
        const box = !own || !r.el.isConnected || (r.entity && this.#w.isFrozen(r.entity.id)) ? r.layout : placed(r, own);
        const moved = put(r, box);
        settle(r, q, box);
        return moved;
      };
      const inside = due.filter((r) => r.el !== t.el);
      if (inside.length < due.length) {
        const q = t.el.getBoundingClientRect();
        for (const r of due) if (r.el === t.el) changed = place(r, q, q) || changed;
      }
      for (let i = 0; i < inside.length; i += RESYNC_TOGETHER) {
        const some = inside.slice(i, i + RESYNC_TOGETHER);
        const { q, inner } = together(t.el, some.map((r) => r.el));
        for (const [n, r] of some.entries()) changed = place(r, q, inner[n]) || changed;
      }
      if (changed) for (const r of t.riders) if (r.scroller) recomputeClip(r.scroller);
    }
  }

  /** 刚开始动的那些：里面（或者它自己）有登记过的东西的才看它挪不挪盒子 */
  #start(now: number): void {
    if (this.#fresh.size === 0) return;
    const holds = new Set<Element>();
    for (const e of this.#w.entities.values()) {
      for (let cur = e.ref.deref() ?? null; cur && !holds.has(cur); cur = parentAcrossShadow(cur)) holds.add(cur);
    }
    const due = new Set([...this.#fresh].filter((el) => el.isConnected && holds.has(el)));
    this.#fresh.clear();
    const until = now + FOLLOW_MAX_MS;
    if (due.size <= ASK_EACH) {
      for (const el of due) if (moving(el)) this.#track(el, until);
      return;
    }
    for (const root of new Set([...due].map((el) => el.getRootNode() as Document | ShadowRoot))) {
      for (const a of root.getAnimations()) {
        const on = a.effect as KeyframeEffect | null;
        // 整个文档的这一份里还混着伪元素的
        if (on?.target && on.pseudoElement === null && due.has(on.target) && moves(a)) this.#track(on.target, until);
      }
    }
  }

  #track(el: Element, until: number): void {
    const t = this.#tracks.get(el);
    if (t) [t.until, t.check] = [until, false];
    else {
      this.#tracks.set(el, { el, until, check: false, riders: [], turn: 0 });
      this.#regroup = true;
    }
  }

  #drop(t: Track): void {
    this.#tracks.delete(t.el);
    this.#regroup = true; // 外面那层可能还在动
  }

  /** 沿着碰过的地方往外看能站的几个挪没挪：挪了就从最外面挪了的那个跟起。返回量了几回 */
  #look(now: number): number {
    if (!this.#poked) return 0;
    const { els, until } = this.#poked;
    if (now >= until) this.#poked = null;
    const seen = new Set<Element>();
    let n = 0;
    for (const el of els) {
      let moved: Element | null = null;
      for (let cur: Element | null = el; cur && n < POKE_READS && !seen.has(cur) && !this.#tracks.has(cur); cur = parentAcrossShadow(cur)) {
        seen.add(cur);
        const e = this.#w.byElement.get(cur);
        if (e && this.#w.isFrozen(e.id)) {
          moved = null; // 外面那块正借去做动作：里面的是跟着动作偏过去的，不照着记
          break;
        }
        if (!e || !cur.isConnected || !this.#w.stands(e)) continue;
        n++;
        const q = cur.getBoundingClientRect();
        if (Math.abs(q.x - e.layout.x) > MOVED_PX || Math.abs(q.y - e.layout.y) > MOVED_PX) moved = cur;
      }
      // 没完没了浮着的本来就不追：碰它一下才追，记着的位置就一跳一跳的，宠物跟着跳
      if (moved && !drifting(moved)) this.#track(moved, until);
    }
    return n;
  }

  /** 每样东西跟着离它最近的那个正在动的外层（或者它自己）走 */
  #group(): void {
    this.#regroup = false;
    const known = new Map<Entity | Scroller, Rider>();
    for (const t of this.#tracks.values()) {
      for (const r of t.riders) known.set(r.entity ?? (r.scroller as Scroller), r);
      t.riders = [];
    }
    if (this.#tracks.size === 0) return;
    const join = (on: Entity | Scroller, entity: Entity | null, scroller: Scroller | null, from: Scroller | null): void => {
      const el = on.ref.deref();
      if (!el) return;
      let t: Track | undefined;
      let pinned = false;
      for (let cur: Element | null = el; cur; cur = parentAcrossShadow(cur)) {
        if ((t = this.#tracks.get(cur))) break;
        pinned ||= on.fixed && this.#w.isFixed(cur); // 里面钉在窗口上的不跟着它走
      }
      if (!t || pinned) return;
      const was = known.get(on);
      if (was?.of === t) {
        t.riders.push(was);
        return;
      }
      const inner: Scroller[] = [];
      for (let s = from; s; s = s.parent) {
        const box = s.ref.deref();
        if (!box || !t.el.contains(box)) break;
        inner.push(s);
      }
      t.riders.push({ of: t, el, entity, scroller, layout: on.layout, inner, at: null, box: { width: 0, height: 0 }, x: 0, y: 0 });
    };
    for (const e of this.#w.entities.values()) join(e, e, null, e.scrollParent);
    for (const s of this.#w.scrollers.values()) join(s, null, s, s.parent);
    // 里面没有能站的（图标、文字自己在动）就不跟；它里面的还归外面那一层
    const idle = [...this.#tracks.values()].filter((t) => !t.riders.some((r) => r.entity && this.#w.stands(r.entity)));
    for (const t of idle) this.#tracks.delete(t.el);
    if (idle.length > 0) this.#group();
  }

  /** 量一眼正在动的那个元素，里面的跟着放过去；返回量了几回、有没有挪 */
  #follow(t: Track, left: number, vp: { readonly width: number; readonly height: number }): { readonly n: number; readonly changed: boolean } {
    let q = t.el.getBoundingClientRect();
    let n = 1;
    let changed = false;
    if (t.riders.some((r) => !r.at)) {
      const before = this.#before(t);
      // 它自己没有登记：量里面一个看得见的，两个一比就知道已经动了多少
      // 正借去做动作的不行：量到的带着动作里的偏移，里面的就全跟着偏
      const guide = before ? undefined : t.riders.find((r) => r.entity && !this.#w.isFrozen(r.entity.id) && this.#w.stands(r.entity) && onScreen(r.layout, vp));
      if (guide) {
        n += 3;
        const pair = together(t.el, [guide.el]);
        q = pair.q;
        const g = placed(guide, pair.inner[0] ?? q);
        for (const r of t.riders) if (!r.at) settle(r, q, { x: r.layout.x + g.x - guide.layout.x, y: r.layout.y + g.y - guide.layout.y });
      } else for (const r of t.riders) if (!r.at) settle(r, before ?? q, r.layout);
    }
    const alone: Rider[] = [];
    for (const r of t.riders) {
      if (r.entity && this.#w.isFrozen(r.entity.id)) continue; // 正借去做动作：冻结为签发前的几何（4.4）
      if (r.el === t.el) {
        changed = put(r, placed(r, q)) || changed;
        r.box = q;
        continue;
      }
      if (r.at) {
        const s = scrolled(r.inner);
        changed = put(r, { ...r.layout, x: q.x + r.at.x - s.x, y: q.y + r.at.y - s.y }) || changed;
      }
      if (Math.abs(r.box.width - q.width) > MOVED_PX || Math.abs(r.box.height - q.height) > MOVED_PX) alone.push(r);
    }
    // 大小也在变：看得见、能站的轮着各量各的，裁剪容器跟着外框走
    const due = alone.filter((r) => r.entity && this.#w.stands(r.entity) && onScreen(r.layout, vp));
    for (let i = 0; i < due.length && n < left; i++, n++) {
      const r = due[t.turn++ % due.length];
      if (!r) continue;
      const box = placed(r, r.el.getBoundingClientRect());
      changed = put(r, box) || changed;
      settle(r, q, box);
    }
    // 先外后里：里面那层看得见多少要按外面的算
    if (changed) for (const r of t.riders) if (r.scroller) recomputeClip(r.scroller);
    return { n, changed };
  }

  /** 这一帧之前它在哪儿（和里面各样东西记着的位置同一时刻）；null 是说不出来 */
  #before(t: Track): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null {
    const self = t.riders.find((r) => r.el === t.el && r.entity?.foot !== true);
    if (self) return self.layout;
    const r = t.riders.find((p) => p.at !== null);
    if (!r?.at) return null;
    const s = scrolled(r.inner);
    return { x: r.layout.x - r.at.x + s.x, y: r.layout.y - r.at.y + s.y, width: r.box.width, height: r.box.height };
  }
}

function onScreen(r: MutRect, vp: { readonly width: number; readonly height: number }): boolean {
  return r.y + r.height > 0 && r.y < vp.height && r.x + r.width > 0 && r.x < vp.width;
}

/**
 * 外层和里面的几样挨着量，算是同一刻的。Chromium、Firefox 里正在动的东西一帧之内怎么量都一样；WebKit 按量的那一刻算，
 * 先后隔着几毫秒就差几毫秒的路。量完外层自己又走了一截（机器忙，脚本被晾了一会儿），就再量一回
 */
function together(outer: Element, els: readonly Element[]): { readonly q: DOMRect; readonly inner: readonly DOMRect[] } {
  let q = outer.getBoundingClientRect();
  for (let again = 2; ; again--) {
    const inner = els.map((el) => el.getBoundingClientRect());
    const after = outer.getBoundingClientRect();
    if (again === 0 || (Math.abs(after.x - q.x) <= MOVED_PX && Math.abs(after.y - q.y) <= MOVED_PX)) return { q, inner };
    q = after;
  }
}

/** 量到的是元素的框；下沿那一块记的是底边那道线 */
function placed(r: Rider, q: MutRect | DOMRect): MutRect {
  return r.entity?.foot === true ? footOf(q as DOMRect) : { x: q.x, y: q.y, width: q.width, height: q.height };
}

/** 这一刻正在动的那个元素在 `q`，它在 `to`：记下隔着多远 */
function settle(r: Rider, q: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, to: { readonly x: number; readonly y: number }): void {
  const s = scrolled(r.inner);
  r.at = { x: to.x - q.x + s.x, y: to.y - q.y + s.y };
  r.box = { width: q.width, height: q.height };
}

/** 放过去；返回挪没挪 */
function put(r: Rider, to: MutRect): boolean {
  const q = r.layout;
  const moved = q.x !== to.x || q.y !== to.y || q.width !== to.width || q.height !== to.height;
  if (r.scroller) {
    r.scroller.inset.w += to.width - q.width;
    r.scroller.inset.h += to.height - q.height;
  }
  Object.assign(q, to);
  [r.x, r.y] = [to.x, to.y];
  return moved;
}

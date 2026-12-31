import type { EntityId } from '@pawge/contracts';
import { EFFECT_ANIMATION_PREFIX } from '@pawge/vocab';
import { parentAcrossShadow } from './classify.js';
import { FOLLOW_MAX_MS, FOLLOW_READS, POKE_MS, POKE_READS, SCRIPTED_BIG_PX, SCRIPTED_EVERY_MS, SCRIPTED_MAX_MS, SCRIPTED_REST, SCRIPTED_ROOTS, SCRIPTED_ROOTS_MS, SCRIPTED_SETTLE_MAX_MS, SCRIPTED_SETTLE_MS } from './constants.js';
import { recomputeClip, travelled, type Entity, type MutRect, type Scroller } from './model.js';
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
  readonly doc: Document;
  /** 最近走进去过的几个 open shadow root */
  readonly entered: () => ReadonlyArray<ShadowRoot>;
  /** 一段动画停了，又没有事件（脚本播完的、取消的，停在半路的）：它停在哪儿、还看不看得见，没有别的信号会说 */
  readonly settled: (el: Element) => void;
  /** 动着动着大小变了：正在转的，框的上边不是它的上沿，得跟着算歪到了哪儿 */
  readonly resized: (e: Entity) => void;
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
  /** 量出 at 时那几层滚动区各转成什么样 */
  turns: ReadonlyArray<Scroller['turn']>;
  /** 上一次放到哪儿 */
  x: number;
  y: number;
}

/** 播着的、停在哪儿的一段关键帧动画 */
interface Played {
  readonly el: Element;
  /** 挪不挪盒子；里面有登记过的东西才问，null 是还没问 */
  shifts: boolean | null;
  /** 上回看时走到哪儿了 */
  at: number;
  /** 上两回之间走动过 */
  on: boolean;
  /** 什么时候开始的：停下又重播、倒着播，算另一回 */
  from: Animation['startTime'];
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
function shifts(a: Animation, endless = false): boolean {
  const prop = (a as Partial<CSSTransition>).transitionProperty;
  if (prop !== undefined) return !endless && BOX_PROPERTY.test(prop);
  const effect = a.effect as KeyframeEffect | null;
  if (!effect || (effect.getComputedTiming().iterations === Infinity) !== endless) return false;
  return effect.getKeyframes().some((k) => Object.keys(k).some((p) => BOX_PROPERTY.test(p.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`))));
}

/** 自己在走。暂停着让脚本一点点拨的、跟着滚动条走的（时刻是百分比，不是毫秒）不算：它们动没动，隔一会儿比一比才知道 */
const runs = (a: Animation): boolean => a.playState === 'running' && !(a.currentTime instanceof Object);

const moves = (a: Animation, endless = false): boolean => runs(a) && shifts(a, endless);

/** 样式表里写的关键帧动画 */
const fromSheet = (a: Animation): boolean => (a as Partial<CSSAnimation>).animationName !== undefined;

/** 写了延迟的，还没轮到它动：先不追，不然等它动起来，追的那段工夫已经用完了 */
function begun(a: Animation): boolean {
  const delay = a.effect?.getComputedTiming().delay ?? 0;
  return delay <= 0 || a.playbackRate < 0 || (typeof a.currentTime === 'number' && a.currentTime >= delay);
}

/** 画出来时装着它的那一层：放进组件插槽里的，装着它的是插槽 */
const outerOf = (el: Element): Element | null => el.assignedSlot ?? parentAcrossShadow(el);

function moving(el: Element): boolean {
  return el.isConnected && el.getAnimations().some((a) => moves(a));
}

/** 它自己或者外面哪一层正没完没了地动着 */
function drifting(el: Element): boolean {
  for (let cur: Element | null = el; cur; cur = outerOf(cur)) if (cur.getAnimations().some((a) => moves(a, true))) return true;
  return false;
}

/** 里面滚了多少（屏幕上的像素） */
function scrolled(inner: readonly Scroller[]): { readonly x: number; readonly y: number } {
  let [x, y] = [0, 0];
  for (const s of inner) {
    const by = travelled(s, s.scrollLeft, s.scrollTop);
    [x, y] = [x + by.x, y + by.y];
  }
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
  readonly #played = new Map<Animation, Played>();
  /** 没完没了的、画在伪元素上的、宠物自己做动作播的，还有过渡（开始、结束都有事件）：不用再看 */
  readonly #ignored = new WeakSet<Animation>();
  #askAt = 0;
  /** 问过一回了：头一回问到的、早就停下的，不是刚停的 */
  #asked = false;
  /** 停下来了、还没说的，和最早什么时候说；说过的，和隔多久才再说 */
  readonly #owed = new Map<Element, number>();
  readonly #told = new WeakMap<Element, { readonly at: number; readonly rest: number }>();
  /** 装着登记过的东西的那些 shadow root */
  #roots: { readonly at: number; readonly size: number; readonly of: ReadonlyArray<WeakRef<ShadowRoot>> } = { at: -Infinity, size: 0, of: [] };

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
    this.#played.clear();
    this.#owed.clear();
    this.#asked = false;
    this.#poked = null;
  }

  /** 每帧一次，在滚动位移补完之后；返回有没有东西挪了 */
  step(now: number): boolean {
    if (now >= this.#askAt) this.#ask(now);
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
   * （`together`）：拿扫描那会儿量的配这会儿的外层，整段滑动就一直错着这么多。中间隔着的滚动区刚认出转了的也算，
   * 里面滚过的那一截这会儿往别的方向走
   */
  resync(): void {
    if (this.#tracks.size === 0) return;
    this.#group();
    for (const t of this.#tracks.values()) {
      const due = t.riders.filter((r) => !r.at || Math.abs(r.layout.x - r.x) > 0.01 || Math.abs(r.layout.y - r.y) > 0.01 || r.inner.some((s, i) => s.turn !== r.turns[i]));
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

  /**
   * 问浏览器这会儿有什么在播，和上回比一比：走动了的跟着，停下的说一声。只看它走没走，不看它说自己是在播还是停着：
   * 脚本播起来的、跟着滚动条走的、暂停了又放开的、暂停着让脚本一点点拨的，都没有事件
   */
  #ask(now: number): void {
    const t0 = performance.now();
    const seen = new Set<Animation>();
    const going: Array<readonly [Animation, Played]> = [];
    const stopped: Element[] = [];
    for (const root of this.#rootsAt(now)) {
      if (typeof (root as Partial<Document>).getAnimations !== 'function') continue;
      for (const a of root.getAnimations()) {
        if (this.#ignored.has(a)) continue;
        const effect = a.effect as KeyframeEffect | null;
        const timing = effect?.getComputedTiming();
        const was = this.#played.get(a);
        const el = was?.el ?? (effect?.pseudoElement == null ? effect?.target : null);
        if (!el || !timing || (!was && (timing.iterations === Infinity || a.id.startsWith(EFFECT_ANIMATION_PREFIX) || (a as Partial<CSSTransition>).transitionProperty !== undefined))) {
          this.#ignored.add(a);
          continue;
        }
        seen.add(a);
        const p = was ?? { el, shifts: null, at: NaN, on: false, from: null };
        this.#played.set(a, p);
        // 正借去做动作的，等还回来再比：这会儿量到的带着动作里的偏移，里面的就全跟着偏
        const e = this.#w.byElement.get(el);
        if (e && this.#w.isFrozen(e.id)) continue;
        const at = timing.progress ?? -1;
        // 多半一动不动（一个字一个字早就蹦完的标题）：到这儿就行，再往下问一个比问前面几样加起来还慢
        if (was && !was.on && at === was.at) continue;
        const over = a.playState === 'finished';
        // 头一回见到、没有上回可比的：自己在走的算；早就停下的，要是上回来问还没有它，就是两回之间播完的
        const moved = was ? at !== was.at : over ? this.#asked : runs(a) && begun(a);
        const on = moved && !over;
        // 自己走的，只追开头那一段；推一下走一下的，走一回算一回
        if (on && (!p.on || !runs(a) || a.startTime !== p.from)) going.push([a, p]);
        // 样式表里写的，播完有事件；停在半路没有
        if (!on && (moved || p.on) && !(fromSheet(a) && (over || !(p.shifts ??= shifts(a))))) {
          if (over) this.ended(el);
          stopped.push(el);
        }
        [p.at, p.on, p.from] = [at, on, a.startTime];
      }
    }
    for (const [a, { el }] of this.#played) {
      if (seen.has(a)) continue;
      this.#played.delete(a);
      if (fromSheet(a)) continue;
      this.ended(el);
      stopped.push(el);
    }
    this.#asked = true;
    for (const el of stopped) {
      const told = this.#told.get(el);
      if (!this.#owed.has(el)) this.#owed.set(el, told ? told.at + told.rest : now);
    }
    let holds: ReadonlySet<Element> | null = null;
    for (const [a, p] of going) {
      // 一个字一个字蹦出来的标题、纸屑：里面没有登记过的东西，不去问它挪不挪
      if (p.shifts === false || !(this.#tracks.has(p.el) || (holds ??= this.#holders()).has(p.el))) continue;
      if ((p.shifts ??= shifts(a))) this.#track(p.el, now + FOLLOW_MAX_MS);
    }
    if (this.#owed.size > 0) this.#tell(now, holds ?? this.#holders());
    this.#askAt = now + Math.min(SCRIPTED_MAX_MS, Math.max(SCRIPTED_EVERY_MS, (performance.now() - t0) * SCRIPTED_REST));
  }

  /**
   * 停下来的说一声，好重新量过、核对过。隔一两百毫秒就重播一回的（音量条、正在输入的三个点、滚动的行情）：又播起来了就不说，
   * 说了也越隔越久；里面没有登记过的东西、自己又小得挡不住什么的，不说
   */
  #tell(now: number, holds: ReadonlySet<Element>): void {
    const live = new Set<Element>();
    for (const p of this.#played.values()) if (p.on) live.add(p.el);
    for (const [el, due] of this.#owed) {
      if (el.isConnected && (now < due || live.has(el))) continue;
      this.#owed.delete(el);
      if (!el.isConnected) continue;
      if (!holds.has(el)) {
        const { width, height } = el.getBoundingClientRect();
        if (width * height < SCRIPTED_BIG_PX) continue;
      }
      const told = this.#told.get(el);
      const often = told !== undefined && now - told.at < told.rest * 4;
      this.#told.set(el, { at: now, rest: often ? Math.min(told.rest * 2, SCRIPTED_SETTLE_MAX_MS) : SCRIPTED_SETTLE_MS });
      this.#w.settled(el);
    }
  }

  /** 整个文档，和装着登记过的东西的（能站的先算）、最近走进去过的 open shadow root */
  #rootsAt(now: number): ReadonlyArray<Document | ShadowRoot> {
    const { entities } = this.#w;
    if (now - this.#roots.at >= SCRIPTED_ROOTS_MS || this.#roots.size !== entities.size) {
      const found = new Set<ShadowRoot>();
      for (const stood of [true, false]) {
        for (const e of entities.values()) {
          if (found.size >= SCRIPTED_ROOTS) break;
          if (!e.near || this.#w.stands(e) !== stood) continue;
          for (let root = e.ref.deref()?.getRootNode(); root instanceof ShadowRoot && !found.has(root); root = root.host.getRootNode()) found.add(root);
        }
      }
      for (const root of this.#w.entered()) if (found.size < SCRIPTED_ROOTS) found.add(root);
      this.#roots = { at: now, size: entities.size, of: [...found].map((q) => new WeakRef(q)) };
    }
    return [this.#w.doc, ...this.#roots.of.flatMap((q) => q.deref() ?? [])];
  }

  /** 登记过的东西和装着它们的每一层 */
  #holders(): ReadonlySet<Element> {
    const holds = new Set<Element>();
    for (const e of this.#w.entities.values()) {
      for (let cur = e.ref.deref() ?? null; cur && !holds.has(cur); cur = outerOf(cur)) holds.add(cur);
    }
    return holds;
  }

  /** 刚开始动的那些：里面（或者它自己）有登记过的东西的才看它挪不挪盒子 */
  #start(now: number): void {
    if (this.#fresh.size === 0) return;
    const holds = this.#holders();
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
      for (let cur: Element | null = el; cur && n < POKE_READS && !seen.has(cur) && !this.#tracks.has(cur); cur = outerOf(cur)) {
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
      for (let cur: Element | null = el; cur; cur = outerOf(cur)) {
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
      t.riders.push({ of: t, el, entity, scroller, layout: on.layout, inner, at: null, box: { width: 0, height: 0 }, turns: [], x: 0, y: 0 });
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
        // 连大小都变了（一下子就歪过去的）：不是整块平移，别的只先大致放过去，接着各量各的
        const turned = Math.abs(g.width - guide.layout.width) > MOVED_PX || Math.abs(g.height - guide.layout.height) > MOVED_PX;
        for (const r of t.riders) {
          if (r.at) continue;
          settle(r, q, { x: r.layout.x + g.x - guide.layout.x, y: r.layout.y + g.y - guide.layout.y });
          if (turned) r.box = { width: 0, height: 0 };
        }
      } else for (const r of t.riders) if (!r.at) settle(r, before ?? q, r.layout);
    }
    const alone: Rider[] = [];
    for (const r of t.riders) {
      if (r.entity && this.#w.isFrozen(r.entity.id)) continue; // 正借去做动作：冻结为签发前的几何（4.4）
      if (r.el === t.el) {
        changed = this.#put(r, placed(r, q)) || changed;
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
      changed = this.#put(r, box) || changed;
      settle(r, q, box);
    }
    // 先外后里：里面那层看得见多少要按外面的算
    if (changed) for (const r of t.riders) if (r.scroller) recomputeClip(r.scroller);
    return { n, changed };
  }

  /** 自己量过的：大小也变了就说一声 */
  #put(r: Rider, to: MutRect): boolean {
    const { width, height } = r.layout;
    const moved = put(r, to);
    if (r.entity && (width !== to.width || height !== to.height)) this.#w.resized(r.entity);
    return moved;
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
  r.turns = r.inner.map((q) => q.turn);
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

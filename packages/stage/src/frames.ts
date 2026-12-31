import type { Rect2D } from '@pawge/contracts';
import { STAGE_HOST_TAG } from '@pawge/vocab';

/** 嵌在网页里的另一张网页：按在它上面的那一下只有它自己知道，外面的网页（和舞台）一点都听不见 */
const FRAME_TAGS = ['iframe', 'embed', 'object', 'frame'] as const;
/** 多久量一回它们在哪儿：只用来决定要不要接，不用帧帧都量 */
const MEASURE_EVERY_MS = 200;
/** 站在它们前面时，多久看一回身子的样子、底下是不是真的是它们（只有这时才看） */
const SHAPE_EVERY_MS = 150;
/** 一页最多认这么多个量得出大小的（广告多的页面有几十个，多半藏着，藏着的不占名额） */
const MAX_FRAMES = 60;
/** 比这小的是藏起来统计用的 */
const MIN_FRAME_PX = 16;
/** Shadow 里的数不出来：隔这么久看一眼宠物身子底下是不是 */
const NESTED_EVERY_MS = 1000;
/** 从 Shadow 里认识的最多记这么多 */
const MAX_NESTED = 16;
/** 身子的样子按这么大的格子描 */
const CELL_PX = 14;
const MAX_CELLS = 12;
/** 滚轮按行算时一行多高 */
const LINE_PX = 16;
/** 在宠物身上滚过底下的 iframe：让开，等鼠标到了别处再垫；一直听不见动静，最多让开这么久 */
const WHEEL_ASIDE_MS = 5000;
/** 鼠标停在垫着的上面：身子挪了不到这么远，垫着的先不跟 */
const HOLD_PX = 24;

const PAD_CLASS = 'pawge-pad';

/** 这个元素是不是嵌着另一张网页 */
export function isFrame(t: EventTarget | null | undefined): t is Element {
  return t instanceof Element && (FRAME_TAGS as ReadonlyArray<string>).includes(t.localName);
}

function overlap(a: Rect2D, b: Rect2D): Rect2D | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 1 && height > 1 ? { x, y, width, height } : null;
}

/** 这一点上按下去，网页里是谁接着（宠物自己那一层不算；开着的 Shadow 里也往下找）；不排版的环境（跑单元测试的假 DOM）里没有这个接口，当作没有 */
function under(doc: Document, x: number, y: number): Element | null {
  let root: Document | ShadowRoot = doc;
  if (typeof doc.elementsFromPoint !== 'function') return null;
  let at: Element | null = null;
  for (let depth = 0; depth < 12; depth++) {
    const top: Element | undefined = root.elementsFromPoint(x, y).find((e) => e.localName !== STAGE_HOST_TAG && (root === doc || e.getRootNode() === root));
    if (!top || top === at) return at;
    at = top;
    if (!top.shadowRoot) return at;
    root = top.shadowRoot;
  }
  return at;
}

/** 一只宠物这会儿垫着的几片：位置从身子的左上角算起，跟着身子一起挪 */
interface Cover {
  readonly el: HTMLElement;
  readonly pads: HTMLElement[];
  shape: ReadonlyArray<Rect2D>;
  /** 描样子的时候身子多大：变大变小了（换姿势、放大）马上重描 */
  width: number;
  height: number;
  at: number;
  /** 垫着的这会儿摆在哪儿，鼠标在不在上面 */
  x: number;
  y: number;
  hovered: boolean;
  /** 描好以后又挪过：样子要在新的地方重描一遍 */
  moved: boolean;
}

export interface FrameHooks {
  /** 画出来的范围（含高出头顶、甩在身后的），看不见时为 null */
  boxOf(slotId: string): Rect2D | null;
  /** 这一点按下去点中的是哪只 */
  hitTest(x: number, y: number): string | null;
}

/**
 * 宠物站在嵌进来的网页（视频、地图、广告）前面时，替它接住鼠标和手指。
 * 舞台平时对指针完全透明，靠在 window 上旁听；可那一点底下是 iframe 时，window 什么都听不见：看得见宠物，却点不到、拎不起来。
 * 这时照着它身子的样子垫几片透明的接住，只垫底下真的是 iframe 的地方：iframe 被别的盖着、藏着、本来就不接鼠标的，
 * 按下去外面听得见，一片都不垫，不然挡了网页自己的链接
 */
export class FrameCatcher {
  readonly #doc: Document;
  readonly #layer: HTMLElement;
  readonly #before: Element;
  readonly #hooks: FrameHooks;
  readonly #lists: ReadonlyArray<HTMLCollectionOf<Element>>;
  readonly #nested = new Set<WeakRef<Element>>();
  readonly #covers = new Map<string, Cover>();
  #frames: Rect2D[] = [];
  #at = -Infinity;
  #lookedAt = -Infinity;
  #asideUntil = -Infinity;
  #wheelUntil = -Infinity;
  #now = -Infinity;

  constructor(doc: Document, layer: HTMLElement, before: Element, hooks: FrameHooks) {
    this.#doc = doc;
    this.#layer = layer;
    this.#before = before;
    this.#hooks = hooks;
    this.#lists = FRAME_TAGS.map((tag) => doc.getElementsByTagName(tag));
  }

  /** 画面里有没有嵌着的网页 */
  get inView(): boolean {
    return this.#frames.length > 0;
  }

  /** 有东西正被拖着：到这时候为止一片都不垫，不然文件、卡片放不进底下的网页里。null 是放下了 */
  aside(until: number | null): void {
    this.#asideUntil = until ?? -Infinity;
    if (until !== null) this.clear();
  }

  /**
   * 鼠标到了哪儿；null 是离开了原来的地方，还没说到哪儿去。
   * 到了垫着的上面，这里只说得出是舞台（正式的 Shadow 是 closed）：先都算不在，随后它自己听见了再记上
   */
  over(target: EventTarget | null): void {
    for (const cover of this.#covers.values()) cover.hovered = false;
    if (isFrame(target)) this.#entered(target);
    else if (target) this.#wheelUntil = -Infinity;
  }

  /** 见过这一个了。普通的随时数得出来，Shadow 里的要记着 */
  #entered(frame: Element): void {
    if (frame.getRootNode() === frame.ownerDocument) return;
    for (const ref of this.#nested) {
      const el = ref.deref();
      if (el === frame) return;
      if (!el?.isConnected) this.#nested.delete(ref);
    }
    if (this.#nested.size >= MAX_NESTED) return;
    this.#nested.add(new WeakRef(frame));
    this.#at = -Infinity;
  }

  /** 每帧开头、宠物动身子之前看一遍（这时页面的排版还没有被改动）：它们在哪儿，哪只站在前面、该垫成什么样 */
  look(now: number, slots: Iterable<string>): void {
    const ids = [...slots];
    this.#now = now;
    if (now - this.#lookedAt >= NESTED_EVERY_MS) {
      this.#lookedAt = now;
      for (const id of ids) this.#lookBehind(id);
    }
    if (now - this.#at >= MEASURE_EVERY_MS) {
      this.#at = now;
      this.#frames = this.#measure();
    }
    // 宠物拎在手里：滚轮滚的是外面这一页，不是底下的 iframe，不用让开，不然一放下就点不到它
    if (this.#layer.hasAttribute('data-capturing')) this.#wheelUntil = -Infinity;
    if (this.#frames.length === 0 || now < Math.max(this.#asideUntil, this.#wheelUntil)) {
      this.clear();
      return;
    }
    for (const id of ids) {
      const box = this.#hooks.boxOf(id);
      const parts = box ? this.#frames.flatMap((f) => overlap(box, f) ?? []) : [];
      if (!box || parts.length === 0) {
        this.drop(id);
        continue;
      }
      const cover = this.#covers.get(id);
      if (cover && !cover.moved && held(cover, box)) continue;
      if (cover && now - cover.at < SHAPE_EVERY_MS && Math.abs(cover.width - box.width) < 1 && Math.abs(cover.height - box.height) < 1) continue;
      const shape = parts.flatMap((p) => this.#shapeIn(id, p)).map((r) => ({ ...r, x: r.x - box.x, y: r.y - box.y }));
      this.#wear(id, shape, box, now);
    }
  }

  /** 宠物动完身子：垫着的跟着挪 */
  follow(): void {
    for (const [id, cover] of this.#covers) {
      const box = this.#hooks.boxOf(id);
      if (!box) this.drop(id);
      else if (!held(cover, box)) {
        cover.moved = !Number.isNaN(cover.x) && (cover.moved || cover.x !== box.x || cover.y !== box.y);
        [cover.x, cover.y] = [box.x, box.y];
        cover.el.style.transform = `translate(${String(Math.round(box.x))}px, ${String(Math.round(box.y))}px)`;
      }
    }
  }

  drop(slotId: string): void {
    this.#covers.get(slotId)?.el.remove();
    this.#covers.delete(slotId);
  }

  clear(): void {
    for (const id of [...this.#covers.keys()]) this.drop(id);
  }

  #measure(): Rect2D[] {
    const out: Rect2D[] = [];
    if (this.#nested.size === 0 && this.#lists.every((l) => l.length === 0)) return out;
    const { innerWidth = 0, innerHeight = 0 } = this.#doc.defaultView ?? {};
    const add = (el: Element | undefined): void => {
      if (!el?.isConnected) return;
      const { x, y, width, height } = el.getBoundingClientRect();
      if (width < MIN_FRAME_PX || height < MIN_FRAME_PX || x > innerWidth || y > innerHeight || x + width < 0 || y + height < 0) return;
      out.push({ x, y, width, height });
    };
    for (const list of this.#lists) for (let i = 0; i < list.length && out.length < MAX_FRAMES; i++) add(list[i]);
    for (const ref of this.#nested) add(ref.deref());
    return out;
  }

  /** Shadow 里的 iframe 数不出来，鼠标也不一定进去过（手指更不会）：看一眼身子正中底下是不是 */
  #lookBehind(slotId: string): void {
    const box = this.#hooks.boxOf(slotId);
    if (!box) return;
    const el = under(this.#doc, box.x + box.width / 2, box.y + box.height / 2);
    if (isFrame(el)) this.#entered(el);
  }

  /** 这一块里，身子盖到了、底下又真的是嵌着的网页的地方：按格子描，一行里连着的并成一片，上下一样的再并 */
  #shapeIn(slotId: string, part: Rect2D): Rect2D[] {
    const cols = Math.min(MAX_CELLS, Math.max(1, Math.ceil(part.width / CELL_PX)));
    const rows = Math.min(MAX_CELLS, Math.max(1, Math.ceil(part.height / CELL_PX)));
    const [w, h] = [part.width / cols, part.height / rows];
    const inked: boolean[][] = Array.from({ length: rows + 1 }, (_, j) =>
      Array.from({ length: cols + 1 }, (__, i) => this.#hooks.hitTest(part.x + i * w, part.y + j * h) === slotId),
    );
    const framed = (i: number, j: number): boolean => isFrame(under(this.#doc, part.x + (i + 0.5) * w, part.y + (j + 0.5) * h));
    const out: Rect2D[] = [];
    for (let j = 0; j < rows; j++) {
      const cells: number[] = [];
      for (let i = 0; i < cols; i++) if (inked[j]?.[i] === true || inked[j]?.[i + 1] === true || inked[j + 1]?.[i] === true || inked[j + 1]?.[i + 1] === true) cells.push(i);
      for (const run of runsOf(cells)) {
        const [a, b] = run;
        const ends = [framed(a, j), framed(Math.floor((a + b) / 2), j), framed(b, j)];
        if (!ends.includes(true)) continue;
        const kept = ends.includes(false) ? runsOf(cells.filter((i) => i >= a && i <= b && framed(i, j))) : [run];
        for (const [from, to] of kept) {
          const r = { x: part.x + from * w, y: part.y + j * h, width: (to - from + 1) * w, height: h };
          const above = out.findIndex((q) => Math.abs(q.x - r.x) < 0.5 && Math.abs(q.width - r.width) < 0.5 && Math.abs(q.y + q.height - r.y) < 0.5);
          const joined = out[above];
          if (joined) out[above] = { ...joined, height: joined.height + h };
          else out.push(r);
        }
      }
    }
    return out;
  }

  #wear(slotId: string, shape: ReadonlyArray<Rect2D>, box: Rect2D, now: number): void {
    let cover = this.#covers.get(slotId);
    if (!cover) {
      if (shape.length === 0) return;
      const el = this.#doc.createElement('div');
      el.className = 'pawge-pads';
      el.setAttribute('aria-hidden', 'true');
      el.addEventListener('wheel', (e) => {
        this.#passWheel(e);
      }, { passive: false });
      this.#layer.insertBefore(el, this.#before);
      const made: Cover = { el, pads: [], shape: [], width: 0, height: 0, at: now, x: NaN, y: NaN, hovered: false, moved: false };
      el.addEventListener('pointerover', () => {
        made.hovered = true;
      }, { passive: true });
      cover = made;
      this.#covers.set(slotId, cover);
    }
    cover.shape = shape;
    cover.width = box.width;
    cover.height = box.height;
    cover.at = now;
    // 新样子是照着身子这会儿的位置描的：等它动完，摆到那儿去
    cover.x = cover.y = NaN;
    cover.moved = false;
    while (cover.pads.length > shape.length) cover.pads.pop()?.remove();
    for (const [i, r] of shape.entries()) {
      let pad = cover.pads[i];
      if (!pad) {
        pad = this.#doc.createElement('div');
        pad.className = PAD_CLASS;
        cover.el.append(pad);
        cover.pads.push(pad);
      }
      const css = `left:${String(Math.floor(r.x))}px;top:${String(Math.floor(r.y))}px;width:${String(Math.ceil(r.width) + 1)}px;height:${String(Math.ceil(r.height) + 1)}px`;
      if (pad.style.cssText !== css) pad.style.cssText = css;
    }
  }

  /**
   * 滚轮停在宠物身上：垫着的这几片在窗口那一层，滚的是整页；iframe 放在网页自己会滚的一栏里时，整页滚不动，看着就像卡住了。
   * 替它滚那一栏；没有这样的一栏，照常滚整页。
   * iframe 里面自己会滚的（整页的编辑器、聊天记录）外面替不了，也看不出来：先让开，接下来的滚轮都归它，它滚到头了浏览器自己会往外传
   */
  #passWheel(e: WheelEvent): void {
    if (e.ctrlKey || e.defaultPrevented) return;
    const root = this.#doc.scrollingElement;
    const at = under(this.#doc, e.clientX, e.clientY);
    // 这会儿就拆掉，Firefox 连这一下也不滚了：下一帧再收
    if (isFrame(at)) this.#wheelUntil = this.#now + WHEEL_ASIDE_MS;
    for (let n: Node | null = at; n; n = n.parentNode ?? (n instanceof ShadowRoot ? n.host : null)) {
      if (!(n instanceof Element)) continue;
      if (n === root || n === this.#doc.documentElement) return;
      const k = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE_PX : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? n.clientHeight : 1;
      const [dx, dy] = [e.deltaX * k, e.deltaY * k];
      if (!canScroll(n, dx, dy)) continue;
      const { scrollTop, scrollLeft } = n;
      n.scrollBy({ left: dx, top: dy, behavior: 'instant' });
      // <body> 上写的滚动多半归了整个窗口，它自己一动不动：那就是浏览器的事
      if (n === this.#doc.body && n.scrollTop === scrollTop && n.scrollLeft === scrollLeft) return;
      e.preventDefault();
      return;
    }
  }
}

/**
 * 鼠标停在垫着的上面，身子只挪了一点：垫着的先不动。鼠标放上去会抬起来的卡片，垫着的跟着宠物一挪开，
 * 鼠标又回到卡片上，卡片落下，又挪回来，就抖个没完
 */
const held = (c: Cover, box: Rect2D): boolean => c.hovered && Math.hypot(box.x - c.x, box.y - c.y) < HOLD_PX;

/** 这一栏自己滚得动，而且还没滚到头 */
function canScroll(el: Element, dx: number, dy: number): boolean {
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  if (!style) return false;
  const free = (overflow: string, delta: number, at: number, room: number): boolean => /auto|scroll/.test(overflow) && room > 1 && (delta > 0 ? at < room - 1 : delta < 0 && at > 0);
  return free(style.overflowY, dy, el.scrollTop, el.scrollHeight - el.clientHeight) || free(style.overflowX, dx, Math.abs(el.scrollLeft), el.scrollWidth - el.clientWidth);
}

/** 连着的几个数并成一段一段的 [头, 尾] */
function runsOf(xs: ReadonlyArray<number>): Array<readonly [number, number]> {
  const out: Array<[number, number]> = [];
  for (const x of xs) {
    const last = out.at(-1);
    if (last && x === last[1] + 1) last[1] = x;
    else out.push([x, x]);
  }
  return out;
}

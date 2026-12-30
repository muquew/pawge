import type { PageSnapshot } from '@pawge/contracts';
import { ROUTE_CHANGED_WINDOW_MS, ROUTE_CONTENT_MS, ROUTE_MERGE_MS, TYPING_WINDOW_MS } from './constants.js';

type Signals = PageSnapshot['signals'];

const INTERACTIVE = 'a[href], button, summary, [role="button"], [role="link"], [role="tab"], [tabindex]:not([tabindex="-1"]), input, select, textarea, label';

/** 焦点是否在可编辑区（穿透 Shadow） */
function deepActive(doc: Document): Element | null {
  let el = doc.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

function editable(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const t = (el.getAttribute('type') ?? 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'image', 'file', 'hidden'].includes(t);
  }
  const role = el.getAttribute('role');
  return role === 'textbox' || role === 'searchbox' || role === 'combobox';
}

/** 地址里认得出是哪一页的两截。只在本文件里比一比变没变，不进快照、不留记录 */
interface Place {
  readonly path: string;
  readonly query: string;
}

/**
 * 路径和查询；# 后面的平常只是这一页里的一处，不算。写成 `#/…`、`#!…` 的是拿它当路径用的单页应用，照路径算
 */
function placeOf({ pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>): Place {
  const routed = /^#(?:\/|!)([^?#]*)(\?[^#]*)?/.exec(hash);
  return routed ? { path: `${pathname}#${routed[1] ?? ''}`, query: `${search}${routed[2] ?? ''}` } : { path: pathname, query: search };
}

/**
 * 页面信号（蓝图 4.3 signals）：全部来自被动监听的时间戳与坐标，
 * 从不读取按键值、输入内容或选中文字。
 */
export class SignalTracker {
  readonly #win: Window;
  readonly #now: () => number;
  readonly #ac = new AbortController();
  #pointer = { x: -1, y: -1, speed: 0, inside: false, t: 0 };
  #lastActivity = 0;
  #lastKeydown = -Infinity;
  #lastScroll = -Infinity;
  #scrollVel = 0;
  #hasSelection = false;
  #routeChangedAt = -Infinity;
  #place: Place;
  /** 各条历史记录是第几页（记录的钥匙是浏览器随机给的，不是地址）、现在是第几页、一共有过几页 */
  readonly #pages = new Map<string, number>();
  #page = 0;
  #pageCount = 0;
  /** 内容先换上来、地址还没跟着变：那一次是什么时候。随后变的地址是同一次换页，对上了就清掉 */
  #swappedAt = -Infinity;
  /** 最近一次按地址算的换页是什么时候；它的内容换上来了没有（网慢时要等好几秒） */
  #turnedAt = -Infinity;
  #owed = false;
  /** 地址原地换了路径，还没看出内容换没换：什么时候 */
  #renamedAt = -Infinity;
  /** 没有 Navigation API：网页自己推入、改写地址时没有事件，每帧记下现在的，才分得出下一次前进后退变了什么 */
  readonly #blind: boolean;
  /** 正被指针按住的交互元素（activeControl） */
  pressed: Element | null = null;
  readonly media: Set<HTMLMediaElement> = new Set();
  onRouteChange: () => void = () => undefined;
  onMediaChange: () => void = () => undefined;

  constructor(win: Window, now: () => number) {
    this.#win = win;
    this.#now = now;
    this.#place = placeOf(win.location);
    this.#lastActivity = now();
    const doc = win.document;
    const signal = this.#ac.signal;
    const passive = { capture: true, passive: true, signal } as const;
    win.addEventListener('pointermove', (e) => {
      const t = this.#now();
      const p = this.#pointer;
      const dt = Math.max(1, t - p.t);
      const inst = p.t > 0 ? (Math.hypot(e.clientX - p.x, e.clientY - p.y) / dt) * 1000 : 0;
      this.#pointer = { x: e.clientX, y: e.clientY, speed: p.speed * 0.7 + inst * 0.3, inside: true, t };
      this.#lastActivity = t;
    }, passive);
    win.addEventListener('pointerdown', (e) => {
      this.#lastActivity = this.#now();
      const path = e.composedPath();
      const target = path.find((n): n is Element => n instanceof Element && n.matches(INTERACTIVE)) ?? null;
      this.pressed = target;
    }, passive);
    const release = (e: PointerEvent): void => {
      this.pressed = null;
      // a finger that lifts off is gone from the page: nothing is left hovering where it tapped
      if (e.pointerType === 'touch') this.#pointer = { ...this.#pointer, inside: false };
    };
    win.addEventListener('pointerup', release, passive);
    win.addEventListener('pointercancel', release, passive);
    doc.addEventListener('pointerout', (e) => {
      if (e.relatedTarget === null) this.#pointer = { ...this.#pointer, inside: false };
    }, passive);
    win.addEventListener('keydown', () => {
      this.#lastKeydown = this.#now();
      this.#lastActivity = this.#lastKeydown;
    }, passive);
    for (const type of ['wheel', 'touchstart'] as const) {
      win.addEventListener(type, () => {
        this.#lastActivity = this.#now();
      }, passive);
    }
    doc.addEventListener('selectionchange', () => {
      const sel = doc.getSelection();
      this.#hasSelection = sel !== null && sel.rangeCount > 0 && !sel.isCollapsed;
    }, { signal });
    for (const type of ['play', 'playing', 'pause', 'ended', 'volumechange', 'emptied'] as const) {
      doc.addEventListener(type, (e) => {
        if (e.target instanceof HTMLMediaElement) {
          this.media.add(e.target);
          this.onMediaChange();
        }
      }, passive);
    }
    const nav = (win as Partial<Pick<Window, 'navigation'>>).navigation;
    this.#blind = !nav?.currentEntry;
    if (nav?.currentEntry) {
      this.#pages.set(nav.currentEntry.key, 0);
      // 地址每变一次恰好报一次，还说得出是推入、前进后退，还是原地改写
      nav.addEventListener('currententrychange', (e) => {
        this.#noteEntry(e.navigationType, nav.currentEntry?.key ?? '');
      }, { signal });
    } else {
      // 只知道前进后退、点了页内链接。同一次会报两三回，第一回比过以后就没有差别了；
      // 查询不同可能是网页先前悄悄改写的，说不准，只认路径
      for (const type of ['popstate', 'hashchange'] as const) {
        win.addEventListener(type, () => {
          const was = this.#place;
          this.#place = placeOf(win.location);
          if (this.#place.path !== was.path) this.#noteTurn();
        }, { signal });
      }
    }
  }

  /**
   * 历史记录变了。推入时换了路径或者查询（`?page=2`、`?v=…`）是新的一页；跳到页内另一处、边滚边把章节或筛选条件写进地址
   * （replace）的都还是这一页，前进后退到同一页的另一条记录也是。replace 换了路径的也不按地址算（见 #noteRename）
   */
  #noteEntry(how: NavigationType | null, key: string): void {
    const was = this.#place;
    const now = placeOf(this.#win.location);
    this.#place = now;
    const path = now.path !== was.path;
    const known = how === 'push' ? undefined : how === 'traverse' ? this.#pages.get(key) : this.#page;
    const page = known ?? (path || now.query !== was.query ? ++this.#pageCount : this.#page);
    this.#pages.set(key, page);
    if (page !== this.#page) {
      this.#page = page;
      this.#noteTurn();
    } else if (path) this.#noteRename();
  }

  /** 按地址算换了一页；内容刚换过、已经算过这一次的不再算 */
  #noteTurn(): void {
    const t = this.#now();
    const counted = t - this.#swappedAt <= ROUTE_MERGE_MS;
    this.#swappedAt = this.#renamedAt = -Infinity;
    this.#turnedAt = t;
    this.#owed = !counted;
    if (!counted) this.#markRoute();
  }

  /**
   * 路径原地改写了：真换了一页（登录后换到首页）内容会跟着换，等 noteSwap 来算；内容没换的是边滚边改写。
   * 刚换上来的内容、刚算过的那一次跳转紧接着改写的（重定向到正式的地址），还是那一次
   */
  #noteRename(): void {
    const t = this.#now();
    const same = t - Math.max(this.#swappedAt, this.#turnedAt) <= ROUTE_MERGE_MS;
    this.#swappedAt = -Infinity;
    if (same) return;
    this.#renamedAt = t;
    this.#turnedAt = -Infinity;
    this.#owed = false;
  }

  /** 路径刚原地改写过，在等内容：换了就是换了一页 */
  get renamed(): boolean {
    return this.#now() - this.#renamedAt <= ROUTE_CONTENT_MS;
  }

  /**
   * 主内容整块换掉了：也是换页，除非已经按地址（或刚才的另一块内容）算过这一次。
   * 地址变了以后头一回换上来的内容就是那一次的，来得再晚也是：再算一遍不但多算，还会把紧接着的下一次跳转当成同一次漏掉
   */
  noteSwap(): void {
    if (this.#blind) this.#look();
    const t = this.#now();
    const renamed = this.renamed;
    const counted = !renamed && (this.#owed || t - this.#turnedAt <= ROUTE_CONTENT_MS || t - this.#routeChangedAt <= ROUTE_MERGE_MS);
    this.#owed = false;
    if (counted) return;
    // 地址已经先变过了，后面再变的是下一次
    if (renamed) this.#turnedAt = t;
    else this.#swappedAt = t;
    this.#renamedAt = -Infinity;
    this.#markRoute();
  }

  /** 没有 Navigation API 时自己看一眼地址：换了路径却没有事件的，是网页自己推入或改写的，分不出是哪一种，照改写算 */
  #look(): void {
    const was = this.#place;
    this.#place = placeOf(this.#win.location);
    if (this.#place.path !== was.path) this.#noteRename();
  }

  /** 由滚动树在消费 window 位移时调用 */
  noteScroll(dy: number, dtMs: number): void {
    const t = this.#now();
    const v = dtMs > 0 ? (dy / dtMs) * 1000 : 0;
    this.#scrollVel = this.#scrollVel * 0.6 + v * 0.4;
    this.#lastScroll = t;
    this.#lastActivity = t;
  }

  #markRoute(): void {
    this.#routeChangedAt = this.#now();
    this.onRouteChange();
  }

  isTyping(): boolean {
    return this.#now() - this.#lastKeydown <= TYPING_WINDOW_MS && editable(deepActive(this.#win.document));
  }

  /** 当前获得焦点或正被按住的交互元素 */
  activeControl(): Element | null {
    if (this.pressed?.isConnected === true) return this.pressed;
    const a = deepActive(this.#win.document);
    if (a && a !== this.#win.document.body && a.matches(INTERACTIVE)) return a;
    return null;
  }

  mediaPlaying(): boolean {
    for (const m of this.media) {
      if (!m.isConnected) {
        this.media.delete(m);
        continue;
      }
      if (!m.paused && !m.muted && m.volume > 0 && m.currentTime > 0) return true;
    }
    return false;
  }

  /** 当前焦点元素（穿透 Shadow）；只用于身份比对 */
  focused(): Element | null {
    return deepActive(this.#win.document);
  }

  read(pageVisible: boolean, appLike: boolean, focusedAvoidZoneId: Signals['focusedAvoidZoneId']): Omit<Signals, 'stillReading'> {
    if (this.#blind) this.#look();
    const t = this.#now();
    const sinceScroll = t - this.#lastScroll;
    if (sinceScroll > 200) this.#scrollVel = 0;
    const p = this.#pointer;
    return {
      pointer: { x: p.x, y: p.y, speed: t - p.t > 120 ? 0 : p.speed, insideViewport: p.inside },
      scrollVelocityY: this.#scrollVel,
      isTyping: this.isTyping(),
      activeMediaPlaying: this.mediaPlaying(),
      idleMs: Math.max(0, t - this.#lastActivity),
      pageVisible,
      routeJustChanged: t - this.#routeChangedAt <= ROUTE_CHANGED_WINDOW_MS,
      hasSelection: this.#hasSelection,
      appLike,
      msSinceScroll: Number.isFinite(sinceScroll) ? sinceScroll : 1e9,
      focusedAvoidZoneId,
    };
  }

  dispose(): void {
    this.#ac.abort();
    this.media.clear();
    this.pressed = null;
  }
}

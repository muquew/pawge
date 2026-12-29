import type { PageSnapshot } from '@pawge/contracts';
import { ROUTE_CHANGED_WINDOW_MS, TYPING_WINDOW_MS } from './constants.js';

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
  /** 正被指针按住的交互元素（activeControl） */
  pressed: Element | null = null;
  readonly media: Set<HTMLMediaElement> = new Set();
  onRouteChange: () => void = () => undefined;
  onMediaChange: () => void = () => undefined;

  constructor(win: Window, now: () => number) {
    this.#win = win;
    this.#now = now;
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
    win.addEventListener('popstate', () => {
      this.markRoute();
    }, { signal });
    win.addEventListener('hashchange', () => {
      this.markRoute();
    }, { signal });
    const nav = (win as Partial<Pick<Window, 'navigation'>>).navigation;
    nav?.addEventListener('navigatesuccess', () => {
      this.markRoute();
    }, { signal });
  }

  /** 由滚动树在消费 window 位移时调用 */
  noteScroll(dy: number, dtMs: number): void {
    const t = this.#now();
    const v = dtMs > 0 ? (dy / dtMs) * 1000 : 0;
    this.#scrollVel = this.#scrollVel * 0.6 + v * 0.4;
    this.#lastScroll = t;
    this.#lastActivity = t;
  }

  markRoute(): void {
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

  read(pageVisible: boolean, appLike: boolean, focusedAvoidZoneId: Signals['focusedAvoidZoneId'], stillReading: boolean): Signals {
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
      stillReading,
    };
  }

  dispose(): void {
    this.#ac.abort();
    this.media.clear();
    this.pressed = null;
  }
}

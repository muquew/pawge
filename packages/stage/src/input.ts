import type { StageHooks } from '@pawge/contracts';
import { SWALLOW_TAIL_MS, TOUCHSTART_WARN_MS } from './constants.js';
import { GestureRecognizer, HoverTracker, type PointerKind } from './gestures.js';

export interface InputDeps {
  readonly win: Window;
  readonly viewportEl: HTMLElement;
  readonly hooks: StageHooks;
  readonly hotkeys: { readonly toggleVisible: string | null; readonly openMenu: string | null } | null;
  readonly now: () => number;
  /** 舞台当前是否可交互（隐藏、退让到弹窗后、选目标中时不接管任何按下） */
  readonly interactive: () => boolean;
  /** 菜单是否打开、某个节点是否属于舞台浮层（按在浮层上的事件不做宠物命中） */
  readonly isChromeTarget: (e: Event, x: number, y: number) => boolean;
  /** 按在了宠物上：这一下不再往下传，菜单自己听不见，由这里关掉开着的菜单 */
  readonly onPetPress: () => void;
}

interface Swallow {
  readonly pointerId: number;
  mousedownPending: boolean;
  /** 松手时间（还按着时为 null）；之后 SWALLOW_TAIL_MS 内的 click / auxclick / contextmenu 仍吞掉 */
  endedAt: number | null;
}

function kindOf(e: PointerEvent): PointerKind {
  return e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse';
}

/** 解析 "Alt+Shift+P" 一类快捷键；字母与数字按物理键位比较，与键盘布局无关 */
export function parseHotkey(spec: string): { readonly alt: boolean; readonly ctrl: boolean; readonly meta: boolean; readonly shift: boolean; readonly key: string } | null {
  const parts = spec.split('+').map((p) => p.trim()).filter((p) => p !== '');
  const key = parts.pop();
  if (key === undefined) return null;
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  return { alt: mods.has('alt'), ctrl: mods.has('ctrl') || mods.has('control'), meta: mods.has('meta') || mods.has('cmd'), shift: mods.has('shift'), key: key.toLowerCase() };
}

export function matchesHotkey(e: KeyboardEvent, hk: NonNullable<ReturnType<typeof parseHotkey>>): boolean {
  if (e.altKey !== hk.alt || e.ctrlKey !== hk.ctrl || e.metaKey !== hk.meta || e.shiftKey !== hk.shift) return false;
  if (/^[a-z]$/.test(hk.key)) return e.code === `Key${hk.key.toUpperCase()}`;
  if (/^[0-9]$/.test(hk.key)) return e.code === `Digit${hk.key}`;
  return e.key.toLowerCase() === hk.key;
}

/** 焦点是否在可编辑区（穿透 Shadow 找到真正的焦点元素） */
export function isEditableFocus(doc: Document): boolean {
  let el: Element | null = doc.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  if (!el) return false;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * 零侵入穿透输入管线（蓝图 3.3）。
 * 常态下舞台对指针完全透明；只有按在宠物像素上的那一串事件被独占，其余事件原样放行。
 */
export class InputPipeline {
  readonly gestures: GestureRecognizer;
  readonly hover: HoverTracker;
  readonly #d: InputDeps;
  readonly #ac = new AbortController();
  #swallow: Swallow | null = null;
  #pendingHover: { x: number; y: number; t: number } | null = null;
  #capturing: number | null = null;

  constructor(deps: InputDeps) {
    this.#d = deps;
    const { hooks } = deps;
    this.gestures = new GestureRecognizer({
      interaction: (slotId, event) => {
        hooks.onInteraction(slotId, event);
      },
      menu: (slotId, x, y) => {
        hooks.onMenuRequest({ slotId, x, y, via: 'pointer' });
      },
      dragBegan: (pointerId) => {
        this.#beginCapture(pointerId);
      },
      sequenceEnded: () => {
        this.#endCapture();
        if (this.#swallow) this.#swallow.endedAt = deps.now();
      },
    });
    this.hover = new HoverTracker((slotId, event) => {
      hooks.onInteraction(slotId, event);
    });
    this.#listen();
  }

  /** 每帧由调度器调用：按住计时与至多一次的悬停命中检测 */
  onAnimationFrame(now: number): void {
    this.gestures.tick(now);
    const p = this.#pendingHover;
    if (!p) return;
    this.#pendingHover = null;
    if (this.gestures.activePointerId !== null || !this.#d.interactive()) return;
    this.hover.sample(p.x, p.y, p.t, this.#d.hooks.hitTestSlots(p.x, p.y));
  }

  /** 强制结束当前按下序列（隐藏、退让、销毁时） */
  reset(): void {
    this.gestures.cancel(null, this.#d.now());
    this.#endCapture();
    this.#released();
  }

  dispose(): void {
    this.reset();
    this.#ac.abort();
  }

  #listen(): void {
    const { win, viewportEl } = this.#d;
    const signal = this.#ac.signal;
    const cap = { capture: true, signal } as const;
    const capPassive = { capture: true, passive: true, signal } as const;

    win.addEventListener('pointerdown', (e) => {
      this.#onPointerDown(e);
    }, cap);
    win.addEventListener('pointermove', (e) => {
      this.#onPointerMove(e);
    }, capPassive);
    // 本序列的抬起与取消同样只属于 Pawge：宿主既没收到按下，也不该收到落单的抬起
    win.addEventListener('pointerup', (e) => {
      if (e.pointerId !== this.gestures.activePointerId) {
        if (this.#released(e.pointerId)) e.stopImmediatePropagation();
        return;
      }
      e.stopImmediatePropagation();
      this.gestures.up({ pointerId: e.pointerId, x: e.clientX, y: e.clientY, t: this.#d.now() });
    }, capPassive);
    win.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== this.gestures.activePointerId) {
        if (this.#released(e.pointerId)) e.stopImmediatePropagation();
        return;
      }
      e.stopImmediatePropagation();
      this.gestures.cancel(e.pointerId, this.#d.now());
    }, capPassive);
    viewportEl.addEventListener('lostpointercapture', (e) => {
      if (e.pointerId === this.#capturing) this.gestures.cancel(e.pointerId, this.#d.now());
    }, { signal });
    win.addEventListener('blur', () => {
      this.reset();
    }, { signal });
    win.addEventListener('pointerout', (e) => {
      if (e.relatedTarget === null && e.pointerType === 'mouse') this.hover.leave(e.clientX, e.clientY);
    }, capPassive);

    // 按在宠物上的那一串：兼容鼠标事件与随后的 click / auxclick 在捕获阶段吞掉
    win.addEventListener('mousedown', (e) => {
      const s = this.#swallow;
      if (s?.mousedownPending === true) {
        s.mousedownPending = false;
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, cap);
    win.addEventListener('mouseup', (e) => {
      if (this.#swallowActive()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, cap);
    for (const type of ['click', 'auxclick'] as const) {
      win.addEventListener(type, (e) => {
        if (this.#swallowActive()) {
          e.preventDefault();
          e.stopImmediatePropagation();
          // 一串按下最多对应一次 click，到这里就收尾。auxclick 不行：Windows 上右键松手，先来 auxclick，再来 contextmenu
          if (type === 'click' && this.#swallow?.endedAt != null) this.#swallow = null;
        }
      }, cap);
    }
    // 浏览器自己的右键菜单：按在宠物上的那一下不许它出来。macOS、Linux 在按下时来，Windows 在松手时来（按多久都算），
    // 所以不按次数，松手后再等 SWALLOW_TAIL_MS。宠物的菜单和选目标的浮层上也不许，不然两个菜单叠在一起：
    // 连点两次右键，第二下就落在刚打开的菜单上；键盘上的菜单键同理
    win.addEventListener('contextmenu', (e) => {
      const onPet = this.#swallowActive();
      if (!onPet && !this.#d.isChromeTarget(e, e.clientX, e.clientY)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (onPet) this.gestures.menuNow();
    }, cap);

    // 整个舞台唯一的非被动 touchstart：只做 O(槽位数) 的包围盒比较
    win.addEventListener('touchstart', (e) => {
      const t0 = this.#d.now();
      const touch = e.changedTouches[0];
      if (touch && this.#d.interactive() && !this.#d.isChromeTarget(e, touch.clientX, touch.clientY) && this.#d.hooks.hitTestSlots(touch.clientX, touch.clientY) !== null) e.preventDefault();
      const spent = this.#d.now() - t0;
      if (spent > TOUCHSTART_WARN_MS) this.#d.hooks.onDiagnostic({ level: 'warn', code: 'stage.touchstart.slow', detail: `${spent.toFixed(2)}ms` });
    }, { capture: true, passive: false, signal });

    const hk = this.#d.hotkeys;
    const toggle = hk?.toggleVisible != null ? parseHotkey(hk.toggleVisible) : null;
    const menu = hk?.openMenu != null ? parseHotkey(hk.openMenu) : null;
    if (toggle || menu) {
      win.addEventListener('keydown', (e) => {
        if (e.repeat || isEditableFocus(win.document)) return;
        const action = toggle && matchesHotkey(e, toggle) ? 'toggleVisible' : menu && matchesHotkey(e, menu) ? 'openMenu' : null;
        if (action === null) return;
        e.preventDefault();
        this.#d.hooks.onHotkey(action);
      }, cap);
    }
  }

  /** 不成手势的那一下（右键、中键）松手了：收尾窗口从这时算起，按住不放的时候不算。返回这次松手是不是它的 */
  #released(pointerId?: number): boolean {
    const s = this.#swallow;
    if (s?.endedAt !== null || (pointerId !== undefined && s.pointerId !== pointerId)) return false;
    s.endedAt = this.#d.now();
    return true;
  }

  #swallowActive(): boolean {
    const s = this.#swallow;
    if (!s) return false;
    if (s.endedAt !== null && this.#d.now() - s.endedAt > SWALLOW_TAIL_MS) {
      this.#swallow = null;
      return false;
    }
    return true;
  }

  #onPointerDown(e: PointerEvent): void {
    const { hooks } = this.#d;
    const x = e.clientX;
    const y = e.clientY;
    // 1.4 第 1 步：任何按下先让路（用户的点击永远优先于宠物的 DOM 效果）
    hooks.preemptAtPoint(x, y);
    // 新的一次按下意味着上一串（按在宠物上的那串）的兼容鼠标事件与 click 都已过去：收尾窗口到此为止。
    // 否则松手后 0.5 秒内按别处（例如关掉菜单紧接着点工具栏）的 mousedown / click 会被误吞
    // 同一个指针又按下，上一串也早就结束了（松手在窗口外面，没听见）
    const last = this.#swallow;
    if (last && (last.endedAt !== null || last.pointerId === e.pointerId)) this.#swallow = null;
    if (!e.isPrimary || !this.#d.interactive() || this.#d.isChromeTarget(e, x, y)) return;
    const slotId = hooks.hitTestSlots(x, y);
    if (slotId === null) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.#swallow = { pointerId: e.pointerId, mousedownPending: true, endedAt: null };
    this.hover.leave(x, y);
    this.#d.onPetPress();
    this.gestures.down({ pointerId: e.pointerId, x, y, t: this.#d.now(), kind: kindOf(e), button: e.button }, slotId);
  }

  #onPointerMove(e: PointerEvent): void {
    const t = this.#d.now();
    if (e.pointerId === this.gestures.activePointerId) {
      // 合并事件：拖拽时用全部采样，保证抛掷速度准确
      const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      if (list.length > 1) for (const c of list) this.gestures.move({ pointerId: e.pointerId, x: c.clientX, y: c.clientY, t });
      else this.gestures.move({ pointerId: e.pointerId, x: e.clientX, y: e.clientY, t });
      return;
    }
    // 右键按在宠物上、拖到窗口外面才松手：回来时手已经松开
    if (e.buttons === 0) this.#released(e.pointerId);
    if (e.pointerType === 'mouse') this.#pendingHover = { x: e.clientX, y: e.clientY, t };
  }

  #beginCapture(pointerId: number): void {
    const el = this.#d.viewportEl;
    el.setAttribute('data-capturing', '');
    this.#capturing = pointerId;
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // 指针已不活动（例如在同一拍内松开）：复位由随后的 pointerup 完成
    }
  }

  #endCapture(): void {
    const el = this.#d.viewportEl;
    const id = this.#capturing;
    this.#capturing = null;
    el.removeAttribute('data-capturing');
    if (id !== null) {
      try {
        if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
      } catch {
        // 已释放
      }
    }
  }
}

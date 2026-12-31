import type { StageHooks } from '@pawge/contracts';
import { DRAG_UNHEARD_MS, SWALLOW_TAIL_MS, TOUCHSTART_WARN_MS } from './constants.js';
import { isFrame } from './frames.js';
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
  /** 这一点落在哪只宠物的气泡上 */
  readonly bubbleAt: (x: number, y: number) => string | null;
  /** 在宠物的菜单、选目标的浮层上按了右键（浏览器自己的菜单已经拦下） */
  readonly onOverlayMenu: (x: number, y: number) => void;
  /** 鼠标到了哪个元素上（进了嵌着的网页，从这儿起就听不见它了）；null 是离开了原来的 */
  readonly onOver: (target: EventTarget | null) => void;
  /** 画面里有没有嵌着的网页 */
  readonly framesInView: () => boolean;
  /** 有东西（文件、网页里能拖的）正被拖着，最多算到 until；null 是放下了 */
  readonly onDrag: (until: number | null) => void;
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

/** 按在网页弹出来的小窗（popover）里：它盖在宠物上面，看得见、想点的是它 */
function inPopover(e: Event): boolean {
  try {
    return e.composedPath().some((n) => n instanceof Element && n.matches(':popover-open'));
  } catch {
    return false; // 不认识 :popover-open 的旧浏览器也没有 popover
  }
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
  /** 鼠标这会儿在嵌着的网页里 */
  #inFrame = false;
  /** 刚吞掉一次 click，跟着来的 dblclick 也是它的 */
  #ateClick = false;
  /** 按在宠物上的手指（Touch.identifier） */
  readonly #fingers = new Set<number>();

  constructor(deps: InputDeps) {
    this.#d = deps;
    const { hooks } = deps;
    this.gestures = new GestureRecognizer({
      interaction: (slotId, event) => {
        if (event.type === 'grabStart') this.#hold(slotId);
        else if (event.type === 'throwRelease') this.#hold(null);
        hooks.onInteraction(slotId, event);
      },
      menu: (slotId, x, y, held) => {
        hooks.onMenuRequest({ slotId, x, y, via: 'pointer', ...(held ? { held } : {}) });
      },
      dragBegan: (pointerId) => {
        deps.viewportEl.setAttribute('data-capturing', '');
        this.#capture(pointerId);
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

  /** 拎在手里的那只画在别的宠物前面（样式见 host.ts） */
  #hold(slotId: string | null): void {
    for (const el of this.#d.viewportEl.querySelectorAll<HTMLElement>('.pawge-slot')) el.toggleAttribute('data-held', el.dataset['slot'] === slotId);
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
      // 手指按下时先归它按着的那一片（垫在 iframe 前面的），换给舞台时那一片也会报一声“丢了”：那不是松手
      if (e.target === viewportEl && e.pointerId === this.#capturing) this.gestures.cancel(e.pointerId, this.#d.now());
    }, { signal });
    win.addEventListener('blur', () => {
      this.reset();
    }, { signal });
    win.addEventListener('pointerout', (e) => {
      this.#inFrame = false;
      this.#d.onOver(null);
      if (e.relatedTarget === null && e.pointerType === 'mouse') this.hover.leave(e.clientX, e.clientY);
    }, capPassive);

    // 拖东西的时候一个指针事件都没有。网页自己的，放下时有 dragend；窗口外面拖来的文件，放下以后鼠标一动就算刚进来；
    // 只有从嵌着的网页里拖起、又放回它里面的，外面一声都听不见，到时候就当放下了
    win.addEventListener('dragenter', () => {
      this.#d.onDrag(this.#inFrame ? this.#d.now() + DRAG_UNHEARD_MS : Infinity);
    }, capPassive);
    win.addEventListener('dragend', () => {
      this.#d.onDrag(null);
    }, capPassive);
    win.addEventListener('pointerover', (e) => {
      this.#d.onDrag(null);
      const into = e.composedPath()[0] ?? null;
      this.#inFrame = isFrame(into);
      this.#d.onOver(into);
      if (!this.#inFrame) return;
      // 进去以后再没有 pointermove 了：这会儿就算离开，不然宠物以为鼠标一直停在身上
      if (e.pointerType !== 'mouse') return;
      this.#pendingHover = null;
      this.hover.leave(e.clientX, e.clientY);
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
        // 网页自己的脚本点的（element.click()）、键盘回车按的按钮，不是这根手指、这只鼠标的：访客拎着宠物时照样要管用
        if (type === 'click' && e.detail === 0) return;
        if (this.#swallowActive()) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.#ateClick ||= type === 'click';
          // 一串按下最多对应一次 click，到这里就收尾。auxclick 不行：Windows 上右键松手，先来 auxclick，再来 contextmenu
          if (type === 'click' && this.#swallow?.endedAt != null) this.#swallow = null;
        }
      }, cap);
    }
    win.addEventListener('dblclick', (e) => {
      if (!this.#ateClick) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, cap);
    // 浏览器自己的右键菜单：按在宠物上的那一下不许它出来。macOS、Linux 在按下时来，Windows 在松手时来（按多久都算），
    // 所以不按次数，松手后再等 SWALLOW_TAIL_MS。宠物的菜单和选目标的浮层上也不许，不然两个菜单叠在一起：
    // 连点两次右键，第二下就落在刚打开的菜单上；键盘上的菜单键同理
    win.addEventListener('contextmenu', (e) => {
      const onPet = this.#swallowActive();
      const onOverlay = !onPet && this.#d.isChromeTarget(e, e.clientX, e.clientY);
      // 手指长按、macOS 上按住 Control 点在气泡上：按下的那一刻看不出是要菜单，到这儿才知道
      const speaker = onPet || onOverlay || !this.#d.interactive() || inPopover(e) ? null : this.#d.bubbleAt(e.clientX, e.clientY);
      if (!onPet && !onOverlay && speaker === null) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (onPet) this.gestures.menuNow();
      else if (onOverlay) this.#d.onOverlayMenu(e.clientX, e.clientY);
      else if (speaker !== null) this.#d.hooks.onMenuRequest({ slotId: speaker, x: e.clientX, y: e.clientY, via: 'pointer' });
    }, cap);

    // 整个舞台唯一的非被动 touchstart：只做 O(槽位数) 的包围盒比较。
    // 按在宠物上的那根手指，从按下到抬起都不告诉网页：不然拎着宠物往旁边走，底下的轮播、可滑动的卡片也跟着翻
    win.addEventListener('touchstart', (e) => {
      // 第二根手指按下来：是要放大网页，不是要拎它。放下它，让浏览器去放大
      if (e.touches.length > 1) {
        this.gestures.cancel(null, this.#d.now());
        return;
      }
      // 屏幕上只有这一根：以前的都抬起了。拎着时底下的元素被网页删掉，抬手那一下传不到这儿，编号会一直留着
      if (e.touches.length === 1) this.#fingers.clear();
      const t0 = this.#d.now();
      const onPet = [...e.changedTouches].filter((c) => this.#d.interactive() && !this.#d.isChromeTarget(e, c.clientX, c.clientY) && !inPopover(e) && this.#d.hooks.hitTestSlots(c.clientX, c.clientY) !== null);
      if (onPet.length > 0) e.preventDefault();
      for (const c of onPet) this.#fingers.add(c.identifier);
      if (this.#onlyOurs(e)) e.stopImmediatePropagation();
      const spent = this.#d.now() - t0;
      if (spent > TOUCHSTART_WARN_MS) this.#d.hooks.onDiagnostic({ level: 'warn', code: 'stage.touchstart.slow', detail: `${spent.toFixed(2)}ms` });
    }, { capture: true, passive: false, signal });
    win.addEventListener('touchmove', (e) => {
      if (this.#onlyOurs(e)) e.stopImmediatePropagation();
    }, capPassive);
    for (const type of ['touchend', 'touchcancel'] as const) {
      win.addEventListener(type, (e) => {
        if (this.#onlyOurs(e)) e.stopImmediatePropagation();
        for (const c of e.changedTouches) this.#fingers.delete(c.identifier);
      }, capPassive);
    }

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

  /** 这次有动静的手指，是不是都按在宠物上 */
  #onlyOurs(e: TouchEvent): boolean {
    const moved = [...e.changedTouches];
    return moved.length > 0 && moved.every((c) => this.#fingers.has(c.identifier));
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
    this.#ateClick = false;
    if (!e.isPrimary || !this.#d.interactive() || this.#d.isChromeTarget(e, x, y) || inPopover(e)) return;
    // 右键宽一点：气泡上写着“右键点我”，点的多半就是气泡；走动中的宠物，瞄着点下去它已经挪开了半步。
    // 左键不这样：那儿有网页自己的链接和字
    const slotId = hooks.hitTestSlots(x, y) ?? (e.button === 2 ? this.#d.bubbleAt(x, y) ?? hooks.hitTestTrail?.(x, y) ?? null : null);
    if (slotId === null) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.#swallow = { pointerId: e.pointerId, mousedownPending: true, endedAt: null };
    this.hover.leave(x, y);
    this.#d.onPetPress();
    this.gestures.down({ pointerId: e.pointerId, x, y, t: this.#d.now(), kind: kindOf(e), button: e.button }, slotId);
    // 旁边有 iframe：手一滑就进了它里面，松开了外面也听不见，宠物会一直粘在鼠标上。从按下起就把这只指针留住
    if (this.gestures.activePointerId === e.pointerId && this.#d.framesInView()) this.#capture(e.pointerId);
  }

  #onPointerMove(e: PointerEvent): void {
    const t = this.#d.now();
    // 鼠标在听不见的地方松开了（窗口外面、嵌着的网页里）：回来时一个键都没按着，手里的就放下
    if (e.pointerId === this.gestures.activePointerId && e.pointerType === 'mouse' && e.buttons === 0) this.gestures.cancel(e.pointerId, t);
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

  #capture(pointerId: number): void {
    if (this.#capturing === pointerId) return;
    this.#capturing = pointerId;
    try {
      this.#d.viewportEl.setPointerCapture(pointerId);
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

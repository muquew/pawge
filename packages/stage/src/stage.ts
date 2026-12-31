import type {
  BubbleRenderPayload,
  ContextMenuAction,
  EntityId,
  PawgeRuntimeModules,
  PetMeta,
  PickCandidate,
  Rect2D,
  StageChromeProvider,
  StageController,
  StageHooks,
  StageViewportInfo,
} from '@pawge/contracts';
import { API_VERSION } from '@pawge/vocab';
import { HANDSHAKE_EVENT, STAGE_ORIGIN_ATTR } from './constants.js';
import { FrameCatcher } from './frames.js';
import { buildStageDom, findExistingStage, pressedIn, type StageDom } from './host.js';
import { InputPipeline } from './input.js';
import { FrameScheduler, type FrameClock, type StageTier } from './scheduler.js';
import { DomSlotSurfaces, WebGLCanvasPool } from './surfaces.js';
import { pickTarget } from './target-picker.js';
import { ViewportTracker } from './viewport.js';

export type StageOptions = Parameters<PawgeRuntimeModules['createStage']>[0];

/** 测试与特殊宿主可替换的环境 */
export interface StageEnv {
  readonly window: Window;
  readonly clock?: FrameClock | undefined;
  readonly now?: (() => number) | undefined;
  /**
   * 舞台由谁装上（蓝图 7.6 第 2 条）：'extension' 时宿主元素带 data-pawge-origin="extension"。
   * 站长 SDK（缺省 'site'）挂载时遇到扩展舞台，先经握手事件请它让位（type: 'evict'），扩展同步撤下舞台后站长舞台照常挂载。
   */
  readonly origin?: 'site' | 'extension' | undefined;
}

export class StageConflictError extends Error {
  readonly code = 'ERR_STAGE_CONFLICT' as const;
  readonly recoverable = true;
}

/** 握手协议（蓝图 3.1 第 3 条、7.6）：detail 一律为 JSON 字符串，跨扩展隔离世界也能读取 */
export interface HandshakeQuery {
  readonly type: 'query';
  readonly nonce: string;
}
export interface HandshakeReply {
  readonly type: 'reply';
  readonly nonce: string;
  readonly apiVersion: number;
  /** 是否接受访客宠物（扩展把用户自己的宠物交给站长舞台托管）；1.0 的舞台由组装根决定 */
  readonly guestPets: boolean;
}
/** 站长舞台请扩展舞台让位：扩展收到后必须在同一个事件分发里撤下自己的宿主元素 */
export interface HandshakeEvict {
  readonly type: 'evict';
  readonly nonce: string;
}

/**
 * 询问页面上已有的舞台（扩展与 SDK 共存时使用）；无舞台或超时返回 null。
 */
export function queryExistingStage(win: Window, timeoutMs = 300): Promise<HandshakeReply | null> {
  if (!findExistingStage(win.document)) return Promise.resolve(null);
  const nonce = Math.random().toString(36).slice(2);
  return new Promise((resolve) => {
    const ac = new AbortController();
    const timer = setTimeout(() => {
      ac.abort();
      resolve(null);
    }, timeoutMs);
    win.document.addEventListener(HANDSHAKE_EVENT, (e) => {
      const msg = parseHandshake(e);
      if (msg?.type === 'reply' && msg.nonce === nonce) {
        clearTimeout(timer);
        ac.abort();
        resolve(msg);
      }
    }, { signal: ac.signal });
    win.document.dispatchEvent(new CustomEvent(HANDSHAKE_EVENT, { detail: JSON.stringify({ type: 'query', nonce } satisfies HandshakeQuery) }));
  });
}

/** 站长舞台挂载前请页面上的扩展舞台让位；返回之后页面上是否仍有舞台 */
function evictExtensionStage(doc: Document): boolean {
  const existing = findExistingStage(doc);
  if (existing?.getAttribute(STAGE_ORIGIN_ATTR) !== 'extension') return existing !== null;
  const evict: HandshakeEvict = { type: 'evict', nonce: Math.random().toString(36).slice(2) };
  doc.dispatchEvent(new CustomEvent(HANDSHAKE_EVENT, { detail: JSON.stringify(evict) }));
  return findExistingStage(doc) !== null;
}

function parseHandshake(e: Event): HandshakeQuery | HandshakeReply | HandshakeEvict | null {
  const detail = (e as CustomEvent<unknown>).detail;
  if (typeof detail !== 'string') return null;
  try {
    const v = JSON.parse(detail) as unknown;
    if (typeof v === 'object' && v !== null && 'type' in v && 'nonce' in v) return v as HandshakeQuery | HandshakeReply | HandshakeEvict;
  } catch {
    // 非本协议的事件
  }
  return null;
}

interface Slot {
  readonly surfaces: DomSlotSurfaces;
}

/**
 * DOM 舞台（蓝图第 3 章）：StageController 的官方实现。
 * 只负责采集、归一化与呈现；一切判断与编排经 StageHooks 交回 core。
 */
export class DomStage implements StageController {
  readonly proxyHostElement: HTMLElement;
  readonly #win: Window;
  readonly #dom: StageDom;
  readonly #hooks: StageHooks;
  readonly #chrome: StageChromeProvider;
  readonly #baseZ: number;
  readonly #now: () => number;
  readonly #slots = new Map<string, Slot>();
  readonly #scheduler: FrameScheduler;
  readonly #viewport: ViewportTracker;
  readonly #input: InputPipeline;
  readonly #frames: FrameCatcher;
  readonly #ac = new AbortController();
  #visible = true;
  #modalYield = false;
  #picking = 0;
  #pick: AbortController | null = null;
  #disposed = false;
  /** 舞台共用的 WebGL 画布池：换皮在 canvas2d 与 webgl2 之间来回时复用上下文（P4.4） */
  readonly #glPool = new WebGLCanvasPool();

  constructor(opts: StageOptions, env: StageEnv) {
    const win = env.window;
    const doc = win.document;
    const origin = env.origin ?? 'site';
    // 站长的设置在自己的站点上永远优先：站长舞台遇到扩展舞台时请它让位（第 7.6 节第 2 条）
    const occupied = origin === 'site' ? evictExtensionStage(doc) : findExistingStage(doc) !== null;
    if (occupied) throw new StageConflictError('页面上已有 Pawge 舞台（同页单舞台，蓝图 7.6）');
    this.#win = win;
    this.#hooks = opts.hooks;
    this.#chrome = opts.chrome;
    this.#baseZ = opts.zIndex;
    this.#now = env.now ?? (() => win.performance.now());
    this.#dom = buildStageDom(doc, opts);
    if (origin === 'extension') this.#dom.host.setAttribute(STAGE_ORIGIN_ATTR, 'extension');
    this.proxyHostElement = this.#dom.proxiesEl;
    this.#frames = new FrameCatcher(doc, this.#dom.viewportEl, this.#dom.targetLayer, {
      boxOf: (slotId) => (this.#interactive && this.#slots.get(slotId)?.surfaces.container.hasAttribute('data-parked') === false ? this.#hooks.drawnBoxOf?.(slotId) ?? null : null),
      hitTest: (x, y) => this.#hooks.hitTestSlots(x, y),
    });

    const clock: FrameClock = env.clock ?? {
      requestFrame: (cb) => win.requestAnimationFrame(cb),
      cancelFrame: (h) => {
        win.cancelAnimationFrame(h);
      },
    };
    this.#scheduler = new FrameScheduler(
      clock,
      (frame) => {
        this.#frames.look(frame.nowMs, this.#slots.keys());
        try {
          this.#hooks.onFrame(frame);
        } finally {
          this.#frames.follow();
          for (const { slotId } of frame.dueSlots) this.#slots.get(slotId)?.surfaces.releaseIdle();
        }
      },
      (now) => {
        this.#input.onAnimationFrame(now);
      },
    );
    this.#viewport = new ViewportTracker(win, (info, prev) => {
      this.#onViewport(info, prev);
    });
    this.#input = new InputPipeline({
      win,
      viewportEl: this.#dom.viewportEl,
      hooks: opts.hooks,
      hotkeys: opts.hotkeys,
      now: this.#now,
      interactive: () => this.#interactive,
      onOver: (target) => {
        this.#frames.over(target);
      },
      framesInView: () => this.#frames.inView,
      onDrag: (until) => {
        this.#frames.aside(until);
      },
      isChromeTarget: (e, x, y) => pressedIn(this.#dom.chromeLayer, e, x, y) || pressedIn(this.#dom.targetLayer, e, x, y),
      onPetPress: () => {
        this.#chrome.closeContextMenu();
      },
      bubbleAt: (x, y) => {
        const p = this.#toChrome(x, y);
        return this.#chrome.bubbleAt?.(p.x, p.y) ?? null;
      },
      // 正挑地方时按右键：不挑了。按在宠物身上就是要它的菜单
      onOverlayMenu: (x, y) => {
        if (this.#pick === null) return;
        this.#pick.abort();
        const slotId = this.#hooks.hitTestSlots(x, y);
        if (slotId !== null) this.#hooks.onMenuRequest({ slotId, x, y, via: 'pointer' });
      },
    });
    this.#chrome.mount(this.#dom.chromeLayer);
    this.#layoutChrome(this.#viewport.info);
    this.#followZoom();
    this.#listenLifecycle();
  }

  get #interactive(): boolean {
    return this.#visible && !this.#modalYield && this.#picking === 0 && this.#viewport.info.pageVisible;
  }

  get viewport(): StageViewportInfo {
    return this.#viewport.info;
  }

  /** 当前整体帧率档（诊断用） */
  get frameTier(): StageTier {
    return this.#scheduler.tier;
  }

  /** 舞台宿主元素（测试与诊断用） */
  get hostElement(): HTMLElement {
    return this.#dom.host;
  }

  showBubble(payload: BubbleRenderPayload, peerAnchors: ReadonlyArray<{ readonly x: number; readonly y: number }>): void {
    const p = this.#toChrome(payload.anchorX, payload.anchorY);
    const body = payload.body && this.#rectToChrome(payload.body);
    this.#chrome.showBubble({ ...payload, anchorX: p.x, anchorY: p.y, keepOff: this.#rectsToChrome(payload.keepOff), body }, peerAnchors.map((a) => this.#toChrome(a.x, a.y)));
  }

  hideBubble(slotId: string): void {
    this.#chrome.hideBubble(slotId);
  }

  moveBubble(slotId: string, anchorX: number, anchorY: number, keepOff?: ReadonlyArray<Rect2D>, body?: Rect2D): void {
    const p = this.#toChrome(anchorX, anchorY);
    this.#chrome.moveBubble?.(slotId, p.x, p.y, this.#rectsToChrome(keepOff), body && this.#rectToChrome(body));
  }

  #rectsToChrome(rects: ReadonlyArray<Rect2D> | undefined): Rect2D[] | undefined {
    return rects?.map((r) => this.#rectToChrome(r));
  }

  #rectToChrome(r: Rect2D): Rect2D {
    const k = this.#viewport.info.pinchScale;
    const o = this.#toChrome(r.x, r.y);
    return { x: o.x, y: o.y, width: r.width * k, height: r.height * k };
  }

  openMenu(x: number, y: number, items: ReadonlyArray<ContextMenuAction>, opts: { readonly theme: 'light' | 'dark'; readonly via: 'pointer' | 'keyboard'; readonly keepOff?: Rect2D | undefined }): void {
    // 键盘打开时没有指针位置：放在可见区中央偏上
    const vis = this.#viewport.info.visible;
    const at = opts.via === 'keyboard' && !Number.isFinite(x) ? { x: vis.x + vis.width / 2, y: vis.y + vis.height / 3 } : { x, y };
    const p = this.#toChrome(at.x, at.y);
    this.#chrome.openContextMenu(p.x, p.y, items, opts.theme, opts.via, opts.keepOff && this.#rectToChrome(opts.keepOff));
  }

  closeMenu(): void {
    this.#chrome.closeContextMenu();
  }

  get menuOpen(): boolean {
    return this.#chrome.menuOpen?.() === true;
  }

  allocateSlotSurfaces(slotId: string, renderMode: PetMeta['renderMode']): DomSlotSurfaces {
    this.releaseSlotSurfaces(slotId);
    const container = this.#dom.createSlotContainer(slotId);
    let surfaces: DomSlotSurfaces;
    try {
      surfaces = new DomSlotSurfaces(container, renderMode, {
        dpr: () => this.#viewport.info.dpr,
        now: this.#now,
        viewport: () => this.#viewport.info,
        glPool: this.#glPool,
      });
    } catch (err) {
      container.remove();
      throw err;
    }
    this.#slots.set(slotId, { surfaces });
    this.#scheduler.addSlot(slotId, 'active');
    return surfaces;
  }

  releaseSlotSurfaces(slotId: string): void {
    const slot = this.#slots.get(slotId);
    if (!slot) return;
    this.#slots.delete(slotId);
    this.#frames.drop(slotId);
    this.#scheduler.removeSlot(slotId);
    slot.surfaces.destroy();
  }

  setModalYield(active: boolean, modalMinZIndex: number | null): void {
    this.#modalYield = active;
    this.#dom.setZIndex(active && modalMinZIndex !== null ? Math.max(0, modalMinZIndex - 1) : this.#baseZ);
    if (active) {
      this.#input.reset();
      this.#frames.clear();
    }
  }

  setVisible(visible: boolean): void {
    if (visible === this.#visible) return;
    this.#visible = visible;
    this.#dom.viewportEl.toggleAttribute('data-hidden', !visible);
    if (!visible) {
      this.#input.reset();
      this.#chrome.closeContextMenu();
    }
    this.#syncRunning();
  }

  setSlotFrameRate(slotId: string, tier: 'active' | 'idle' | 'sleep'): void {
    this.#scheduler.setTier(slotId, tier);
  }

  setSlotParked(slotId: string, parked: boolean): void {
    const slot = this.#slots.get(slotId);
    if (!slot) return;
    slot.surfaces.container.toggleAttribute('data-parked', parked);
    if (parked) this.#frames.drop(slotId);
    this.#scheduler.setParked(slotId, parked);
  }

  setSlotVeil(slotId: string, opacity: number): void {
    const slot = this.#slots.get(slotId);
    if (slot) slot.surfaces.container.style.opacity = opacity >= 1 ? '' : String(Math.max(0, opacity));
  }

  async pickTarget(candidates: ReadonlyArray<PickCandidate>, opts: { readonly timeoutMs: number; readonly signal: AbortSignal; readonly hint?: string | undefined; readonly theme?: 'light' | 'dark' | undefined; readonly avoid?: ReadonlyArray<Rect2D> | undefined; readonly again?: (() => ReadonlyArray<PickCandidate>) | undefined }): Promise<EntityId | null> {
    this.#picking++;
    this.#input.reset();
    this.#frames.clear();
    const cancel = new AbortController();
    this.#pick = cancel;
    const forward = (): void => {
      cancel.abort();
    };
    if (opts.signal.aborted) forward();
    opts.signal.addEventListener('abort', forward, { once: true });
    try {
      return await pickTarget({ layer: this.#dom.targetLayer, chromeLayer: this.#dom.chromeLayer, hint: opts.hint, theme: opts.theme, avoid: opts.avoid, labelFor: (c, i) => (c.ok === true ? String(i + 1) : `${String(i + 1)} · ${c.ok.reason}`) }, candidates, { timeoutMs: opts.timeoutMs, signal: cancel.signal, again: opts.again });
    } finally {
      opts.signal.removeEventListener('abort', forward);
      if (this.#pick === cancel) this.#pick = null;
      this.#picking--;
    }
  }

  saveFile(filename: string, mime: string, content: string): void {
    if (this.#disposed) return;
    const doc = this.#win.document;
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = doc.createElement('a');
    a.href = url;
    a.download = filename;
    a.hidden = true;
    this.#dom.chromeLayer.append(a);
    a.click();
    a.remove();
    // 下载在点击后异步开始；稍后再撤销对象 URL
    this.#win.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  openFile(accept: string): Promise<string | null> {
    if (this.#disposed) return Promise.resolve(null);
    const doc = this.#win.document;
    const input = doc.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.hidden = true;
    this.#dom.chromeLayer.append(input);
    return new Promise<string | null>((resolve) => {
      const done = (v: string | null): void => {
        input.remove();
        resolve(v);
      };
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (!file) {
          done(null);
          return;
        }
        file.text().then(done, () => done(null));
      }, { once: true });
      input.addEventListener('cancel', () => done(null), { once: true });
      input.click(); // 须在用户手势内同步调用（菜单项 onSelect）
    });
  }

  announce(text: string): void {
    const live = this.#dom.liveEl;
    // 先清空再写入，保证同一句话重复播报也会被读出
    live.textContent = '';
    this.#win.setTimeout(() => {
      if (!this.#disposed) live.textContent = text;
    }, 50);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#ac.abort();
    this.#input.dispose();
    this.#scheduler.dispose();
    this.#viewport.dispose();
    for (const id of [...this.#slots.keys()]) this.releaseSlotSurfaces(id);
    this.#glPool.dispose();
    this.#chrome.dispose();
    this.#dom.destroy();
  }

  #syncRunning(): void {
    this.#scheduler.setRunning(this.#visible && this.#viewport.info.pageVisible);
  }

  #toChrome(x: number, y: number): { x: number; y: number } {
    const v = this.#viewport.info;
    return { x: (x - v.visible.x) * v.pinchScale, y: (y - v.visible.y) * v.pinchScale };
  }

  /** 浮层层跟随可见区，并以 1 / pinchScale 反向缩放：双指放大时菜单文字不跟着变大（蓝图 3.1） */
  #layoutChrome(v: StageViewportInfo): void {
    const s = this.#dom.chromeLayer.style;
    s.width = `${String(v.visible.width * v.pinchScale)}px`;
    s.height = `${String(v.visible.height * v.pinchScale)}px`;
    s.transform = `translate(${String(v.visible.x)}px, ${String(v.visible.y)}px) scale(${String(1 / v.pinchScale)})`;
  }

  #onViewport(info: StageViewportInfo, prev: StageViewportInfo): void {
    if (info.dpr !== prev.dpr) for (const slot of this.#slots.values()) slot.surfaces.setDpr(info.dpr);
    this.#layoutChrome(info);
    if (info.pageVisible !== prev.pageVisible) {
      if (!info.pageVisible) this.#input.reset();
      this.#syncRunning();
    }
    this.#hooks.onViewportChange(info);
  }

  /** 网页中途改了根元素的缩放（字号按钮、窗口变窄换了一档）：舞台在页面里占的尺寸跟着变，这时重新对齐 */
  #followZoom(): void {
    const Observer = (this.#win as Window & typeof globalThis).ResizeObserver as typeof ResizeObserver | undefined;
    if (!Observer) return;
    // 放到下一帧再改：在回调里改尺寸，浏览器会往网页的 window 上报一条 ResizeObserver loop 错误
    const ro = new Observer(() => {
      if (!this.#dom.zoomStale()) return;
      this.#win.requestAnimationFrame(() => {
        if (!this.#ac.signal.aborted) this.#dom.syncZoom();
      });
    });
    ro.observe(this.#dom.viewportEl);
    this.#ac.signal.addEventListener('abort', () => {
      ro.disconnect();
    });
  }

  #listenLifecycle(): void {
    const win = this.#win;
    const signal = this.#ac.signal;
    for (const type of ['beforeprint', 'afterprint', 'pagehide', 'pageshow'] as const) {
      win.addEventListener(type, () => {
        this.#hooks.onLifecycle(type);
      }, { signal });
    }
    win.document.addEventListener('visibilitychange', () => {
      this.#viewport.refresh();
      this.#hooks.onLifecycle(win.document.visibilityState === 'hidden' ? 'hidden' : 'visible');
    }, { signal });
    win.document.addEventListener(HANDSHAKE_EVENT, (e) => {
      const msg = parseHandshake(e);
      if (msg?.type !== 'query') return;
      const reply: HandshakeReply = { type: 'reply', nonce: msg.nonce, apiVersion: API_VERSION, guestPets: false };
      win.document.dispatchEvent(new CustomEvent(HANDSHAKE_EVENT, { detail: JSON.stringify(reply) }));
    }, { signal });
  }
}

/** PawgeRuntimeModules.createStage 的官方实现 */
export function createStage(opts: StageOptions, env: StageEnv = { window: globalThis.window }): StageController {
  return new DomStage(opts, env);
}

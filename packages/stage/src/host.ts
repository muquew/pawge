import { STAGE_HOST_TAG } from '@pawge/vocab';

/** 舞台基础样式（蓝图 3.1）：全部写在 Shadow 内；宿主 document 永不插入 <style> */
export const BASE_CSS = `
@media print { :host { display: none !important; } }
.pawge-viewport { position: absolute; inset: 0; overflow: hidden; pointer-events: none; contain: strict; }
.pawge-viewport[data-capturing] { pointer-events: auto; touch-action: none; cursor: grabbing; }
.pawge-viewport[data-hidden], .pawge-slot[data-parked] { display: none; }
.pawge-sandbox-proxies, .pawge-slot, .pawge-target-layer { position: absolute; inset: 0; pointer-events: none; }
/* The pet in the visitor's hand is in front of the others, but not of what is said or chosen */
.pawge-slot[data-held] { z-index: 1; }
.pawge-target-layer, .pawge-chrome-layer { z-index: 2; }
.pawge-slot > canvas { position: absolute; left: 0; top: 0; pointer-events: none; will-change: transform; }
/* Over an embedded page, which keeps every press to itself: clear pads in the shape of the pet (frames.ts) */
.pawge-pads { position: absolute; left: 0; top: 0; width: 0; height: 0; pointer-events: none; }
.pawge-pad { position: absolute; pointer-events: auto; user-select: none; -webkit-user-select: none; }
.pawge-target-layer[data-active] { pointer-events: auto; cursor: crosshair; }
.pawge-target { position: absolute; box-sizing: border-box; border-radius: 6px; outline: 2px dashed rgba(22, 19, 15, 0.6); outline-offset: 3px; background: rgba(255, 225, 74, 0.1); box-shadow: 0 0 0 5px rgba(255, 253, 248, 0.45); }
.pawge-target[data-ok="false"] { outline: none; background: none; box-shadow: none; cursor: not-allowed; }
.pawge-target[data-ok="true"]:hover, .pawge-target[data-current] { outline: 2.5px solid #16130f; background: rgba(255, 225, 74, 0.32); box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.8); }
.pawge-target[data-current][data-ok="false"] { outline-color: rgba(128, 128, 128, 0.8); background: rgba(128, 128, 128, 0.12); }
.pawge-chrome-layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; pointer-events: none; }
.pawge-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
`;

/**
 * Default chrome (used by DefaultChrome; a custom StageChromeProvider may append its own styles under hostLayer).
 * Paper and ink, like a printed label: it has to sit on any site, light or dark, without looking like part of it.
 * Same elevation language as the Pawge site: an ink outline and a hard offset shadow, never a blur. The bubble's
 * tail is a little paper ribbon with a swallow-tail notch (a bookmark's tail), outlined in ink, with the same ribbon
 * shape offset as its shadow. Plain box-shadow and clip-path, no CSS filter: the bubble follows the pet every frame,
 * and a filter would be re-rasterised on each move (costly in WebKit's software path).
 */
export const CHROME_CSS = `
.pawge-bubble, .pawge-menu, .pawge-pick-hint { --pw-bg: #fffdf8; --pw-ink: #16130f; --pw-ink-2: #6f675c; --pw-rule: rgba(22, 19, 15, 0.13); --pw-hover: rgba(22, 19, 15, 0.06); --pw-accent: #ffe14a; --pw-focus: #2a5bff; --pw-edge: #16130f; --pw-drop: #16130f; font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; color: var(--pw-ink); background: var(--pw-bg); }
.pawge-bubble[data-theme="dark"], .pawge-menu[data-theme="dark"], .pawge-pick-hint[data-theme="dark"] { --pw-bg: #1d1a16; --pw-ink: #f4f1ea; --pw-ink-2: #a9a195; --pw-rule: rgba(255, 255, 255, 0.14); --pw-hover: rgba(255, 255, 255, 0.08); --pw-focus: #8aa8ff; --pw-edge: #f4f1ea; --pw-drop: #000000; }
.pawge-bubble { position: absolute; max-width: 240px; padding: 6px 11px 7px; border-radius: 10px; font-size: 13.5px; line-height: 1.4; font-weight: 600; letter-spacing: -0.005em; box-shadow: 0 0 0 1.5px var(--pw-edge), 2.5px 2.5px 0 1.5px var(--pw-drop); pointer-events: none; white-space: pre-wrap; text-wrap: pretty; overflow-wrap: anywhere; opacity: 0; transform: translateY(4px) scale(0.96); transform-origin: var(--tail-x, 50%) 100%; transition: opacity 140ms ease, transform 180ms cubic-bezier(0.2, 0.9, 0.3, 1.3); }
.pawge-bubble[data-shown] { opacity: 1; transform: none; }
.pawge-bubble::before, .pawge-bubble-tail { content: ""; position: absolute; left: var(--tail-x, 50%); top: calc(100% - 2px); width: 28px; height: 26px; margin-left: -12px; }
.pawge-bubble::before { background: var(--pw-drop); clip-path: polygon(4.5px 4.5px, 24.5px 4.5px, 24.5px 24.5px, 14.5px 17.5px, 4.5px 24.5px); }
.pawge-bubble-tail::before, .pawge-bubble-tail::after { content: ""; position: absolute; inset: 0; }
.pawge-bubble-tail::before { background: var(--pw-edge); clip-path: polygon(2px 2px, 22px 2px, 22px 22px, 12px 15px, 2px 22px); }
.pawge-bubble-tail::after { background: var(--pw-bg); clip-path: polygon(3.5px 0, 20.5px 0, 20.5px 19.1px, 12px 13.2px, 3.5px 19.1px); }
.pawge-bubble[data-side]::before, .pawge-bubble[data-side] .pawge-bubble-tail { display: none; }
.pawge-bubble[data-below] { transform-origin: var(--tail-x, 50%) 0; }
.pawge-bubble[data-below]::before, .pawge-bubble[data-below] .pawge-bubble-tail { top: auto; bottom: calc(100% - 2px); }
.pawge-bubble[data-below]::before { clip-path: polygon(4.5px 100%, 4.5px 6.5px, 14.5px 13.5px, 24.5px 6.5px, 24.5px 100%); }
.pawge-bubble[data-below] .pawge-bubble-tail::before { clip-path: polygon(2px 24px, 2px 4px, 12px 11px, 22px 4px, 22px 24px); }
.pawge-bubble[data-below] .pawge-bubble-tail::after { clip-path: polygon(3.5px 26px, 3.5px 6.9px, 12px 12.8px, 20.5px 6.9px, 20.5px 26px); }
.pawge-bubble-icon { margin-right: 5px; }
.pawge-menu { position: absolute; z-index: 1; user-select: none; -webkit-user-select: none; box-sizing: border-box; min-width: 188px; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; padding: 6px; border-radius: 12px; font-size: 13.5px; line-height: 1.3; box-shadow: 0 0 0 1.5px var(--pw-edge), 4px 4px 0 1.5px var(--pw-drop); pointer-events: auto; outline: none; }
.pawge-menu[hidden] { display: none; }
.pawge-menuitem { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; min-height: 32px; padding: 7px 10px; border-radius: 8px; cursor: default; position: relative; font-weight: 500; }
@media (hover: none) { .pawge-menuitem { min-height: 44px; } }
.pawge-menuitem:focus-visible { background: var(--pw-hover); box-shadow: inset 0 0 0 2px var(--pw-focus); }
.pawge-menuitem:hover { background: var(--pw-accent); color: #16130f; box-shadow: none; }
.pawge-menuitem:hover .pawge-menuitem-arrow { color: #16130f; }
.pawge-menuitem[aria-disabled="true"] { color: var(--pw-ink-2); }
.pawge-menuitem[data-back] { margin-bottom: 4px; font-weight: 700; }
.pawge-menuitem-label { flex: 1; }
.pawge-menuitem-check { width: 1em; text-align: center; }
.pawge-menuitem-arrow { color: var(--pw-ink-2); }
.pawge-menuitem-badge { width: 7px; height: 7px; border-radius: 50%; background: #d4412b; margin-inline-start: 6px; flex: none; }
.pawge-menuitem-progress { position: absolute; left: 10px; right: 10px; bottom: 3px; height: 2px; border-radius: 1px; background: var(--pw-rule); }
.pawge-menuitem-progress > span { display: block; height: 100%; border-radius: 1px; background: var(--pw-ink); }
.pawge-pick-hint { position: absolute; left: 50%; bottom: max(24px, env(safe-area-inset-bottom, 0px) + 8px); transform: translateX(-50%); width: max-content; max-width: calc(100% - 2 * max(16px, env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px))); box-sizing: border-box; padding: 9px 16px; border-radius: 28px; font-size: 14px; font-weight: 600; line-height: 1.35; text-align: center; text-wrap: balance; box-shadow: 0 0 0 1.5px var(--pw-edge), 3px 3px 0 1.5px var(--pw-drop); pointer-events: none; }
.pawge-pick-hint[data-at="top"] { top: max(24px, env(safe-area-inset-top, 0px) + 8px); bottom: auto; }
.pawge-listbox { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) { .pawge-bubble { transition: none; transform: none; } }
@media (max-width: 600px) { .pawge-bubble { max-width: min(208px, calc(100vw - 40px)); padding: 5px 10px 6px; border-radius: 9px; font-size: 13px; } }
`;

/**
 * 网页给根元素设的缩放（html { zoom: .9 }，按窗口宽度缩小整页的做法）：整页连同舞台一起被缩放，而元素位置、鼠标坐标、
 * 滚动距离都是缩放之后的实际像素，照着画就再缩一次，宠物画到半空里、出了屏幕。舞台反着缩放回来，里面的 1px 就是屏幕上的 1px
 */
export function rootZoom(doc: Document): number {
  const html = doc.documentElement;
  const known = (html as { readonly currentCSSZoom?: number }).currentCSSZoom ?? parseFloat(doc.defaultView?.getComputedStyle(html).getPropertyValue('zoom') ?? '');
  return known > 0 ? known : 1;
}

function hostCss(zIndex: number, zoom: number): string {
  return `:host { all: initial !important;${zoom === 1 ? '' : ` zoom: ${String(1 / zoom)} !important;`} direction: ltr !important; display: block !important; position: fixed !important; inset: 0 !important; width: auto !important; height: auto !important; margin: 0 !important; padding: 0 !important; border: 0 !important; pointer-events: none !important; z-index: ${String(zIndex)} !important; contain: layout style !important; }`;
}

export interface StageDom {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  readonly viewportEl: HTMLElement;
  readonly proxiesEl: HTMLElement;
  readonly targetLayer: HTMLElement;
  readonly chromeLayer: HTMLElement;
  readonly liveEl: HTMLElement;
  setZIndex(z: number): void;
  /** 根元素的缩放和舞台现在抵消的不一样了（rootZoom） */
  zoomStale(): boolean;
  syncZoom(): void;
  /** 只做出来，不放进页面：宠物画得出来了才放（addSlotContainer） */
  createSlotContainer(slotId: string): HTMLElement;
  addSlotContainer(slot: HTMLElement): void;
  destroy(): void;
}

function supportsAdopted(doc: Document): boolean {
  const view = doc.defaultView;
  if (!view) return false;
  try {
    const sheet = new view.CSSStyleSheet();
    sheet.replaceSync('');
    return 'adoptedStyleSheets' in view.ShadowRoot.prototype;
  } catch {
    return false;
  }
}

/**
 * 这一下按在 el 里面吗。window 上听到的事件从 closed Shadow 里出来时，composedPath() 只剩宿主元素，看不见里面按的是谁
 * （默认就是 closed；只认 composedPath 的话，按菜单项会被当成按在菜单外面），这时改问 Shadow 自己那一点上是什么
 */
export function pressedIn(el: Element, e: Event, x: number, y: number): boolean {
  const path = e.composedPath();
  if (path.includes(el)) return true;
  const tree = el.getRootNode();
  if (!('host' in tree) || path[0] !== (tree as ShadowRoot).host) return false;
  return el.contains((tree as ShadowRoot).elementFromPoint(x, y));
}

/**
 * 构建舞台 DOM（蓝图 3.1 结构图）：<pawge-stage-host> → closed/open Shadow → viewport（代理体层、槽位、选目标层）+ 浮层层。
 * 样式优先 adoptedStyleSheets；不支持时在 Shadow 内回退为带 styleNonce 的 <style>。
 */
export function buildStageDom(doc: Document, opts: { readonly zIndex: number; readonly shadowMode: 'closed' | 'open'; readonly styleNonce: string | null }): StageDom {
  const host = doc.createElement(STAGE_HOST_TAG);
  const root = host.attachShadow({ mode: opts.shadowMode });
  let z = opts.zIndex;
  let zoom = rootZoom(doc);
  let apply: () => void;
  const view = doc.defaultView;
  if (view && supportsAdopted(doc)) {
    const hostSheet = new view.CSSStyleSheet();
    const base = new view.CSSStyleSheet();
    base.replaceSync(BASE_CSS + CHROME_CSS);
    root.adoptedStyleSheets = [hostSheet, base];
    apply = () => {
      hostSheet.replaceSync(hostCss(z, zoom));
    };
  } else {
    const hostStyle = doc.createElement('style');
    const base = doc.createElement('style');
    if (opts.styleNonce !== null) {
      hostStyle.nonce = opts.styleNonce;
      base.nonce = opts.styleNonce;
    }
    base.textContent = BASE_CSS + CHROME_CSS;
    root.append(hostStyle, base);
    apply = () => {
      hostStyle.textContent = hostCss(z, zoom);
    };
  }
  apply();

  const div = (cls: string): HTMLElement => {
    const el = doc.createElement('div');
    el.className = cls;
    return el;
  };
  const viewportEl = div('pawge-viewport');
  const proxiesEl = div('pawge-sandbox-proxies');
  const targetLayer = div('pawge-target-layer');
  // 3.5 第 1 条：宠物、代理体与选目标层永不进入可访问性树；aria-hidden 不加在宿主元素上
  for (const el of [proxiesEl, targetLayer]) el.setAttribute('aria-hidden', 'true');
  const chromeLayer = div('pawge-chrome-layer');
  const liveEl = div('pawge-live');
  liveEl.setAttribute('aria-live', 'polite');
  liveEl.setAttribute('role', 'status');
  chromeLayer.append(liveEl);
  viewportEl.append(proxiesEl, targetLayer, chromeLayer);
  root.append(viewportEl);
  doc.documentElement.append(host);

  return {
    host,
    root,
    viewportEl,
    proxiesEl,
    targetLayer,
    chromeLayer,
    liveEl,
    setZIndex: (next) => {
      z = next;
      apply();
    },
    zoomStale: () => rootZoom(doc) !== zoom,
    syncZoom: () => {
      zoom = rootZoom(doc);
      apply();
    },
    createSlotContainer(slotId) {
      const slot = div('pawge-slot');
      slot.dataset['slot'] = slotId;
      slot.setAttribute('aria-hidden', 'true');
      return slot;
    },
    addSlotContainer(slot) {
      viewportEl.insertBefore(slot, targetLayer);
    },
    destroy() {
      host.remove();
    },
  };
}

/** 文档里是否已有 Pawge 舞台（蓝图 3.1 第 3 条、7.6） */
export function findExistingStage(doc: Document): Element | null {
  return doc.querySelector(STAGE_HOST_TAG);
}

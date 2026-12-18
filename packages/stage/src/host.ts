import { STAGE_HOST_TAG } from '@pawge/vocab';

/** 舞台基础样式（蓝图 3.1）：全部写在 Shadow 内；宿主 document 永不插入 <style> */
export const BASE_CSS = `
@media print { :host { display: none !important; } }
.pawge-viewport { position: absolute; inset: 0; overflow: hidden; pointer-events: none; contain: strict; }
.pawge-viewport[data-capturing] { pointer-events: auto; touch-action: none; cursor: grabbing; }
.pawge-viewport[data-hidden], .pawge-slot[data-parked] { display: none; }
.pawge-sandbox-proxies, .pawge-slot, .pawge-target-layer { position: absolute; inset: 0; pointer-events: none; }
.pawge-slot > canvas { position: absolute; left: 0; top: 0; pointer-events: none; will-change: transform; }
.pawge-target-layer[data-active] { pointer-events: auto; cursor: crosshair; }
.pawge-target { position: absolute; box-sizing: border-box; border-radius: 6px; border: 2px dashed rgba(64, 132, 255, 0.95); background: rgba(64, 132, 255, 0.10); }
.pawge-target[data-ok="false"] { border-color: rgba(128, 128, 128, 0.6); background: rgba(128, 128, 128, 0.12); cursor: not-allowed; }
.pawge-target[data-current] { border-style: solid; background: rgba(64, 132, 255, 0.22); }
.pawge-chrome-layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; pointer-events: none; }
.pawge-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
`;

/** 默认浮层外观（DefaultChrome 使用；自定义 StageChromeProvider 可自行在 hostLayer 的根节点追加样式） */
export const CHROME_CSS = `
.pawge-bubble { position: absolute; max-width: 240px; padding: 6px 10px; border-radius: 12px; font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1d2230; background: #fff; box-shadow: 0 2px 10px rgba(0,0,0,0.16); pointer-events: none; white-space: pre-wrap; overflow-wrap: anywhere; opacity: 0; transform: translateY(4px); transition: opacity 140ms ease, transform 140ms ease; }
.pawge-bubble[data-shown] { opacity: 1; transform: none; }
.pawge-bubble[data-theme="dark"] { color: #eef1f6; background: #262b36; box-shadow: 0 2px 10px rgba(0,0,0,0.5); }
.pawge-bubble::after { content: ""; position: absolute; left: var(--tail-x, 50%); bottom: -6px; margin-left: -6px; border: 6px solid transparent; border-bottom: 0; border-top-color: inherit; }
.pawge-bubble-icon { margin-right: 4px; }
.pawge-menu { position: absolute; min-width: 176px; padding: 4px; border-radius: 10px; font: 13px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1d2230; background: #fff; box-shadow: 0 6px 24px rgba(0,0,0,0.22); pointer-events: auto; outline: none; }
.pawge-menu[data-theme="dark"] { color: #eef1f6; background: #262b36; }
.pawge-menu[hidden] { display: none; }
.pawge-menuitem { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 10px; border-radius: 6px; cursor: default; position: relative; }
.pawge-menuitem:focus-visible, .pawge-menuitem:hover { background: rgba(64, 132, 255, 0.14); }
.pawge-menuitem[aria-disabled="true"] { opacity: 0.45; }
.pawge-menuitem-label { flex: 1; }
.pawge-menuitem-check { width: 1em; text-align: center; }
.pawge-menuitem-arrow { opacity: 0.6; }
.pawge-menuitem-badge { width: 7px; height: 7px; border-radius: 50%; background: #e5484d; margin-inline-start: 6px; flex: none; }
.pawge-menuitem-progress { position: absolute; left: 10px; right: 10px; bottom: 2px; height: 2px; border-radius: 1px; background: rgba(64, 132, 255, 0.25); }
.pawge-menuitem-progress > span { display: block; height: 100%; border-radius: 1px; background: rgba(64, 132, 255, 0.9); }
.pawge-listbox { position: absolute; left: 50%; bottom: 24px; transform: translateX(-50%); max-height: 40%; overflow: auto; padding: 4px; border-radius: 10px; font: 13px/1.3 system-ui, sans-serif; color: #1d2230; background: #fff; box-shadow: 0 6px 24px rgba(0,0,0,0.22); pointer-events: auto; }
.pawge-option { padding: 6px 10px; border-radius: 6px; }
.pawge-option[aria-selected="true"] { background: rgba(64, 132, 255, 0.18); }
.pawge-option[aria-disabled="true"] { opacity: 0.45; }
@media (prefers-reduced-motion: reduce) { .pawge-bubble { transition: none; transform: none; } }
@media (max-width: 600px) { .pawge-bubble { max-width: min(200px, calc(100vw - 32px)); padding: 4px 8px; border-radius: 10px; font-size: 12px; } }
`;

function hostCss(zIndex: number): string {
  return `:host { all: initial !important; display: block !important; position: fixed !important; inset: 0 !important; width: auto !important; height: auto !important; margin: 0 !important; padding: 0 !important; border: 0 !important; pointer-events: none !important; z-index: ${String(zIndex)} !important; contain: layout style !important; }`;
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
  createSlotContainer(slotId: string): HTMLElement;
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
 * 构建舞台 DOM（蓝图 3.1 结构图）：<pawge-stage-host> → closed/open Shadow → viewport（代理体层、槽位、选目标层）+ 浮层层。
 * 样式优先 adoptedStyleSheets；不支持时在 Shadow 内回退为带 styleNonce 的 <style>。
 */
export function buildStageDom(doc: Document, opts: { readonly zIndex: number; readonly shadowMode: 'closed' | 'open'; readonly styleNonce: string | null }): StageDom {
  const host = doc.createElement(STAGE_HOST_TAG);
  const root = host.attachShadow({ mode: opts.shadowMode });
  let setZ: (z: number) => void;
  const view = doc.defaultView;
  if (view && supportsAdopted(doc)) {
    const hostSheet = new view.CSSStyleSheet();
    hostSheet.replaceSync(hostCss(opts.zIndex));
    const base = new view.CSSStyleSheet();
    base.replaceSync(BASE_CSS + CHROME_CSS);
    root.adoptedStyleSheets = [hostSheet, base];
    setZ = (z) => {
      hostSheet.replaceSync(hostCss(z));
    };
  } else {
    const hostStyle = doc.createElement('style');
    const base = doc.createElement('style');
    if (opts.styleNonce !== null) {
      hostStyle.nonce = opts.styleNonce;
      base.nonce = opts.styleNonce;
    }
    hostStyle.textContent = hostCss(opts.zIndex);
    base.textContent = BASE_CSS + CHROME_CSS;
    root.append(hostStyle, base);
    setZ = (z) => {
      hostStyle.textContent = hostCss(z);
    };
  }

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
    setZIndex: (z) => {
      setZ(z);
    },
    createSlotContainer(slotId) {
      const slot = div('pawge-slot');
      slot.dataset['slot'] = slotId;
      slot.setAttribute('aria-hidden', 'true');
      viewportEl.insertBefore(slot, targetLayer);
      return slot;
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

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
.pawge-target { position: absolute; box-sizing: border-box; border-radius: 8px; border: 2px dashed rgba(232, 85, 62, 0.9); background: rgba(232, 85, 62, 0.08); transition: background-color 120ms ease, box-shadow 120ms ease; }
.pawge-target[data-ok="false"] { border-color: rgba(120, 112, 106, 0.55); background: rgba(120, 112, 106, 0.10); cursor: not-allowed; }
.pawge-target[data-current] { border-style: solid; background: rgba(232, 85, 62, 0.16); box-shadow: 0 0 0 4px rgba(232, 85, 62, 0.14); }
.pawge-chrome-layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; pointer-events: none; }
.pawge-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
`;

/** 默认浮层外观（DefaultChrome 使用；自定义 StageChromeProvider 可自行在 hostLayer 的根节点追加样式） */
export const CHROME_CSS = `
.pawge-bubble, .pawge-menu, .pawge-listbox { --pawge-ink: #221f1d; --pawge-paper: #fffdfb; --pawge-line: rgba(34, 31, 29, 0.11); --pawge-tint: rgba(232, 85, 62, 0.11); --pawge-accent: #c0412b; font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; color: var(--pawge-ink); background: var(--pawge-paper); border: 1px solid var(--pawge-line); -webkit-font-smoothing: antialiased; }
.pawge-bubble[data-theme="dark"], .pawge-menu[data-theme="dark"], .pawge-listbox[data-theme="dark"] { --pawge-ink: #f4f1ed; --pawge-paper: #2b2826; --pawge-line: rgba(255, 255, 255, 0.11); --pawge-tint: rgba(255, 255, 255, 0.09); --pawge-accent: #ff8a74; }
.pawge-bubble { position: absolute; max-width: 240px; padding: 7px 12px 8px; border-radius: 14px; font-size: 13px; font-weight: 500; line-height: 1.45; box-shadow: 0 1px 1px rgba(34, 31, 29, 0.05), 0 4px 10px -2px rgba(34, 31, 29, 0.10), 0 14px 30px -10px rgba(34, 31, 29, 0.18); pointer-events: none; white-space: pre-wrap; overflow-wrap: anywhere; opacity: 0; transform: translateY(6px) scale(0.9); transform-origin: var(--tail-x, 50%) calc(100% + 6px); transition: opacity 160ms ease-out, transform 280ms cubic-bezier(0.2, 1.4, 0.4, 1); }
.pawge-bubble[data-below] { transform-origin: var(--tail-x, 50%) -6px; transform: translateY(-6px) scale(0.9); }
.pawge-bubble[data-shown] { opacity: 1; transform: none; }
.pawge-bubble[data-theme="dark"] { box-shadow: 0 1px 1px rgba(0, 0, 0, 0.3), 0 8px 24px -6px rgba(0, 0, 0, 0.55); }
.pawge-bubble::after { content: ""; position: absolute; left: var(--tail-x, 50%); bottom: -5px; width: 9px; height: 9px; margin-left: -5.5px; box-sizing: border-box; background: inherit; border-right: 1px solid var(--pawge-line); border-bottom: 1px solid var(--pawge-line); border-bottom-right-radius: 3px; transform: rotate(45deg); }
.pawge-bubble[data-below]::after { bottom: auto; top: -5px; border: 0; border-left: 1px solid var(--pawge-line); border-top: 1px solid var(--pawge-line); border-radius: 3px 0 0 0; }
.pawge-bubble-icon { margin-right: 5px; }
.pawge-menu { position: absolute; min-width: 196px; padding: 6px; border-radius: 14px; font-size: 13px; font-weight: 500; line-height: 1.3; box-shadow: 0 1px 2px rgba(34, 31, 29, 0.06), 0 10px 24px -6px rgba(34, 31, 29, 0.18), 0 28px 56px -20px rgba(34, 31, 29, 0.22); pointer-events: auto; outline: none; transform-origin: 0 0; animation: pawge-pop 150ms cubic-bezier(0.2, 0.9, 0.3, 1); }
.pawge-menu[data-theme="dark"] { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.4), 0 16px 40px -10px rgba(0, 0, 0, 0.6); }
.pawge-menu[hidden] { display: none; }
@keyframes pawge-pop { from { opacity: 0; transform: translateY(-3px) scale(0.97); } }
.pawge-menuitem { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 10px; width: 100%; min-height: 32px; padding: 7px 10px; border-radius: 8px; cursor: default; position: relative; transition: background-color 90ms ease; }
.pawge-menuitem:hover, .pawge-menuitem:focus-visible, .pawge-menuitem[aria-expanded="true"] { background: var(--pawge-tint); }
.pawge-menuitem:focus-visible { box-shadow: inset 0 0 0 1.5px var(--pawge-accent); }
.pawge-menuitem[aria-disabled="true"] { opacity: 0.42; }
.pawge-menuitem-label { flex: 1; }
.pawge-menuitem-check { width: 1em; text-align: center; color: var(--pawge-accent); font-weight: 700; }
.pawge-menuitem-arrow { opacity: 0.45; font-size: 15px; line-height: 1; }
.pawge-menuitem-badge { width: 7px; height: 7px; border-radius: 50%; background: #e8553e; box-shadow: 0 0 0 2px var(--pawge-paper); margin-inline-start: 6px; flex: none; }
.pawge-menuitem-progress { position: absolute; left: 10px; right: 10px; bottom: 3px; height: 2px; border-radius: 1px; background: rgba(232, 85, 62, 0.2); overflow: hidden; }
.pawge-menuitem-progress > span { display: block; height: 100%; border-radius: 1px; background: #e8553e; }
.pawge-listbox { position: absolute; left: 50%; bottom: 24px; transform: translateX(-50%); max-height: 40%; overflow: auto; padding: 6px; border-radius: 14px; font-size: 13px; font-weight: 500; line-height: 1.3; box-shadow: 0 1px 2px rgba(34, 31, 29, 0.06), 0 10px 24px -6px rgba(34, 31, 29, 0.18); pointer-events: auto; }
.pawge-option { padding: 7px 10px; border-radius: 8px; }
.pawge-option[aria-selected="true"] { background: var(--pawge-tint); box-shadow: inset 0 0 0 1.5px var(--pawge-accent); }
.pawge-option[aria-disabled="true"] { opacity: 0.42; }
@media (prefers-reduced-motion: reduce) { .pawge-bubble, .pawge-bubble[data-below] { transition: opacity 120ms linear; transform: none; } .pawge-menu { animation: none; } .pawge-menuitem, .pawge-target { transition: none; } }
@media (max-width: 600px) { .pawge-bubble { max-width: min(200px, calc(100vw - 32px)); padding: 5px 10px 6px; border-radius: 12px; font-size: 12px; } }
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

/**
 * 模态检测（蓝图 3.4 第 1 条）：
 * - 原生 #top-layer（`<dialog>:modal`、全屏）：modalActive，modalMinZIndex 为 null（无法靠 z-index 退让）；
 * - 自定义弹窗（`[aria-modal="true"]`、`role="dialog"` / `alertdialog` 且可见，或铺满视口的半透明 fixed 遮罩）：
 *   取它所在根层叠上下文的有效 z-index 作为 modalMinZIndex。
 */
export interface ModalState {
  readonly active: boolean;
  readonly minZIndex: number | null;
}

const NONE: ModalState = Object.freeze({ active: false, minZIndex: null });

/** 用 showModal() 打开的对话框：它外面的整页都点不中 */
export function nativeModals(doc: Document): Element[] {
  try {
    return [...doc.querySelectorAll('dialog:modal')];
  } catch {
    // 不支持 :modal 的旧内核：退化为 open 且带 aria-modal 的 dialog
    return [...doc.querySelectorAll('dialog[open][aria-modal="true"]')];
  }
}

function nativeModal(doc: Document): boolean {
  return doc.fullscreenElement !== null || nativeModals(doc).length > 0;
}

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const s = el.ownerDocument.defaultView?.getComputedStyle(el);
  return s !== undefined && s.visibility !== 'hidden' && s.display !== 'none' && Number.parseFloat(s.opacity) > 0.05;
}

/** 沿祖先链找到挂在根层叠上下文上的那一层，返回其 z-index；整条链都没有显式 z-index 时为 0 */
export function rootStackingZ(el: Element): number {
  const win = el.ownerDocument.defaultView;
  if (!win) return 0;
  let z = 0;
  let cur: Element | null = el;
  while (cur && cur !== el.ownerDocument.documentElement) {
    const s = win.getComputedStyle(cur);
    const zi = Number.parseInt(s.zIndex, 10);
    const parent: Element | null = cur.parentElement;
    const parentDisplay = parent ? win.getComputedStyle(parent).display : '';
    const flexChild = parentDisplay.includes('flex') || parentDisplay.includes('grid');
    if (Number.isFinite(zi) && (s.position !== 'static' || flexChild)) z = zi; // 越靠近根的覆盖越内层的
    const root = cur.getRootNode();
    cur = parent ?? (root instanceof ShadowRoot ? root.host : null);
  }
  return z;
}

/** 额外的遮罩候选（扫描时发现的铺满视口半透明 fixed 层） */
export function detectModal(doc: Document, overlays: ReadonlyArray<Element>): ModalState {
  if (nativeModal(doc)) return { active: true, minZIndex: null };
  const candidates = new Set<Element>();
  for (const el of doc.querySelectorAll('[aria-modal="true"], [role="dialog"], [role="alertdialog"]')) {
    if (el.tagName === 'DIALOG' && !el.hasAttribute('open')) continue;
    if (el.getAttribute('role') === 'dialog' && el.getAttribute('aria-modal') !== 'true' && el.tagName !== 'DIALOG') continue;
    if (visible(el)) candidates.add(el);
  }
  for (const o of overlays) if (o.isConnected && visible(o)) candidates.add(o);
  if (candidates.size === 0) return NONE;
  let min = Infinity;
  for (const c of candidates) min = Math.min(min, rootStackingZ(c));
  return { active: true, minZIndex: Number.isFinite(min) ? min : 0 };
}

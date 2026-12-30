/**
 * 禁碰名单（蓝图 5.5 第 1 条）：命中则一律拒绝签发租约。
 * 只看标签、属性名与属性存在性，从不读取任何值或文字。
 */

/** 元素自身或任一祖先命中即拒绝 */
const SELF_OR_ANCESTOR = [
  'input', 'textarea', 'select', 'option',
  '[contenteditable]:not([contenteditable="false"])', '[role="textbox"]', '[role="combobox"]', '[role="searchbox"]',
  '.CodeMirror', '.cm-editor', '.monaco-editor', '.ProseMirror', '.ql-editor', '.ace_editor', '.tox-edit-area',
  '[data-pawge-sensitive]', '[data-pawge-ignore]', '[data-pawge-no-fx]',
  'iframe', 'video', 'audio', 'canvas', 'object', 'embed',
].join(',');

/** 子树中含有即拒绝（变换整块会连带移动它们） */
const IN_SUBTREE = [
  'input', 'textarea', 'select', '[contenteditable]:not([contenteditable="false"])',
  '[data-pawge-sensitive]', '[data-pawge-ignore]', '[data-pawge-no-fx]',
  'iframe', 'video', 'audio', 'canvas', 'object', 'embed',
].join(',');

/** 名单里认的属性：借来只看不动的那一块，标上了哪个也要马上放手 */
export const FORBIDDING_ATTRS: string[] = ['contenteditable', 'role', 'data-pawge-sensitive', 'data-pawge-ignore', 'data-pawge-no-fx'];

/** 表单敏感区：含密码框或支付 / 一次性验证码自动填充字段的表单 */
const SENSITIVE_FORM_FIELDS = 'input[type="password"], [autocomplete^="cc-"], [autocomplete="one-time-code"]';

function isModalDialog(el: Element): boolean {
  try {
    return el.matches(':modal');
  } catch {
    return el.hasAttribute('open');
  }
}

/** 跨 Shadow 边界取父元素 */
export function composedParent(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

/** 元素是否命中禁碰名单 */
export function isForbiddenTarget(el: Element): boolean {
  if (!el.isConnected) return true;
  if (el.querySelector(IN_SUBTREE) !== null) return true;
  for (let cur: Element | null = el; cur; cur = composedParent(cur)) {
    if (cur.matches(SELF_OR_ANCESTOR)) return true;
    // 原生顶层 <dialog>（showModal 打开）内的元素
    if (cur.tagName === 'DIALOG' && isModalDialog(cur)) return true;
    if (cur.tagName === 'FORM' && cur.querySelector(SENSITIVE_FORM_FIELDS) !== null) return true;
    // 自定义元素（未开放 Shadow 的）内部状态不可知
    if (cur === el && cur.tagName.includes('-') && cur.shadowRoot === null) return true;
  }
  return false;
}

/** a 是否为 b 本身或 b 的（跨 Shadow）祖先 */
export function composedContains(a: Node, b: Node): boolean {
  for (let cur: Node | null = b; cur; ) {
    if (cur === a) return true;
    if (cur.parentNode) cur = cur.parentNode;
    else if (cur instanceof ShadowRoot) cur = cur.host;
    else cur = null;
  }
  return false;
}

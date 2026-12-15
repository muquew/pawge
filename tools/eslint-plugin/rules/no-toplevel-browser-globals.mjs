// @ts-check

/**
 * 服务端渲染安全（蓝图 7.5）：模块顶层不得访问浏览器全局。
 * 只有被推迟到函数、方法或实例字段初始化器中执行的访问才允许；`typeof x` 探测始终允许。
 * 注意 `class X extends HTMLElement {}` 写在模块顶层同样会在 Node 中抛错，需放进工厂函数。
 */

const BROWSER_GLOBALS = new Set([
  'window', 'document', 'navigator', 'location', 'history', 'screen', 'visualViewport', 'devicePixelRatio',
  'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'customElements', 'matchMedia', 'getComputedStyle',
  'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'CSS',
  'HTMLElement', 'Element', 'Node', 'Document', 'ShadowRoot', 'HTMLCanvasElement', 'CSSStyleSheet', 'Highlight',
  'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'BroadcastChannel', 'AudioContext', 'OffscreenCanvas',
  'Image', 'Animation', 'KeyframeEffect', 'PointerEvent', 'CustomEvent', 'Range', 'TreeWalker', 'NodeFilter',
]);

/** @param {any} scope */
function isDeferred(scope) {
  for (let s = scope; s; s = s.upper) {
    if (s.type === 'function' || s.type === 'class-field-initializer') return true;
    if (s.type === 'module' || s.type === 'global') return false;
  }
  return false;
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: { toplevel: '模块顶层不得访问浏览器全局 `{{name}}`，以保证在 Node 与边缘运行时中可安全 import（蓝图 7.5）。' },
  },
  create(context) {
    return {
      'Program:exit'(program) {
        const globalScope = context.sourceCode.getScope(program);
        for (const ref of globalScope.through) {
          const id = /** @type {any} */ (ref.identifier);
          if (!BROWSER_GLOBALS.has(id.name)) continue;
          if (/** @type {any} */ (ref).isTypeReference && !/** @type {any} */ (ref).isValueReference) continue;
          if (id.parent?.type === 'UnaryExpression' && id.parent.operator === 'typeof') continue;
          if (isDeferred(ref.from)) continue;
          context.report({ node: id, messageId: 'toplevel', data: { name: id.name } });
        }
      },
    };
  },
};

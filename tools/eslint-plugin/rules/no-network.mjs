// @ts-check
import { isGlobalReference, propertyName, refersToGlobal } from './util.mjs';

/**
 * 零网络外发与隐私禁区（蓝图 9.1、11.3）：封禁网络 API、Cookie 与剪贴板。
 * @type {import('eslint').Rule.RuleModule}
 */
export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      network: '零网络外发：禁止使用 `{{name}}`（蓝图 9.1、11.3）。',
      cookie: '隐私禁区：禁止访问 `document.cookie`（蓝图 11.3）。',
      clipboard: '隐私禁区：禁止访问 `navigator.clipboard`（蓝图 11.3）。',
      beacon: '零网络外发：禁止使用 `navigator.sendBeacon`（蓝图 9.1）。',
    },
  },
  create(context) {
    const NETWORK_GLOBALS = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport'];
    return {
      Identifier(node) {
        if (!NETWORK_GLOBALS.includes(node.name)) return;
        /** @type {any} */
        const parent = node.parent;
        // 作为属性名出现（obj.fetch 的 fetch）不算全局引用；window.fetch 由 MemberExpression 分支处理
        if (parent?.type === 'MemberExpression' && parent.property === node && !parent.computed) return;
        if (parent?.type === 'Property' && parent.key === node && !parent.computed) return;
        if (parent?.type?.startsWith('TS')) return;
        if (isGlobalReference(context, node)) context.report({ node, messageId: 'network', data: { name: node.name } });
      },
      MemberExpression(node) {
        const prop = propertyName(node);
        if (prop === null) return;
        if (NETWORK_GLOBALS.includes(prop) && refersToGlobal(context, node, prop)) {
          context.report({ node, messageId: 'network', data: { name: prop } });
        }
        if (prop === 'cookie' && refersToGlobal(context, node.object, 'document')) context.report({ node, messageId: 'cookie' });
        if (prop === 'clipboard' && refersToGlobal(context, node.object, 'navigator')) context.report({ node, messageId: 'clipboard' });
        if (prop === 'sendBeacon' && refersToGlobal(context, node.object, 'navigator')) context.report({ node, messageId: 'beacon' });
      },
    };
  },
};


// @ts-check
import { propertyName } from './util.mjs';

/**
 * 往返缓存友好（蓝图 6.2、11.1）：全系统禁止注册 `unload` / `beforeunload`。
 * @type {import('eslint').Rule.RuleModule}
 */
export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: { unload: '禁止监听 `{{name}}`：它会让宿主页面失去往返缓存资格，请改用 `pagehide`（蓝图 11.1）。' },
  },
  create(context) {
    return {
      CallExpression(node) {
        const prop = propertyName(node.callee);
        if (prop !== 'addEventListener') return;
        const first = /** @type {any} */ (node.arguments[0]);
        if (first?.type === 'Literal' && (first.value === 'unload' || first.value === 'beforeunload')) {
          context.report({ node, messageId: 'unload', data: { name: first.value } });
        }
      },
      AssignmentExpression(node) {
        const prop = propertyName(node.left);
        if (prop === 'onunload' || prop === 'onbeforeunload') context.report({ node, messageId: 'unload', data: { name: prop.slice(2) } });
      },
    };
  },
};

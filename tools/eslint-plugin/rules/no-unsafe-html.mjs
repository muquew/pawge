// @ts-check
import { isGlobalReference, propertyName, refersToGlobal } from './util.mjs';

/**
 * CSP 与 Trusted Types 安全（蓝图 2.3、11.4）：禁止一切字符串到代码或标记的注入。
 * @type {import('eslint').Rule.RuleModule}
 */
export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      html: '禁止经 `{{name}}` 注入 HTML 字符串，请用 createElement / textContent 构建节点（蓝图 2.3）。',
      evalLike: '禁止 `{{name}}`：字符串形式的代码执行会在 CSP 与 Trusted Types 站点报错（蓝图 2.3）。',
      stringTimer: '禁止向 `{{name}}` 传入字符串（蓝图 2.3）。',
    },
  },
  create(context) {
    /** @param {any} arg */
    const isStringish = (arg) => arg && ((arg.type === 'Literal' && typeof arg.value === 'string') || arg.type === 'TemplateLiteral' || (arg.type === 'BinaryExpression' && arg.operator === '+'));
    return {
      AssignmentExpression(node) {
        const prop = propertyName(node.left);
        if (prop === 'innerHTML' || prop === 'outerHTML' || prop === 'srcdoc') context.report({ node, messageId: 'html', data: { name: prop } });
      },
      CallExpression(node) {
        const callee = /** @type {any} */ (node.callee);
        const prop = propertyName(callee);
        if (prop === 'insertAdjacentHTML' || prop === 'createContextualFragment' || prop === 'setHTMLUnsafe' || prop === 'parseHTMLUnsafe') {
          context.report({ node, messageId: 'html', data: { name: prop } });
        }
        if ((prop === 'write' || prop === 'writeln') && refersToGlobal(context, callee.object, 'document')) {
          context.report({ node, messageId: 'html', data: { name: `document.${prop}` } });
        }
        for (const name of ['eval', 'Function']) {
          if (refersToGlobal(context, callee, name)) context.report({ node, messageId: 'evalLike', data: { name } });
        }
        for (const name of ['setTimeout', 'setInterval']) {
          if ((refersToGlobal(context, callee, name) || prop === name) && isStringish(node.arguments[0])) {
            context.report({ node, messageId: 'stringTimer', data: { name } });
          }
        }
      },
      NewExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'Function' && isGlobalReference(context, node.callee)) {
          context.report({ node, messageId: 'evalLike', data: { name: 'new Function' } });
        }
      },
    };
  },
};

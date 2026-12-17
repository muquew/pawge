// @ts-check
import { isPureWriteTarget, propertyName } from './util.mjs';

/**
 * 扩展不读标签页地址与标题（蓝图 7.7 第 1 条）：授予主机权限后浏览器允许扩展读取对应标签页的 `url` / `title`，
 * 扩展代码仍由本规则静态禁止。扩展代码里一律不读这些属性名（含解构与带这些键的标签查询条件），
 * 只允许纯赋值（给扩展自己的节点设置提示文字）。本页主机名经内容脚本读取 `location.hostname`，不经标签页对象。
 */
const TAB_PROPS = new Set(['url', 'pendingUrl', 'title', 'favIconUrl']);

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      read: '扩展禁止读取标签页的 `{{prop}}`（蓝图 7.7 第 1 条）。',
      query: '扩展禁止按 `{{prop}}` 查询标签页（蓝图 7.7 第 1 条）。',
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        const prop = propertyName(node);
        if (prop === null || !TAB_PROPS.has(prop) || isPureWriteTarget(node)) return;
        context.report({ node, messageId: 'read', data: { prop } });
      },
      ObjectPattern(node) {
        for (const p of node.properties) {
          if (p.type !== 'Property') continue;
          const key = p.key.type === 'Identifier' && !p.computed ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null;
          if (key !== null && TAB_PROPS.has(key)) context.report({ node: p, messageId: 'read', data: { prop: key } });
        }
      },
      CallExpression(node) {
        // tabs.query({ url }) / tabs.query({ title }) 等价于读取
        const callee = node.callee;
        if (callee.type !== 'MemberExpression' || propertyName(callee) !== 'query') return;
        const arg = node.arguments[0];
        if (arg?.type !== 'ObjectExpression') return;
        for (const p of arg.properties) {
          if (p.type !== 'Property') continue;
          const key = p.key.type === 'Identifier' && !p.computed ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null;
          if (key !== null && TAB_PROPS.has(key)) context.report({ node: p, messageId: 'query', data: { prop: key } });
        }
      },
    };
  },
};

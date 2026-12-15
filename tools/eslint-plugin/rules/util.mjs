// @ts-check
/** @typedef {import('estree').Node} Node */

/**
 * 取成员表达式的静态属性名（`a.b` 与 `a['b']`），动态属性返回 null。
 * @param {any} node
 * @returns {string | null}
 */
export function propertyName(node) {
  if (node.type !== 'MemberExpression') return null;
  if (!node.computed && node.property.type === 'Identifier') return node.property.name;
  if (node.computed && node.property.type === 'Literal' && typeof node.property.value === 'string') return node.property.value;
  return null;
}

/**
 * 该成员表达式是否只是被赋值的目标（`x.textContent = ...`），而不是被读取。
 * 复合赋值（`+=`）同时读取，视为读取。
 * @param {any} node
 */
export function isPureWriteTarget(node) {
  const parent = node.parent;
  return parent?.type === 'AssignmentExpression' && parent.left === node && parent.operator === '=';
}

/**
 * 标识符是否指向全局变量（不是被局部声明遮蔽的同名变量）。
 * @param {import('eslint').Rule.RuleContext} context
 * @param {any} node Identifier
 */
export function isGlobalReference(context, node) {
  let scope = context.sourceCode.getScope(node);
  while (scope) {
    const variable = scope.set.get(node.name);
    if (variable) return variable.defs.length === 0;
    if (!scope.upper) break;
    scope = scope.upper;
  }
  return true;
}

/**
 * 表达式是否是对某个全局对象的引用，允许经 `window.` / `globalThis.` / `self.` 前缀访问。
 * @param {import('eslint').Rule.RuleContext} context
 * @param {any} node
 * @param {string} name
 */
export function refersToGlobal(context, node, name) {
  if (node.type === 'Identifier') return node.name === name && isGlobalReference(context, node);
  if (node.type === 'MemberExpression' && propertyName(node) === name) {
    const obj = node.object;
    return obj.type === 'Identifier' && ['window', 'globalThis', 'self'].includes(obj.name) && isGlobalReference(context, obj);
  }
  return false;
}

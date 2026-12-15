// @ts-check
import { ESLintUtils } from '@typescript-eslint/utils';
import { isPureWriteTarget, propertyName } from './util.mjs';

/**
 * 隐私禁区（蓝图 9.1、11.3）：禁止读取宿主节点的文本、值与标记。
 *
 * 规则借助类型信息判断属性属于哪个 DOM 接口，因此不会误伤迭代器结果的 `.value` 等同名属性；
 * 纯赋值（`el.textContent = '...'`，用于构建 Pawge 自己的节点）不算读取。
 * `Range` / `Selection` 的 `toString()` 同样是读取页面文字。
 * 唯一豁免：`packages/dom-sandbox/src/glyph-read.ts`，在 ESLint 配置中按文件关闭本规则。
 */

const CONTENT_PROPS = new Set(['value', 'textContent', 'innerText', 'outerText', 'innerHTML', 'outerHTML', 'nodeValue', 'data', 'wholeText']);
const DOM_OWNER = /^(Node|Element|CharacterData|Text|Comment|ProcessingInstruction|Attr|HTML\w*Element|SVG\w*Element|MathMLElement|RadioNodeList|ElementInternals)$/;
const TEXT_SOURCES = /^(Range|StaticRange|AbstractRange|Selection)$/;

/**
 * @param {import('typescript').Symbol | undefined} sym
 * @param {RegExp} owners
 */
function declaredOnDomInterface(sym, owners) {
  for (const decl of sym?.declarations ?? []) {
    const file = decl.getSourceFile().fileName;
    if (!/lib\.dom(\.\w+)?\.d\.ts$/.test(file)) continue;
    /** @type {any} */
    const parent = decl.parent;
    const ownerName = parent?.name?.text;
    if (typeof ownerName === 'string' && owners.test(ownerName)) return true;
  }
  return false;
}

/**
 * @param {import('typescript').Type} type
 * @param {string} prop
 * @param {RegExp} owners
 * @returns {'dom' | 'unknown' | 'safe'}
 */
function classify(type, prop, owners) {
  const flags = type.getFlags();
  // any / unknown：无法证明安全，按读取宿主内容处理
  if (flags & 1 /* Any */ || flags & 2 /* Unknown */) return 'unknown';
  const parts = type.isUnion() ? type.types : [type];
  for (const t of parts) {
    if (declaredOnDomInterface(t.getProperty(prop), owners)) return 'dom';
  }
  return 'safe';
}

export default ESLintUtils.RuleCreator.withoutDocs({
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      read: '隐私禁区：不得读取宿主节点的 `{{prop}}`（蓝图 9.1、11.3）。',
      readUnknown: '隐私禁区：无法确认 `{{prop}}` 的所属类型，按读取宿主内容处理；请给对象标注具体类型（蓝图 9.1）。',
      rangeText: '隐私禁区：不得经 `{{type}}.toString()` 读取页面文字；单字读取只允许在 dom-sandbox 的 glyph-read 模块中进行（蓝图 9.1）。',
    },
  },
  defaultOptions: [],
  create(context) {
    const services = ESLintUtils.getParserServices(context);
    return {
      MemberExpression(node) {
        const prop = propertyName(node);
        if (prop === null) return;
        if (CONTENT_PROPS.has(prop)) {
          if (isPureWriteTarget(node)) return;
          const verdict = classify(services.getTypeAtLocation(node.object), prop, DOM_OWNER);
          if (verdict === 'dom') context.report({ node, messageId: 'read', data: { prop } });
          else if (verdict === 'unknown' && (prop === 'textContent' || prop === 'innerText' || prop === 'innerHTML' || prop === 'outerHTML' || prop === 'outerText' || prop === 'nodeValue' || prop === 'wholeText')) {
            context.report({ node, messageId: 'readUnknown', data: { prop } });
          }
          return;
        }
        if (prop === 'toString' && node.parent?.type === 'CallExpression' && node.parent.callee === node) {
          const type = services.getTypeAtLocation(node.object);
          const parts = type.isUnion() ? type.types : [type];
          for (const t of parts) {
            const name = t.getSymbol()?.getName();
            if (name !== undefined && TEXT_SOURCES.test(name)) {
              context.report({ node, messageId: 'rangeText', data: { type: name } });
              return;
            }
          }
        }
      },
    };
  },
});

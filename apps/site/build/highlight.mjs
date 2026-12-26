// @ts-check
/**
 * 代码块的颜色，构建时就上好，安装页（components/Code.astro）和接入细节（astro.config.mjs 的 Markdown）用同一套。
 * CSP 不许写内联样式，所以只产出 class；颜色在 styles/site.css 的 .t-*。主题里的颜色只当记号用，不会出现在网页上。
 */
import { createHighlighter } from 'shiki';

/** class 名 → 归它管的语法。越往后越优先，越具体的也越优先 */
const KINDS = /** @type {const} */ ({
  punct: ['punctuation', 'meta.brace', 'keyword.operator', 'storage.type.function.arrow'],
  comment: ['comment', 'punctuation.definition.comment'],
  string: ['string', 'punctuation.definition.string', 'string punctuation'],
  word: ['keyword', 'storage', 'keyword.operator.new', 'keyword.operator.expression', 'variable.language'],
  value: ['constant', 'support.constant', 'constant.numeric', 'constant.language'],
  name: ['entity.name.function', 'support.function', 'entity.name.type', 'entity.name.class', 'support.class'],
  tag: ['entity.name.tag', 'support.class.component', 'entity.name.tag support.class.component'],
  attr: ['entity.other.attribute-name', 'meta.attribute entity.other.attribute-name', 'meta.directive entity.other.attribute-name'],
});
const kinds = Object.keys(KINDS);
/** @param {number} i */
const mark = (i) => `#0000${(i + 1).toString(16).padStart(2, '0')}`;

/** @type {import('shiki').ThemeRegistration} */
export const theme = {
  name: 'pawge',
  type: 'dark',
  fg: '#ffffff',
  bg: '#000000',
  settings: Object.values(KINDS).map((scope, i) => ({ scope: [...scope], settings: { foreground: mark(i) } })),
};

/** @param {string | undefined} color 主题里的颜色 → class；普通的字没有 class */
export function kindOf(color) {
  const i = color === undefined ? -1 : kinds.findIndex((_, k) => mark(k) === color.toLowerCase());
  return i < 0 ? undefined : `t-${String(kinds[i])}`;
}

/** @type {import('shiki').ShikiTransformer} Markdown 里的代码块：style 换成 class */
export const styleToClass = {
  name: 'pawge-style-to-class',
  pre(node) {
    delete node.properties['style'];
    // Shiki 当代码块都要左右滚；配置参考里的代码自己换行，多出来的只是 Tab 键白停的地方
    delete node.properties['tabindex'];
  },
  span(node) {
    const color = /color:(#\w+)/.exec(String(node.properties['style'] ?? ''))?.[1];
    delete node.properties['style'];
    const kind = kindOf(color);
    if (kind) node.properties['class'] = kind;
  },
};

/** 内容安全策略：指令名和带引号的来源。Shiki 没有现成的。 @type {import('shiki').LanguageRegistration} */
export const csp = {
  name: 'csp',
  scopeName: 'source.csp',
  repository: {},
  patterns: [
    { match: "'[^']*'", name: 'string.quoted.single.csp' },
    { match: '\\b[a-z]+(?:-[a-z]+)+\\b', name: 'keyword.other.directive.csp' },
    { match: ';', name: 'punctuation.terminator.csp' },
  ],
};

const highlighter = await createHighlighter({ themes: [theme], langs: ['html', 'typescript', 'tsx', 'vue', 'svelte'] });

/**
 * 一段代码拆成一串上了色的小段；`data-…="…"` 单独包一层（whole），换行时不从连字符那里拆开。
 * @param {string} code
 * @param {string} lang
 * @returns {{ whole: boolean, parts: { text: string, kind: string | undefined }[] }[]}
 */
export function highlight(code, lang) {
  /** @type {{ text: string, kind: string | undefined, at: number }[]} */
  const parts = [];
  for (const [i, line] of highlighter.codeToTokensBase(code, { lang: /** @type {import('shiki').BundledLanguage} */ (lang), theme }).entries()) {
    if (i > 0) parts.push({ text: '\n', kind: undefined, at: (parts.at(-1)?.at ?? 0) + (parts.at(-1)?.text.length ?? 0) });
    for (const t of line) parts.push({ text: t.content, kind: kindOf(t.color), at: t.offset });
  }
  const cuts = [...code.matchAll(/data-[\w-]+="[^"]*"/g)].map((m) => ({ from: m.index, to: m.index + m[0].length }));
  /** @type {ReturnType<typeof highlight>} */
  const out = [];
  /** @type {{ from: number, to: number } | undefined} */
  let inside;
  for (const p of parts) {
    // 一小段跨在边上就切开
    for (let from = p.at; from < p.at + p.text.length; ) {
      const cut = cuts.find((c) => c.to > from);
      const within = cut !== undefined && from >= cut.from;
      const to = Math.min(p.at + p.text.length, cut === undefined ? Infinity : within ? cut.to : cut.from);
      const group = out.at(-1);
      const piece = { text: code.slice(from, to), kind: p.kind };
      if (group && inside === (within ? cut : undefined)) group.parts.push(piece);
      else out.push({ whole: within, parts: [piece] });
      inside = within ? cut : undefined;
      from = to;
    }
  }
  return out;
}

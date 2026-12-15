/**
 * 隐字基础设施（蓝图 5.3 第 2 步）：全页共享一个 Highlight 实例与一张内存样式表。
 * 样式表只以追加方式挂入 document（及目标所在 Open Shadow Root）的 adoptedStyleSheets，按引用计数挂卸；
 * 宿主整体重设 adoptedStyleSheets 把它挤掉时，由持有期间的逐帧检查发现并以 host-override 释放。
 */
import { HIDDEN_HIGHLIGHT_NAME } from '@pawge/vocab';
import { HIDDEN_GLYPH_RULE } from './constants.js';

type TreeScope = Document | ShadowRoot;

interface HighlightLike {
  add(range: AbstractRange): unknown;
  delete(range: AbstractRange): boolean;
  readonly size: number;
}

interface HighlightRegistryLike {
  get(name: string): unknown;
  set(name: string, h: unknown): unknown;
  delete(name: string): boolean;
}

function registryOf(view: Window & typeof globalThis): HighlightRegistryLike | null {
  const css = (view as unknown as { CSS?: { highlights?: HighlightRegistryLike } }).CSS;
  return css?.highlights ?? null;
}

/** 当前环境是否支持 CSS Custom Highlight API 与可构造样式表 */
export function highlightSupported(view: Window & typeof globalThis): boolean {
  const ctor = (view as unknown as { Highlight?: unknown }).Highlight;
  return typeof ctor === 'function' && registryOf(view) !== null && 'adoptedStyleSheets' in view.document && typeof view.CSSStyleSheet === 'function';
}

export class HiddenGlyphStyles {
  readonly #view: Window & typeof globalThis;
  #sheet: CSSStyleSheet | null = null;
  #shared: HighlightLike | null = null;
  readonly #refs = new Map<TreeScope, number>();

  constructor(view: Window & typeof globalThis) {
    this.#view = view;
  }

  #ensure(): { sheet: CSSStyleSheet; shared: HighlightLike } {
    if (!this.#sheet) {
      const sheet = new this.#view.CSSStyleSheet();
      sheet.replaceSync(`::highlight(${HIDDEN_HIGHLIGHT_NAME}) { ${HIDDEN_GLYPH_RULE} }`);
      this.#sheet = sheet;
    }
    if (!this.#shared) {
      const Ctor = (this.#view as unknown as { Highlight: new () => HighlightLike }).Highlight;
      this.#shared = new Ctor();
    }
    return { sheet: this.#sheet, shared: this.#shared };
  }

  /** 样式表是否仍挂在该树作用域、共享高亮是否仍注册 */
  intact(scope: TreeScope): boolean {
    if (!this.#sheet || !this.#shared) return false;
    if (!scope.adoptedStyleSheets.includes(this.#sheet)) return false;
    return registryOf(this.#view)?.get(HIDDEN_HIGHLIGHT_NAME) === this.#shared;
  }

  /** 该作用域已有引用但表被挤掉（签发新租约前检查） */
  evicted(scope: TreeScope): boolean {
    return (this.#refs.get(scope) ?? 0) > 0 && !this.intact(scope);
  }

  hide(range: Range, scope: TreeScope): void {
    const { sheet, shared } = this.#ensure();
    const n = this.#refs.get(scope) ?? 0;
    if (n === 0 || !scope.adoptedStyleSheets.includes(sheet)) scope.adoptedStyleSheets = [...scope.adoptedStyleSheets, sheet];
    this.#refs.set(scope, n + 1);
    shared.add(range);
    const reg = registryOf(this.#view);
    if (reg && reg.get(HIDDEN_HIGHLIGHT_NAME) !== shared) reg.set(HIDDEN_HIGHLIGHT_NAME, shared);
  }

  unhide(range: Range, scope: TreeScope): void {
    const shared = this.#shared;
    const sheet = this.#sheet;
    if (!shared || !sheet) return;
    shared.delete(range);
    const n = (this.#refs.get(scope) ?? 1) - 1;
    if (n <= 0) {
      this.#refs.delete(scope);
      // 只移除自己的表，宿主表的顺序原样保留
      if (scope.adoptedStyleSheets.includes(sheet)) scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter((s) => s !== sheet);
    } else this.#refs.set(scope, n);
    if (shared.size === 0) {
      const reg = registryOf(this.#view);
      if (reg && reg.get(HIDDEN_HIGHLIGHT_NAME) === shared) reg.delete(HIDDEN_HIGHLIGHT_NAME);
      this.#shared = null;
    }
  }

  /** 自检：无 Pawge 引用残留 */
  clean(scopes: Iterable<TreeScope>): string[] {
    const issues: string[] = [];
    if (registryOf(this.#view)?.get(HIDDEN_HIGHLIGHT_NAME) !== undefined) issues.push('CSS.highlights 仍注册 pawge-hidden');
    const sheet = this.#sheet;
    if (sheet) for (const s of scopes) if (s.adoptedStyleSheets.includes(sheet)) issues.push('adoptedStyleSheets 仍含隐字表');
    if (this.#refs.size > 0) issues.push(`隐字引用计数未归零（${String(this.#refs.size)} 个作用域）`);
    return issues;
  }
}

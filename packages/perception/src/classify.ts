import type { PageSnapshot, PlatformMaterial, PlatformSemantic } from '@pawge/contracts';
import { PLATFORM_MATERIALS } from '@pawge/vocab';
import { luminance, parseColor, type RGBA } from './color.js';
import { CLONE_MAX_NODES, COMPLEX_SCRIPT_LANGS, PAINT_MAX_DESCENDANTS, SENSITIVE_NAME_PATTERN } from './constants.js';

type AvoidReason = PageSnapshot['avoidZones'][number]['reason'];
type DomCaps = PageSnapshot['platforms'][number]['domCapabilities'];

const HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const MEDIA_TAGS = new Set(['IMG', 'SVG', 'PICTURE', 'CANVAS']);
const CONTROL_TAGS = new Set(['BUTTON', 'SUMMARY']);
const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const FORBIDDEN_CLONE_TAGS = new Set(['VIDEO', 'AUDIO', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON']);
const SENSITIVE_AUTOCOMPLETE = /(^|\s)(cc-[\w-]+|one-time-code|current-password|new-password)(\s|$)/;
const MONO = /(mono|courier|consolas|menlo|monaco|source code|fira code|jetbrains)/i;

/** 只读样式的窄视图：便于用假样式做单元测试 */
export type StyleView = Pick<
  CSSStyleDeclaration,
  | 'display'
  | 'visibility'
  | 'opacity'
  | 'position'
  | 'overflowX'
  | 'overflowY'
  | 'backgroundColor'
  | 'backgroundImage'
  | 'borderTopWidth'
  | 'borderTopStyle'
  | 'borderTopColor'
  | 'borderLeftWidth'
  | 'borderLeftStyle'
  | 'borderLeftColor'
  | 'borderRightWidth'
  | 'borderRightStyle'
  | 'borderRightColor'
  | 'borderTopLeftRadius'
  | 'boxShadow'
  | 'fontFamily'
  | 'zIndex'
  | 'clipPath'
  | 'writingMode'
  | 'backgroundClip'
  | 'fontVariantLigatures'
  | 'direction'
  | 'top'
  | 'cursor'
  | 'paddingTop'
  | 'paddingLeft'
> & { readonly backdropFilter?: string; readonly webkitTextStroke?: string; readonly webkitBackdropFilter?: string };

export function isRendered(style: StyleView): boolean {
  return style.display !== 'none' && style.display !== 'contents' && style.visibility !== 'hidden' && style.visibility !== 'collapse' && Number.parseFloat(style.opacity) > 0.05;
}

export function isScroller(style: StyleView): boolean {
  const scrolls = (v: string): boolean => v === 'auto' || v === 'scroll' || v === 'overlay';
  return scrolls(style.overflowX) || scrolls(style.overflowY);
}

export function clipsContent(style: StyleView): boolean {
  return style.overflowX !== 'visible' || style.overflowY !== 'visible';
}

export function background(style: StyleView): RGBA {
  return parseColor(style.backgroundColor) ?? [0, 0, 0, 0];
}

function line(width: string, lineStyle: string, color: string): boolean {
  return Number.parseFloat(width) > 0 && lineStyle !== 'none' && lineStyle !== 'hidden' && (parseColor(color)?.[3] ?? 0) > 20;
}

function filled(style: StyleView): boolean {
  return background(style)[3] > 12 || (style.boxShadow !== 'none' && style.boxShadow !== '') || style.backgroundImage !== 'none';
}

export function hasVisualBox(style: StyleView): boolean {
  return filled(style) || line(style.borderTopWidth, style.borderTopStyle, style.borderTopColor);
}

/** 左上圆角的半径（px）：百分数按元素自己的宽算，最多到半宽、半高（圆形头像、胶囊按钮） */
export function borderRadius(style: StyleView, width: number, height: number): number {
  const v = Number.parseFloat(style.borderTopLeftRadius) || 0;
  return Math.min(style.borderTopLeftRadius.includes('%') ? (v / 100) * width : v, width / 2, height / 2);
}

function lower(el: Element, name: string): string {
  return (el.getAttribute(name) ?? '').toLowerCase();
}

/** 4.1 第 4 条：敏感分级，只看结构与属性名，不读值 */
export function avoidReasonOf(el: Element, sensitiveAncestor: boolean): AvoidReason | null {
  if (sensitiveAncestor || el.hasAttribute('data-pawge-sensitive')) return 'sensitiveInput';
  if (el.hasAttribute('data-pawge-avoid')) return 'keepClear';
  return inputReasonOf(el);
}

/** 它自己是不是输入框、视频，敏不敏感；写在它和外层身上的标记不看 */
export function inputReasonOf(el: Element): AvoidReason | null {
  const tag = el.tagName;
  if (tag === 'INPUT') {
    const type = lower(el, 'type');
    if (type === 'hidden') return null;
    if (type === 'password') return 'sensitiveInput';
    if (SENSITIVE_AUTOCOMPLETE.test(lower(el, 'autocomplete'))) return 'sensitiveInput';
    if (lower(el, 'inputmode') === 'numeric' && el.closest('form') !== null && SENSITIVE_NAME_PATTERN.test(`${el.getAttribute('name') ?? ''} ${el.id}`)) return 'sensitiveInput';
    if (type === 'button' || type === 'submit' || type === 'reset' || type === 'image' || type === 'checkbox' || type === 'radio' || type === 'range' || type === 'color') return null;
    return 'input';
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT') {
    return SENSITIVE_AUTOCOMPLETE.test(lower(el, 'autocomplete')) ? 'sensitiveInput' : 'input';
  }
  if (el instanceof HTMLElement && el.isContentEditable && (el.parentElement === null || !el.parentElement.isContentEditable)) return 'input';
  const role = lower(el, 'role');
  if (role === 'textbox' || role === 'searchbox' || role === 'combobox' || role === 'spinbutton') return 'input';
  if (tag === 'VIDEO') return 'video';
  // Closed Shadow 的表单关联自定义元素：整体按输入回避（4.2 第 3 条）
  if (tag.includes('-') && el.shadowRoot === null) {
    const ctor = el.ownerDocument.defaultView?.customElements.get(tag.toLowerCase()) as (CustomElementConstructor & { formAssociated?: boolean }) | undefined;
    if (ctor?.formAssociated === true) return 'input';
  }
  return null;
}

/** 父元素；到了 Shadow 的根就接着往宿主走 */
export function parentAcrossShadow(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

export function isEditableTag(el: Element): boolean {
  return EDITABLE_TAGS.has(el.tagName) || (el instanceof HTMLElement && el.isContentEditable);
}

/** 平台语义（蓝图 4.3）。`coated`：底色画在伪元素上的控件，自己的样式里看不出框 */
export function semanticOf(el: Element, style: StyleView, coated = false): PlatformSemantic {
  const tag = el.tagName.toUpperCase();
  const role = lower(el, 'role');
  if (HEADING_TAGS.has(tag) || role === 'heading') return 'heading';
  if (tag === 'PRE' || (tag === 'CODE' && style.display !== 'inline') || MONO.test(style.fontFamily)) return 'code';
  if (MEDIA_TAGS.has(tag) || role === 'img' || (style.backgroundImage.includes('url(') && !hasTextChildren(el))) return 'media';
  if (isControl(el, style, coated)) return 'control';
  return 'text';
}

function isControl(el: Element, style: StyleView, coated: boolean): boolean {
  const tag = el.tagName.toUpperCase();
  const role = lower(el, 'role');
  if (CONTROL_TAGS.has(tag) || role === 'button' || role === 'tab' || role === 'switch') return true;
  if (tag === 'INPUT') {
    const t = lower(el, 'type');
    return t === 'button' || t === 'submit' || t === 'reset';
  }
  // 按钮样式的链接：有底色或边框、有内边距。定高的按钮常常只写左右的内边距；
  // Safari 里链接的手势算出来是 auto，不能只认 pointer
  return tag === 'A' && (style.cursor === 'pointer' || el.hasAttribute('href')) && (coated || (hasVisualBox(style) && Math.max(Number.parseFloat(style.paddingTop), Number.parseFloat(style.paddingLeft)) >= 4));
}

function hasTextChildren(el: Element): boolean {
  for (const n of el.childNodes) if (n.nodeType === 3 && (n as CharacterData).length > 0) return true;
  return false;
}

export interface MaterialResult {
  readonly material: PlatformMaterial;
  readonly source: 'inferred' | 'declared' | 'fallback';
}

/** 材质推断（蓝图 5.7 表，实施计划 G5：推断归感知层） */
export function materialOf(el: Element, style: StyleView, semantic: PlatformSemantic): MaterialResult {
  const declared = el.getAttribute('data-pawge-material');
  if (declared !== null && (PLATFORM_MATERIALS as ReadonlyArray<string>).includes(declared)) return { material: declared as PlatformMaterial, source: 'declared' };
  if (semantic === 'control') return { material: 'control', source: 'inferred' };
  if (semantic === 'code') return { material: 'code', source: 'inferred' };
  if (semantic === 'media') return { material: 'media', source: 'inferred' };
  const bg = background(style);
  const blur = (style.backdropFilter ?? style.webkitBackdropFilter ?? 'none') !== 'none' && (style.backdropFilter ?? style.webkitBackdropFilter) !== '';
  if (blur || (bg[3] > 12 && bg[3] < 217) || (style.backgroundImage.includes('gradient') && bg[3] < 217)) return { material: 'glass', source: 'inferred' };
  const tag = el.tagName.toUpperCase();
  if (bg[3] >= 217 || hasVisualBox(style) || semantic === 'heading' || tag === 'P' || tag === 'BLOCKQUOTE' || tag === 'LI') return { material: 'paper', source: 'inferred' };
  return { material: 'paper', source: 'fallback' };
}

/** 沿祖先找到第一个不透明背景，得到平台表面颜色（[R, G, B, A]，A 0-255） */
export function surfaceColorOf(el: Element, styleOf: (e: Element) => StyleView, pageBg: RGBA): RGBA {
  let cur: Element | null = el;
  for (let depth = 0; cur && depth < 12; depth++) {
    const bg = background(styleOf(cur));
    if (bg[3] >= 217) return bg;
    cur = cur.parentElement;
  }
  return pageBg;
}

export function themeOf(pageBg: RGBA): 'light' | 'dark' {
  return luminance(pageBg) < 0.35 ? 'dark' : 'light';
}

/** 里面有这些的，DOM 沙箱一律不碰（和它的禁碰名单一致） */
const NEVER_TOUCHED = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-pawge-sensitive], [data-pawge-ignore], [data-pawge-no-fx], iframe, video, audio, canvas, object, embed';

export interface CapsContext {
  readonly area: number;
  readonly viewportArea: number;
  /** 子树内（含自身）位于敏感区、data-pawge-no-fx 或输入区 */
  readonly restricted: boolean;
  readonly styleOf: (e: Element) => StyleView;
  readonly highlightApi: boolean;
  /** WAAPI `composite: 'add'` 可用；不可用时不报 T1 / T1.5 能力（蓝图 11.5，与 DOM 沙箱签发时的检测一致） */
  readonly compositeAdd: boolean;
  readonly solidBackground: boolean;
}

/** DOM 效果能力预检（蓝图 4.3、5.3） */
export function domCapabilitiesOf(el: Element, style: StyleView, semantic: PlatformSemantic, ctx: CapsContext): DomCaps {
  if (ctx.restricted || el.tagName === 'VIDEO' || (el.tagName.includes('-') && el.shadowRoot === null)) return { canComposite: false, canClip: false, canLiftGlyph: false, liftRegion: null };
  const descendants = el.getElementsByTagName('*');
  let positioned = false;
  const n = Math.min(descendants.length, 200);
  for (let i = 0; i < n; i++) {
    const d = descendants[i];
    if (!d) continue;
    const pos = ctx.styleOf(d).position;
    if (pos === 'fixed' || pos === 'sticky') {
      positioned = true;
      break;
    }
  }
  const canComposite = ctx.compositeAdd && !positioned && descendants.length <= 200 && ctx.area <= ctx.viewportArea * 0.35 && style.position !== 'fixed' && style.position !== 'sticky';
  const liftRegion = liftRegionOf(el, descendants, ctx);
  // 整块搬不动（带复制按钮、着了色的长代码、太大的一篇字）：放大镜照样能把字重画大一份。底下是图是渐变也行，镜片自己垫一层玻璃
  const magnify = liftRegion === null && (semantic === 'text' || semantic === 'heading' || semantic === 'code') && !FORBIDDEN_CLONE_TAGS.has(el.tagName.toUpperCase()) && style.writingMode === 'horizontal-tb' && style.direction !== 'rtl' && el.querySelector(NEVER_TOUCHED) === null && hasVisibleText(el);
  return {
    canComposite,
    canClip: canComposite && (style.clipPath === 'none' || style.clipPath === ''),
    canLiftGlyph: canLiftGlyph(el, style, semantic, ctx),
    liftRegion,
    ...(magnify ? { magnify } : {}),
  };
}

function canLiftGlyph(el: Element, style: StyleView, semantic: PlatformSemantic, ctx: CapsContext): boolean {
  if (semantic !== 'heading' && semantic !== 'text') return false;
  if (!ctx.highlightApi && !ctx.solidBackground) return false;
  if (style.writingMode !== 'horizontal-tb' || style.backgroundClip === 'text' || style.direction === 'rtl') return false;
  if ((style.webkitTextStroke ?? '') !== '' && !/^0(px)?\b/.test(style.webkitTextStroke ?? '0')) return false;
  if (style.fontVariantLigatures === 'discretionary-ligatures' || style.backgroundImage.includes('gradient') && style.backgroundClip === 'text') return false;
  const lang = (el.closest('[lang]')?.getAttribute('lang') ?? el.ownerDocument.documentElement.lang).toLowerCase().split('-')[0] ?? '';
  if (COMPLEX_SCRIPT_LANGS.has(lang)) return false;
  return hasVisibleText(el);
}

/** 是否含可见文字：只测量文本节点的排版盒，不读取任何字符 */
function hasVisibleText(el: Element): boolean {
  const doc = el.ownerDocument;
  const range = doc.createRange();
  let checked = 0;
  const walker = doc.createTreeWalker(el, 4 /* SHOW_TEXT */);
  for (let n = walker.nextNode(); n && checked < 8; n = walker.nextNode()) {
    if ((n as CharacterData).length === 0) continue;
    checked++;
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (r.width > 1 && r.height > 1) return true;
  }
  return false;
}

function liftRegionOf(el: Element, descendants: HTMLCollectionOf<Element>, ctx: CapsContext): 'paint' | 'clone' | null {
  if (ctx.area > ctx.viewportArea * 0.25) return null;
  const all = [el, ...Array.from(descendants).slice(0, CLONE_MAX_NODES + 1)];
  if (all.length - 1 > CLONE_MAX_NODES) return null;
  // a picture itself (a badge <img>) can't be repainted on the canvas: it goes as a clone
  let simple = descendants.length <= PAINT_MAX_DESCENDANTS && !['IMG', 'SVG', 'PICTURE'].includes(el.tagName.toUpperCase());
  for (const d of all) {
    const tag = d.tagName.toUpperCase();
    if (FORBIDDEN_CLONE_TAGS.has(tag) || tag.includes('-')) return null;
    if (tag === 'USE') {
      const href = d.getAttribute('href') ?? d.getAttribute('xlink:href') ?? '';
      if (!href.startsWith('#')) return null;
    }
    if (simple && d !== el) {
      // 简单盒：后代只含文字级行内元素与内联 SVG 图标
      const inline = ['SPAN', 'B', 'I', 'EM', 'STRONG', 'SMALL', 'SUP', 'SUB', 'BR', 'SVG', 'PATH', 'G', 'CIRCLE', 'RECT', 'LINE', 'POLYGON', 'POLYLINE', 'ELLIPSE', 'USE'];
      if (!inline.includes(tag)) simple = false;
    }
  }
  if (simple) {
    const bgImage = ctx.styleOf(el).backgroundImage;
    if (bgImage === 'none' || /^linear-gradient\(/.test(bgImage)) return 'paint';
  }
  return 'clone';
}

import type { ElementRegistrar, EntityId, LeaseGeometryView, Rect2D } from '@pawge/contracts';
import { STAGE_HOST_TAG } from '@pawge/vocab';
import {
  avoidReasonOf,
  background,
  borderRadius,
  clipsContent,
  domCapabilitiesOf,
  hasVisualBox,
  inputReasonOf,
  isRendered,
  isScroller,
  materialOf,
  parentAcrossShadow,
  semanticOf,
  surfaceColorOf,
  type StyleView,
} from './classify.js';
import { over, type RGBA } from './color.js';
import {
  ASKED_MAX_PX,
  BAR_HEADROOM_PX,
  FLOATING_WIDGET_EDGE_PX,
  FLOATING_WIDGET_MAX_AREA,
  FOOT_HEIGHT_PX,
  FOOT_MIN_HEIGHT_PX,
  FOOT_MIN_WIDTH_RATIO,
  FRONT_OCCLUDER_MAX_AREA,
  ICON_MAX_PX,
  ICON_MIN_PX,
  LEDGE_EDITOR_MAX_AREA,
  LEDGE_EMBED_MIN_PX,
  LEDGE_LINE_MIN_HEIGHT,
  LEDGE_MIN_HEIGHT,
  LEDGE_MIN_WIDTH,
  MARK_MAX_PX,
  MARK_MIN_PX,
  MAX_CANDIDATES,
  MAX_ON_SCREEN_CANDIDATES,
  MIN_PLATFORM_HEIGHT,
  MIN_RULE_WIDTH,
  MIN_PLATFORM_WIDTH,
  MIN_SEGMENT_PX,
  NEAR_VIEWPORT_RATIO,
  NESTED_TOP_SNAP_PX,
} from './constants.js';
import { coatOf, drawnEdges, EMBEDS, fullyPainted, newProgress, pseudoSize, selfDrawn, showsBox, topmostAt, underlined, underneath, VISIBLE_LEDGE, VISIBLE_LINE, visibleFrom, type Under } from './edges.js';
import { flatTop, labelTop, leaningTop, turnedAs, turnedBy, upright, UPRIGHT, type Turn } from './lean.js';
import { arcInset, clipOf, extentOf, recomputeClip, stretched, type Entity, type Ink, type LedgeLook, type PlatformInfo, type Scroller, type TopLine } from './model.js';

/** 高过这么多的不是标签，是一整块版面：它的伪元素画的多半是背景装饰 */
const LABEL_MAX_HEIGHT = 400;
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'HEAD', 'TITLE', 'BASE', 'SOURCE', 'TRACK', 'PARAM', 'BR', 'WBR', 'OPTION', 'OPTGROUP', 'DATALIST', 'MAP', 'AREA', 'SLOT']);
/** 不需要底色边框也算平台的块级语义元素 */
const BLOCK_PLATFORM_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'LI', 'BLOCKQUOTE', 'PRE', 'IMG', 'SVG', 'PICTURE', 'CANVAS', 'TABLE', 'FIGURE', 'BUTTON', 'SUMMARY', 'DT', 'DD', 'HR']);
const REPLACED = new Set(['IMG', 'SVG', 'CANVAS', 'PICTURE', 'VIDEO', 'IFRAME', 'OBJECT', 'EMBED']);
/** 没有可见外框时只算字的文字块（见 PlatformInfo.ink）；表格、插图、分隔线等结构元素照元素框算 */
const INK_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'LI', 'BLOCKQUOTE', 'PRE', 'DT', 'DD', 'SUMMARY', 'BUTTON']);
/** INK_TAGS 里能装下整块内容（卡片、图、别的段落）的：自己没有字时由里面的元素各自当台面 */
const BLOCK_HOLDERS = new Set(['LI', 'BLOCKQUOTE', 'DD']);
/** 量字时最多走多少个节点：再多就不逐个量了 */
const INK_MAX_NODES = 120;
/** 行内的可见替换元素：图标、行内图片也算“字” */
const INK_MEDIA = new Set(['IMG', 'SVG', 'CANVAS', 'PICTURE', 'VIDEO', 'INPUT', 'SELECT', 'TEXTAREA']);

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

/**
 * 同一行里中间空出这么宽（px）、又至少是行高的这么多倍：两头各是一块字（标题和行尾的 “#”、菜名和价钱），中间什么也没有。
 * 比字间距、两端对齐撑开的空当宽得多；窄了宠物也站不进去
 */
const LINE_GAP_PX = 96;
const LINE_GAP_ROWS = 3;

/** 把一个个行盒并成一块字的范围，顺带分出第一行和最后一行 */
class InkMeter {
  #x0 = Infinity;
  #x1 = -Infinity;
  #y0 = Infinity;
  #y1 = -Infinity;
  // 第一行：最靠上的一个行盒，以及与它竖向大半重叠的同行行盒
  #ft = Infinity;
  #fb = Infinity;
  #fl = Infinity;
  #fr = -Infinity;
  // 最后一行：最靠下的一个行盒，以及与它竖向大半重叠的
  #lt = -Infinity;
  #lb = -Infinity;
  #ll = Infinity;
  #lr = -Infinity;
  /** 分栏排版里从一栏接到下一栏的块：每一栏各量各的 */
  readonly #columns: ReadonlyArray<{ readonly left: number; readonly right: number; readonly meter: InkMeter }>;
  /** 量到的一个个行盒（太多了就不再记）：看哪一行中间空着一大截 */
  readonly #boxes: Box[] = [];

  constructor(columns: ReadonlyArray<Box> = []) {
    this.#columns = columns.map((c) => ({ left: c.left, right: c.right, meter: new InkMeter() }));
  }

  add(q: Box): void {
    if (q.width < 1 || q.height < 2) return;
    const mid = (q.left + q.right) / 2;
    this.#columns.find((c) => mid >= c.left && mid <= c.right)?.meter.add(q);
    if (this.#boxes.length <= INK_MAX_NODES) this.#boxes.push(q);
    this.#x0 = Math.min(this.#x0, q.left);
    this.#x1 = Math.max(this.#x1, q.right);
    this.#y0 = Math.min(this.#y0, q.top);
    this.#y1 = Math.max(this.#y1, q.bottom);
    if (q.top < this.#ft - 0.5 && q.bottom <= this.#ft + 0.5) {
      // 完全在原第一行上方：它才是第一行
      this.#ft = q.top;
      this.#fb = q.bottom;
      this.#fl = q.left;
      this.#fr = q.right;
    } else if (q.top < this.#fb - (this.#fb - this.#ft) * 0.4) {
      this.#ft = Math.min(this.#ft, q.top);
      this.#fl = Math.min(this.#fl, q.left);
      this.#fr = Math.max(this.#fr, q.right);
    }
    if (q.bottom > this.#lb + 0.5 && q.top >= this.#lb - 0.5) {
      this.#lt = q.top;
      this.#lb = q.bottom;
      this.#ll = q.left;
      this.#lr = q.right;
    } else if (q.bottom > this.#lt + (this.#lb - this.#lt) * 0.4) {
      this.#lt = Math.min(this.#lt, q.top);
      this.#lb = Math.max(this.#lb, q.bottom);
      this.#ll = Math.min(this.#ll, q.left);
      this.#lr = Math.max(this.#lr, q.right);
    }
  }

  /** 选中的字。行盒顶边比字顶高出一截（中文字面约在行盒的 6.7% 以下，大标题差出 6px 多）：按字面顶算，宠物站在字上不悬空 */
  range(range: Range): void {
    for (const q of range.getClientRects()) this.add({ left: q.left, right: q.right, top: q.top + q.height * GLYPH_TOP_INSET, bottom: q.bottom, width: q.width, height: q.height * (1 - GLYPH_TOP_INSET) });
  }

  /** 量到的范围，相对元素框 r；什么也没量到返回 null */
  ink(r: DOMRect): Ink | null {
    if (!(this.#x1 > this.#x0) || !(this.#fr > this.#fl)) return null;
    const columns = this.#columns.flatMap((c) => runsIn(c.meter.ink(r)));
    const runs = columns.length > 1 ? columns : this.#apart().flatMap((m) => runsIn(m.ink(r)));
    return { ...(runs.length > 1 ? { runs } : {}), l: this.#x0 - r.x, t: this.#y0 - r.y, r: this.#x1 - r.x, b: this.#y1 - r.y, fl: this.#fl - r.x, fr: this.#fr - r.x, ll: this.#ll - r.x, lr: this.#lr - r.x, lt: this.#lt - r.y };
  }

  /** 有哪一行中间空着一大截（LINE_GAP_PX）：那一行的几头各算一块，别的行挨着的还是一块。没有这样的行返回空 */
  #apart(): InkMeter[] {
    if (this.#boxes.length < 2 || this.#boxes.length > INK_MAX_NODES || this.#x1 - this.#x0 < LINE_GAP_PX) return [];
    const rows: Array<{ bottom: number; height: number; readonly boxes: Box[] }> = [];
    for (const q of [...this.#boxes].sort((a, b) => a.top - b.top)) {
      const row = rows.at(-1);
      if (row && q.top < row.bottom - Math.min(q.height, row.height) * 0.4) {
        row.bottom = Math.max(row.bottom, q.bottom);
        row.height = Math.max(row.height, q.height);
        row.boxes.push(q);
      } else rows.push({ bottom: q.bottom, height: q.height, boxes: [q] });
    }
    const out: InkMeter[] = [];
    let block: InkMeter | null = null;
    let split = false;
    for (const { height, boxes } of rows) {
      const pieces: Box[][] = [];
      let right = -Infinity;
      for (const q of boxes.sort((a, b) => a.left - b.left)) {
        if (q.left - right >= Math.max(LINE_GAP_PX, height * LINE_GAP_ROWS)) pieces.push([]);
        pieces.at(-1)?.push(q);
        right = Math.max(right, q.right);
      }
      if (pieces.length > 1) {
        split = true;
        block = null;
      }
      for (const piece of pieces) {
        if (!block || pieces.length > 1) out.push((block = new InkMeter()));
        for (const q of piece) block.add(q);
      }
      if (pieces.length > 1) block = null;
    }
    return split ? out : [];
  }
}

const runsIn = (ink: Ink | null): readonly Ink[] => (ink ? (ink.runs ?? [ink]) : []);

/**
 * 分栏排版（column-count）里一段文字从这一栏底下接到下一栏顶上：它在每一栏占的框。合成一个大框的话，夹在栏里的卡片整张都落在
 * “这段字”里面，分不清哪儿有字。没断开的、行内元素（折行的也有好几个框）返回空
 */
function columnsOf(el: Element): ReadonlyArray<Box> {
  const boxes = el.getClientRects();
  if (boxes.length < 2) return [];
  return el.ownerDocument.defaultView?.getComputedStyle(el).display === 'inline' ? [] : [...boxes];
}

/**
 * 文字块里字实际占的范围（相对元素框 r）：逐个文本节点取行盒，行内图片取自身框。
 * 只用 Range 量几何，从不读文字内容（隐私测试数着 data / textContent 的读取次数）。
 * styled：样式表写在它自己头尾的字也算进去
 */
export function inkOf(el: Element, r: DOMRect, styled = true): Ink | null {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view) return null;
  // 图标、插图（svg）只看它自己的框，不走进里面几百个图形；比文字块高出许多的是垫在字后面的底图，不算字
  const walker = doc.createTreeWalker(el, view.NodeFilter.SHOW_TEXT | view.NodeFilter.SHOW_ELEMENT, (node) => (node.parentNode?.nodeName.toUpperCase() === 'SVG' ? view.NodeFilter.FILTER_REJECT : view.NodeFilter.FILTER_ACCEPT));
  const range = doc.createRange();
  const meter = new InkMeter(columnsOf(el));
  if (styled) for (const w of styledWords(el)) meter.add(w);
  let n = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (++n > INK_MAX_NODES) return null;
    if (node.nodeType === 3) {
      range.selectNodeContents(node);
      meter.range(range);
    } else if (INK_MEDIA.has((node as Element).tagName.toUpperCase())) {
      for (const q of (node as Element).getClientRects()) if (q.height <= r.height * 1.5) meter.add(q);
    } else for (const w of styledWords(node as Element)) meter.add(w);
  }
  return meter.ink(r);
}

/** 估一个字符多宽（相对字号）：拉丁字母、数字约半个字宽，中日韩整个字宽 */
const LATIN_ADVANCE = 0.56;
/** 计数器写出来的数（章节号、行号）按两个字符估 */
const COUNTER_CHARS = 2;
const PSEUDOS = ['::before', '::after'] as const;

/**
 * 样式表的 content 写出来多宽（以字号为单位）；没写字的（没有 content、清浮动的空串、只放一张图）是 0。
 * letters：只认真正的字（图标字体的私有码位、装饰用的点和箭头不算）
 */
function contentEms(el: Element, content: string, letters: boolean): number {
  if (content === '' || content === 'none' || content === 'normal') return 0;
  let ems = 0;
  let words = false;
  // content 可以拼好几段：带引号的字、counter()、attr()
  for (const m of content.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|counters?\([^)]*\)|attr\(\s*([\w-]+)[^)]*\)/g)) {
    const text = m[1] ?? m[2];
    if (text !== undefined) {
      for (const ch of text) ems += /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60\ue000-\uf8ff]/.test(ch) ? 1 : LATIN_ADVANCE;
      words ||= /[\p{L}\p{N}]/u.test(text);
      if (text.trim() === '') ems = 0;
    } else {
      ems += (m[3] === undefined ? COUNTER_CHARS : (el.getAttribute(m[3])?.length ?? 0)) * LATIN_ADVANCE;
      words = true;
    }
  }
  return letters && !words ? 0 : ems;
}

/**
 * 样式表写上去的字（`::before` / `::after` 的 content：文档里红色的 “deprecated” 小标签、标题前的章节号、“新”角标、提示框的抬头）。
 * 页面里没有对应的文本节点，Range 量不到，但访客看得见，照样不能挡。
 * 行内元素的框本来就包着它们；别的按样式算出来的位置、按字数估的宽度给一个框
 */
export function styledWords(el: Element, letters = false): Box[] {
  const win = el.ownerDocument.defaultView;
  if (!win) return [];
  const out: Box[] = [];
  let host: CSSStyleDeclaration | null = null;
  for (const which of PSEUDOS) {
    const s = win.getComputedStyle(el, which);
    const ems = contentEms(el, s.content, letters);
    if (ems === 0 || s.display === 'none' || s.visibility !== 'visible' || Number.parseFloat(s.opacity) < 0.1) continue;
    host ??= win.getComputedStyle(el);
    const px = (v: string): number => Number.parseFloat(v) || 0;
    const loose = s.position === 'absolute' || s.position === 'fixed';
    if (host.display === 'inline' && !loose) {
      for (const q of el.getClientRects()) out.push(q);
      return out;
    }
    const box = el.getBoundingClientRect();
    const font = px(s.fontSize);
    const pad = px(s.paddingLeft) + px(s.paddingRight) + px(s.borderLeftWidth) + px(s.borderRightWidth);
    const written = ems * font + pad;
    // 块、浮动、弹性项目有算好的宽高；行内的只能按字数估
    const width = s.width === 'auto' ? written : Math.min(written, px(s.width) + (s.boxSizing === 'border-box' ? 0 : pad));
    const height = s.height === 'auto' ? font * 1.2 : px(s.height) + (s.boxSizing === 'border-box' ? 0 : px(s.paddingTop) + px(s.paddingBottom));
    const add = (left: number, top: number, w = width, h = height): void => {
      out.push({ left, top, right: left + w, bottom: top + h, width: w, height: h });
    };
    if (loose) {
      // 位置是相对最近的定位祖先算的：就是它自己时才知道在哪儿
      if (s.position === 'absolute' && host.position !== 'static' && s.left !== 'auto' && s.top !== 'auto') add(box.left + px(host.borderLeftWidth) + px(s.left) + px(s.marginLeft), box.top + px(host.borderTopWidth) + px(s.top) + px(s.marginTop));
      continue;
    }
    const left = box.left + px(host.borderLeftWidth) + px(host.paddingLeft);
    const right = box.right - px(host.borderRightWidth) - px(host.paddingRight);
    const top = box.top + px(host.borderTopWidth) + px(host.paddingTop);
    const bottom = box.bottom - px(host.borderBottomWidth) - px(host.paddingBottom);
    const before = which === '::before';
    // 手机上把表格一格排成一行，栏目名浮在左边、数值靠右；弹性排版两头对齐的也是：和里面的字不挨着
    if (s.float !== 'none') {
      add(s.float === 'right' || s.float === 'inline-end' ? right - width : left, top);
      continue;
    }
    const flex = host.display.includes('flex');
    if (flex ? host.flexDirection.startsWith('column') : s.display !== 'inline' && s.display !== 'inline-block') {
      const w = Math.min(width, right - left);
      add(alignedAt(s, left, right, w), before ? top : bottom - height, w);
      continue;
    }
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    const lines = range.getClientRects();
    const next = lines[before ? 0 : lines.length - 1];
    if (!next || next.width < 1) {
      // 里面只有它：整个框小就是一枚小标签，框大按对齐方式放
      const w = Math.min(width, right - left);
      const at = host.textAlign === 'center' || host.justifyContent === 'center' ? (left + right - w) / 2 : host.textAlign === 'right' || host.textAlign === 'end' ? right - w : left;
      add(at, top, w, Math.min(height, Math.max(1, bottom - top)));
    } else if (flex && host.justifyContent.includes('space-')) add(before ? left : right - width, next.top, width, next.height);
    else if (before) add(Math.max(left, next.left - width), next.top, Math.max(1, Math.min(width, next.left - left)), next.height);
    // 末行放不下就折到下一行
    else if (next.right + width > right + 1 && bottom - next.bottom > font * 0.8) add(left, next.bottom, Math.min(width, right - left), bottom - next.bottom);
    else add(next.right, next.top, Math.max(1, Math.min(width, right - next.right)), next.height);
  }
  return out;
}

/** 一行 w 宽的字按 text-align 排在 left–right 之间时从哪儿开始 */
function alignedAt(s: CSSStyleDeclaration, left: number, right: number, w: number): number {
  const rtl = s.direction === 'rtl';
  if (s.textAlign.includes('center')) return (left + right - w) / 2;
  return s.textAlign.includes('right') || s.textAlign === (rtl ? 'start' : 'end') ? right - w : left;
}

/** 元素自己头尾由样式表写上去的字，一处一块 */
function styledInk(el: Element, r: DOMRect, letters: boolean): Ink[] {
  return styledWords(el, letters).flatMap((w) => {
    const meter = new InkMeter();
    meter.add(w);
    return meter.ink(r) ?? [];
  });
}

/** 头尾由样式表写上去的字离里面的字这么远就分开记：一行两头的“栏目名 …… 数值”，中间空着的地方宠物能待 */
const STYLED_APART_PX = 24;

/** 小块里的字：连成一块；样式表写的头尾隔得远时各算各的，画出来的勾选格也是 */
function smallInk(el: Element, r: DOMRect): Ink[] {
  const own = styledInk(el, r, false);
  const text = own.length > 0 ? inkOf(el, r, false) : null;
  if (text && own.some((q) => q.r < text.l - STYLED_APART_PX || q.l > text.r + STYLED_APART_PX)) return [text, ...own];
  const ink = inkOf(el, r);
  const marks = drawnMarks(el, r);
  return ink ? [ink, ...marks] : marks.length > 0 ? marks : [wholeBox(r)];
}

/** 节点太多没逐个量的（高亮过的长代码）：只要里面东西的外框 */
function outlineOf(el: Element, r: DOMRect): Ink | null {
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  const meter = new InkMeter();
  meter.add(range.getBoundingClientRect());
  return meter.ink(r);
}

/**
 * 高的容器里直接写着的字（不是段落标签的大标题、卡片里标题下面那行价钱、几行长的提示）：
 * 挨在一起的文本节点和行内元素算一段，被里面的块隔开的各算各的，块里的字由块自己记。样式表写在它自己头尾的字（提示框的“注意”）另算。
 * 自己没有直接写字的返回空数组
 */
export function looseInk(el: Element, r: DOMRect, isInline: (el: Element) => boolean): Ink[] {
  const out = styledInk(el, r, true);
  if (!hasOwnText(el, false)) return out;
  const range = el.ownerDocument.createRange();
  let from: Node | null = null;
  let to: Node | null = null;
  const flush = (): void => {
    if (!from || !to) return;
    range.setStartBefore(from);
    range.setEndAfter(to);
    from = to = null;
    const meter = new InkMeter(columnsOf(el));
    meter.range(range);
    const ink = meter.ink(r);
    if (ink) out.push(ink);
  };
  let n = 0;
  for (let c = el.firstChild; c && n < LOOSE_MAX_CHILDREN; c = c.nextSibling, n++) {
    if (c.nodeType !== 3 && c.nodeType !== 1) continue;
    if (c.nodeType === 1 && c.nodeName !== 'BR' && !isInline(c as Element)) {
      flush();
      continue;
    }
    from ??= c;
    to = c;
  }
  flush();
  return out;
}

/** 块里套块最多往里分这么多层 */
const RUNS_MAX_DEPTH = 2;
const LISTS = new Set(['UL', 'OL', 'DL', 'MENU']);

/** 文字块里单独占一行的图 */
function mediaInk(el: Element, r: DOMRect): Ink | null {
  const meter = new InkMeter();
  meter.add(el.getBoundingClientRect());
  return meter.ink(r);
}

/** 平常就是行内的标签：不必算样式 */
const INLINE_TAGS = new Set(['A', 'ABBR', 'B', 'BR', 'CODE', 'EM', 'I', 'IMG', 'KBD', 'MARK', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'SVG', 'TIME', 'U', 'WBR']);

/**
 * 中间夹着分隔线、列表、别的块的文字块（<pre> 里的文件列表、套着子列表的列表项）：隔开的一段段分开量。
 * 合成一个大框的话，夹在里面的那条线整条都算压着字，宠物在线上哪儿都一样，就不知道往没有字的那头让。
 * 没有隔开的返回 null
 */
function runsOf(el: Element, r: DOMRect, isInline: (el: Element) => boolean, depth = 0): Ink | null {
  if (el.childElementCount === 0) return null;
  const range = el.ownerDocument.createRange();
  const runs: Ink[] = [];
  let from: Node | null = null;
  let to: Node | null = null;
  let nodes = 0;
  let broken = false;
  let skipped = false;
  const flush = (): void => {
    if (!from || !to) return;
    range.setStartBefore(from);
    range.setEndAfter(to);
    const meter = new InkMeter(columnsOf(el));
    if (nodes > INK_MAX_NODES) meter.add(range.getBoundingClientRect());
    else meter.range(range);
    const ink = meter.ink(r);
    if (ink) runs.push(...runsIn(ink));
    from = to = null;
    nodes = 0;
  };
  let n = 0;
  for (let c = el.firstChild; c; c = c.nextSibling) {
    if (c.nodeType !== 3 && c.nodeType !== 1) continue;
    // 太长的不往下分了：剩下的算一整段
    if (++n > LOOSE_MAX_CHILDREN) {
      from ??= c;
      to = el.lastChild;
      nodes = Infinity;
      break;
    }
    if (c.nodeType === 1 && !INLINE_TAGS.has(c.nodeName.toUpperCase()) && !isInline(c as Element)) {
      broken = true;
      flush();
      // 套得更深的列表不再合成一整块：每一条都单独记着。合起来的框有整栏宽、几屏高，右边空着的地方也全算压着字
      if (depth >= RUNS_MAX_DEPTH && LISTS.has(c.nodeName.toUpperCase())) {
        skipped = true;
        continue;
      }
      const inner = depth < RUNS_MAX_DEPTH ? runsOf(c as Element, r, isInline, depth + 1) : null;
      const ink = INK_MEDIA.has(c.nodeName.toUpperCase()) ? mediaInk(c as Element, r) : inner ?? inkOf(c as Element, r) ?? (hasOwnText(c as Element, true) ? outlineOf(c as Element, r) : null);
      if (ink) runs.push(...runsIn(ink));
      continue;
    }
    from ??= c;
    to = c;
    nodes++;
  }
  flush();
  const first = runs[0];
  const last = runs.at(-1);
  if (!broken || (runs.length < 2 && !skipped) || !first || !last) return null;
  runs.push(...styledInk(el, r, false));
  return {
    l: Math.min(...runs.map((q) => q.l)),
    t: Math.min(...runs.map((q) => q.t)),
    r: Math.max(...runs.map((q) => q.r)),
    b: Math.max(...runs.map((q) => q.b)),
    fl: first.fl, fr: first.fr, ll: last.ll, lr: last.lr, lt: last.lt,
    runs,
  };
}

/** 文本行盒顶边到字面顶边：按行盒高的比例（得意黑、系统中文字体实测 6~8%，取偏小的一头，宁可悬空一两像素也不陷进字里） */
const GLYPH_TOP_INSET = 0.065;
function wholeBox(r: DOMRect): Ink {
  return { l: 0, t: 0, r: r.width, b: r.height, fl: 0, fr: r.width, ll: 0, lr: r.width, lt: 0, whole: true };
}

/** 一轮扫描最多记这么多处“当不了台面的字”（表格、长列表里每格都是小字，记多了只拖慢扫描） */
const MAX_BARE_TEXT = 160;
/** 没有字的小图案最多记这么多处 */
const MAX_MARKS = 96;
/** 比这高的就不是“一个小标签”了（多半是外层容器里夹着几个散字）：只量它自己直接写着的字（looseInk） */
const BARE_TEXT_MAX_HEIGHT = 96;
/** 扫完一遍后在屏幕上取这么多列、这么多行的点 */
const LOOK_COLUMNS = 3;
const LOOK_ROWS = 5;
/** 再沿着窗口底边取两排、顶边取一排：手机标签栏、一行高的条、悬浮按钮矮得钻得过上面那些点。离底边（负的）、顶边多远 */
const LOOK_EDGES = [-36, -14, 20];
/** 每排五个点：两个角落里离侧边这么远（圆形的小按钮），其余均分 */
const LOOK_CORNER_PX = 44;
const LOOK_ACROSS = 5;
const LOOK_GRID = LOOK_COLUMNS * LOOK_ROWS;
const LOOK_POINTS = LOOK_GRID + LOOK_EDGES.length * LOOK_ACROSS;

/** 屏幕上第 i 个取点 */
function lookPoint(i: number, vp: { readonly width: number; readonly height: number }): [number, number] {
  if (i < LOOK_GRID) return [(vp.width * ((i % LOOK_COLUMNS) + 0.5)) / LOOK_COLUMNS, (vp.height * (Math.floor(i / LOOK_COLUMNS) + 0.5)) / LOOK_ROWS];
  const at = (i - LOOK_GRID) % LOOK_ACROSS;
  const off = LOOK_EDGES[Math.floor((i - LOOK_GRID) / LOOK_ACROSS)] ?? 0;
  const x = at === 0 ? LOOK_CORNER_PX : at === LOOK_ACROSS - 1 ? vp.width - LOOK_CORNER_PX : (vp.width * at) / (LOOK_ACROSS - 1);
  return [x, off < 0 ? vp.height + off : off];
}

/** 高的容器里最多看这么多个直接子节点 */
const LOOSE_MAX_CHILDREN = 400;
/** 最多量这么多个文本节点 */
const OWN_TEXT_MAX_CHILDREN = 16;

/**
 * 元素自己带字：直接子文本节点里量得出字形（只量几何，不读内容）；段落类标签（deep）里任何一层的文本节点都算
 */
export function hasOwnText(el: Element, deep: boolean): boolean {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view) return false;
  const range = doc.createRange();
  const glyphs = (node: Node): boolean => {
    range.selectNodeContents(node);
    for (const q of range.getClientRects()) if (q.width >= 1 && q.height >= 2) return true;
    return false;
  };
  let n = 0;
  if (deep) {
    const walker = doc.createTreeWalker(el, view.NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && n < OWN_TEXT_MAX_CHILDREN; node = walker.nextNode(), n++) if (glyphs(node)) return true;
    return false;
  }
  for (let c = el.firstChild; c && n < OWN_TEXT_MAX_CHILDREN; c = c.nextSibling, n++) if (c.nodeType === 3 && glyphs(c)) return true;
  return false;
}

/** 画图标常用的元素 */
const ICONS = 'svg, img, picture, canvas, i';
const CONTROLS = 'button, a[href], summary, [role="button"], [role="link"], [role="tab"], [role="switch"], [role="checkbox"]';
/** 勾选框、单选、滑杆、开关：多小都是要点的，身子盖住就点不着（表格每行开头那一格）；进度条、刻度条同样 */
const TICKS = 'progress, meter, input:is([type="checkbox"], [type="radio"], [type="range"], [type="color"]), [role="checkbox"], [role="radio"], [role="switch"], [role="slider"]';
const TICK_MIN_PX = 6;
/** 列表项、段落里装着带图标的按钮或链接：它的字可能只是图标上的角标，得一个个往里看，不能只算字 */
const ICON_CONTROLS = `:is(${CONTROLS}) :is(${ICONS})`;

/** 只有图标、没有字的按钮和链接（页头的搜索、菜单，侧栏的收起钮）：够小、画着东西才算。身子盖住它，访客就点不着、看不见 */
function iconControl(el: Element, r: DOMRect, boxed: boolean): boolean {
  if (r.width < ICON_MIN_PX || r.height < ICON_MIN_PX || r.width > ICON_MAX_PX || r.height > ICON_MAX_PX) return false;
  if (!el.matches(CONTROLS)) return false;
  return boxed || el.childElementCount > 0;
}

/** 整个能点的地方比这大，里面的小色块就是装饰，不是按钮本身 */
const POINTER_HOST_MAX_PX = 108;

/** 在一个勾选框、单选框的标签里（或者自己就是标签）；那个框藏没藏起来都一样 */
function ofTick(el: Element): boolean {
  const tick = el.closest('label')?.control;
  return tick?.tagName === 'INPUT' && ((tick as HTMLInputElement).type === 'checkbox' || (tick as HTMLInputElement).type === 'radio');
}

/**
 * 画出来的控件：真正的勾选框藏着，访客看见、点的是旁边一小块有颜色的东西（商品的颜色、尺码，设置里的开关），
 * 或者一小块鼠标移上去变成手的色块。里面没有字，标签上也看不出是按钮
 */
function drawnControl(el: Element, r: DOMRect, boxed: boolean, styleOf: (e: Element) => StyleView): boolean {
  if (!boxed || r.width < ICON_MIN_PX || r.height < ICON_MIN_PX || r.width > ICON_MAX_PX || r.height > ICON_MAX_PX || hasOwnText(el, true)) return false;
  if (ofTick(el)) return true;
  if (styleOf(el).cursor !== 'pointer') return false;
  let host = el;
  for (let up = el.parentElement; up && styleOf(up).cursor === 'pointer'; up = up.parentElement) host = up;
  const h = host.getBoundingClientRect();
  return h.width <= POINTER_HOST_MAX_PX && h.height <= POINTER_HOST_MAX_PX;
}

/**
 * 样式表画的、没有字的小图案（`::before { content: "" }` 加底色、描边、底图）：标签上的勾选格、滑块，列表前的圆点，
 * 表格里用两条边拼的勾。绝对定位的有算好的位置；跟着排版走的只在里面没有别的东西时认（按对齐方式放）
 */
function drawnMarks(el: Element, r: DOMRect): Ink[] {
  const win = el.ownerDocument.defaultView;
  if (!win) return [];
  const out: Ink[] = [];
  let host: CSSStyleDeclaration | null = null;
  const px = (v: string): number => Number.parseFloat(v) || 0;
  for (const which of PSEUDOS) {
    const s = win.getComputedStyle(el, which);
    if (!/^(""|'')$/.test(s.content) || !isRendered(s) || !(hasVisualBox(s) || px(s.borderLeftWidth) + px(s.borderRightWidth) + px(s.borderBottomWidth) > 0)) continue;
    const { w, h } = pseudoSize(s);
    const most = ofTick(el) ? ICON_MAX_PX : MARK_MAX_PX;
    if (w < TICK_MIN_PX || h < TICK_MIN_PX || w > most || h > most) continue;
    host ??= win.getComputedStyle(el);
    let l: number;
    let t: number;
    if (s.position === 'absolute') {
      if (host.position === 'static') continue;
      l = px(host.borderLeftWidth) + px(s.left) + px(s.marginLeft);
      t = px(host.borderTopWidth) + px(s.top) + px(s.marginTop);
    } else {
      if (s.position === 'fixed' || el.childElementCount > 0 || hasOwnText(el, false)) continue;
      const left = px(host.borderLeftWidth) + px(host.paddingLeft);
      const right = r.width - px(host.borderRightWidth) - px(host.paddingRight);
      l = host.display.includes('flex') ? (host.justifyContent === 'center' ? (left + right - w) / 2 : left) : alignedAt(host, left, right, w);
      t = (r.height - h) / 2;
    }
    out.push({ l, t, r: l + w, b: t + h, fl: l, fr: l + w, ll: l, lr: l + w, lt: t });
  }
  return out;
}

/** 没有字的小图案：小图标、小图片，画了底色或底图的小块，图标字体写的符号 */
function wordlessMark(el: Element, tag: string, r: DOMRect, style: StyleView, boxed: boolean): boolean {
  if (Math.min(r.width, r.height) < MARK_MIN_PX || Math.max(r.width, r.height) > MARK_MAX_PX) return false;
  if (tag === 'IMG' || tag === 'SVG' || tag === 'CANVAS') return true;
  return (boxed || style.backgroundImage.includes('url(') || (el.childElementCount === 0 && styledWords(el).length > 0)) && !hasOwnText(el, true);
}

/** 浏览器自带的播放器：声音的整条都是控件，视频的在最下面一条（时间、进度、音量、全屏） */
const PLAYER_BAR_PX = 56;
function playerBar(el: Element, tag: string, r: DOMRect): Ink[] {
  if ((tag !== 'AUDIO' && tag !== 'VIDEO') || !(el as HTMLMediaElement).controls) return [];
  const t = tag === 'AUDIO' ? 0 : Math.max(0, r.height - PLAYER_BAR_PX);
  return [{ l: 0, t, r: r.width, b: r.height, fl: 0, fr: r.width, ll: 0, lr: r.width, lt: t }];
}

/** 占到窗口这么宽就是横贯底部的条，不是角上的挂件 */
const BOTTOM_BAR_WIDTH = 0.8;

/** 标志、小插图最高这么高；再大就是整幅的画，不当“字”让开一大片 */
const LOGO_MAX_HEIGHT = 160;
/** 图表比这小的是图标、迷你走势线；占到视口这么大一片的多半是铺在页面后面的背景画布 */
const CHART_MIN_WIDTH = 96;
const CHART_MIN_HEIGHT = 48;
const CHART_MAX_AREA = 0.6;

/**
 * 画在画布或 SVG 里的图表：刻度、日期、图例是画上去的，量不出一个个字在哪儿，整张都按字让开。
 * SVG 里面有文字元素才算（插画不算）；画布里画了什么看不见，只排除铺在后面当背景的
 */
function chart(el: Element, tag: string, style: CSSStyleDeclaration, r: DOMRect, vpArea: number): boolean {
  if ((tag !== 'CANVAS' && tag !== 'SVG') || r.width < CHART_MIN_WIDTH || r.height < CHART_MIN_HEIGHT || r.width * r.height > vpArea * CHART_MAX_AREA) return false;
  if (tag === 'SVG') return el.querySelector('text') !== null;
  return style.pointerEvents !== 'none' && !(Number.parseInt(style.zIndex, 10) < 0);
}

/** 两侧至少有这么长一截直边才爬 */
const MIN_STRAIGHT_SIDE_PX = 16;

/** 下沿台面的 id：元素的 id 加这个后缀 */
export const FOOT_SUFFIX = ':foot';

/** 正着的元素里的 1px 在屏幕上是多少（自己或外面有 zoom、transform: scale 时不是 1）；offsetWidth 取过整，差一点点的不算 */
function scaleOf(el: Element, r: DOMRect): number {
  const w = (el as Partial<HTMLElement>).offsetWidth ?? 0;
  const k = w > 0 ? r.width / w : 1;
  return Math.abs(k - 1) < 0.02 || !(k > 0) ? 1 : k;
}

/** 元素里面那一块（不算边框、滚动条）转过以后外面那个正的框，相对元素框左上角 */
function insideOf(el: Element, r: DOMRect, [a, b, c, d]: Turn): Scroller['inset'] {
  const { offsetWidth = 0, offsetHeight = 0 } = el as Partial<HTMLElement>;
  const { clientLeft: x, clientTop: y, clientWidth: w, clientHeight: h } = el;
  /** w × h 的一块转过以后，最左（最上）的那个角比左上角还靠外多少 */
  const out = (p: number, q: number, wide: number, high: number): number => Math.min(0, p * wide) + Math.min(0, q * high);
  return {
    l: a * x + c * y + out(a, c, w, h) - out(a, c, offsetWidth, offsetHeight),
    t: b * x + d * y + out(b, d, w, h) - out(b, d, offsetWidth, offsetHeight),
    w: Math.abs(a) * w + Math.abs(c) * h || r.width,
    h: Math.abs(b) * w + Math.abs(d) * h || r.height,
  };
}

/** 歪着的转正了：台面那一份只核对过最高的那一头，看得见哪几截先照歪着的时候算，重新核对过再说。不然转正的那一刻脚下空一下 */
function straighten(e: Entity): void {
  const was = e.ledge;
  if (was?.line?.layer !== null || !was.edges || !e.edges) return;
  const { width } = e.layout;
  const at = stretched(was.extent, [0, width]);
  e.edges = { ...e.edges, width, top: was.edges.map(([a, b]) => [at(a), at(b)] as const) };
}

/** 台面刚开始歪：照它的样子记一份上沿 */
function asLedge({ semantic, material, materialSource, surfaceColor, borderRadius }: PlatformInfo): LedgeLook {
  return { semantic, material, materialSource, surfaceColor, borderRadius, boxed: true, line: null };
}

/** 元素下沿那道线 */
export function footOf(r: DOMRect): { x: number; y: number; width: number; height: number } {
  return { x: r.x, y: r.bottom, width: r.width, height: FOOT_HEIGHT_PX };
}

interface Ctx {
  readonly scroller: Scroller | null;
  readonly fixed: boolean;
  readonly sensitive: boolean;
  readonly noFx: boolean;
  readonly inInput: boolean;
  readonly sticky: Entity | null;
  /** 最近的平台祖先顶边：顶边重合的子元素不再重复登记 */
  readonly platformTop: { readonly y: number; readonly x0: number; readonly x1: number } | null;
  /**
   * 祖先里已经有按字算范围的块（文字台面、当不了台面的字）：里面的行内字已经算进去了。
   * 'inline'：外层只量了它自己直接写着的字，里面只有行内元素算过，块还要自己记
   */
  readonly inText: boolean | 'inline';
  /** 在吸顶页头这类总盖在宠物前面的东西里：里面的字宠物本来就挡不住 */
  readonly front: boolean;
  /**
   * 在留白区（[data-pawge-avoid]）里：宠物自己不去，里面的不作台面、不作目标，字也不另外记（整块已经让开了）。
   * 只认访客亲手放得上去的上沿（ledges），和焦点进去要让开的输入框
   */
  readonly keep: boolean;
  /** 祖先一层层画下来，这里底下是什么颜色（null：底下是图片） */
  readonly under: Under;
  /** 祖先一层层转下来，这里是正的还是歪的（null：说不准） */
  readonly turn: Turn | null;
}

interface Frame {
  /** null：排在它上面的这一批到此扫完了（full：整页那一轮） */
  readonly el: Element | null;
  /** null：补扫的子树，轮到它时再看它在哪儿（外层这会儿可能还没扫） */
  readonly ctx: Ctx | null;
  readonly full?: boolean;
}

export interface ScanWorld {
  readonly registrar: ElementRegistrar;
  readonly leases: LeaseGeometryView;
  readonly entities: Map<EntityId, Entity>;
  readonly scrollers: Map<EntityId, Scroller>;
  readonly byElement: WeakMap<Element, Entity>;
  /** 大版块、大图、底下画了线的行的下沿（Entity.foot） */
  readonly feet: WeakMap<Element, Entity>;
  readonly scrollerByElement: WeakMap<Element, Scroller>;
  readonly overlays: Set<Element>;
  readonly viewport: () => { readonly width: number; readonly height: number };
  readonly highlightApi: boolean;
  /** WAAPI `composite: 'add'` 可用（否则 T1 / T1.5 一律不可用，蓝图 11.5） */
  readonly compositeAdd: boolean;
  /** 站点或访客点过名的元素（registerDynamicElement） */
  readonly asked: (el: Element) => boolean;
  /** 观察新登记的实体（ResizeObserver 等） */
  readonly observe: (el: Element) => void;
  /** 元素刚变成留白区：里面已登记的台面立刻淘汰（不等下一整轮），宠物不会还站在里面的旧台面上；访客放得上去的（ledges）照留 */
  readonly forgetInside: (el: Element) => void;
  /** 走到它时已经看不见了（淡出后还留在页面里的提示）：`whole` 时连同里面的，false 时只有它自己（里面的可能另外看得见） */
  readonly unseen: (el: Element, whole: boolean) => void;
  /** 扫到了一个正借去做动作的 */
  readonly leased: (el: Element) => void;
  /** 走进了一个 open shadow root */
  readonly entered: (root: ShadowRoot) => void;
}

const ROOT_CTX: Ctx = { scroller: null, fixed: false, sensitive: false, noFx: false, inInput: false, sticky: null, platformTop: null, inText: false, front: false, keep: false, under: [255, 255, 255, 255], turn: UPRIGHT };

/** 里面读不到的框：嵌进来的页面，和关着 Shadow DOM 的组件（自定义标签，外面看是空的） */
function sealed(el: Element, tag: string): boolean {
  return EMBEDS.has(tag) || (tag.includes('-') && el.shadowRoot === null && el.childElementCount === 0);
}

/** 框贴着窗口的哪个底角；两边都贴着时算右边（聊天按钮几乎都在右下），都不贴返回 null */
function cornerOf(r: DOMRect, vp: { readonly width: number; readonly height: number }): 'left' | 'right' | null {
  const right = vp.width - r.right;
  if (Math.abs(vp.height - r.bottom) > FLOATING_WIDGET_EDGE_PX || Math.min(r.left, right) > FLOATING_WIDGET_EDGE_PX) return null;
  return right <= r.left ? 'right' : 'left';
}

/** 底色已经算进页面底色里的 */
function isRoot(el: Element): boolean {
  return el === el.ownerDocument.documentElement || el === el.ownerDocument.body;
}

/**
 * 只读、可分片的深度优先扫描器（蓝图 4.1、4.2）：
 * 每片在截止时间前停下，下次从栈中续扫；一轮最多测量 600 个候选（之后只量画面里看得见的）；
 * 穿透 Open Shadow，跳过舞台宿主与 [data-pawge-ignore]；远离视口的小元素整棵跳过。
 */
export class Scanner {
  readonly #w: ScanWorld;
  readonly #win: Window;
  readonly #now: () => number;
  /** 末尾先扫。补扫的子树排在最前面：一直在重画的那一块不会把整页那一轮、先排的子树一直压着 */
  #stack: Frame[] = [];
  /** 排着队、还没轮到的补扫子树 */
  readonly #queued = new Set<Element>();
  #ended = false;
  #fullDone = false;
  #measured = 0;
  #pass = 0;
  #bareTextCount = 0;
  #markCount = 0;
  #pageBg: RGBA = [255, 255, 255, 255];
  readonly #styles = new WeakMap<Element, CSSStyleDeclaration>();
  /** 每个元素最近一次走到它是在哪一轮（整棵跳过的不算） */
  readonly #visited = new WeakMap<Element, number>();
  #dark: MediaQueryList | null = null;
  /** 屏幕上的取点问到第几个了（lookAround） */
  #looked = 0;

  constructor(win: Window, now: () => number, world: ScanWorld) {
    this.#win = win;
    this.#now = now;
    this.#w = world;
  }

  get pass(): number {
    return this.#pass;
  }

  get running(): boolean {
    return this.#stack.length > 0;
  }

  /** 整页那一轮扫完了 */
  get fullDone(): boolean {
    return this.#fullDone;
  }

  /** 上次问过之后有没有哪一批扫完了（后面可能还排着别的） */
  takeEnded(): boolean {
    const ended = this.#ended;
    this.#ended = false;
    return ended;
  }

  get pageBackground(): RGBA {
    return this.#pageBg;
  }

  /** 开始一轮全量扫描（已有一轮在跑时重来） */
  startFull(): void {
    const doc = this.#win.document;
    this.#pass++;
    this.#measured = 0;
    this.#bareTextCount = this.#markCount = 0;
    this.#stack = [{ el: null, ctx: null, full: true }];
    this.#queued.clear();
    this.#fullDone = false;
    this.#pageBg = this.#computePageBg();
    const body = doc.body as Element | null;
    if (body) this.#stack.push({ el: body, ctx: { ...ROOT_CTX, under: this.#pageBg } });
  }

  /** 只重扫某个子树（脏区），不开新的一轮。排在已经排着的后面，还没轮到的不重复排；first：插到最前，马上就扫 */
  enqueueSubtree(root: Element, first = false): void {
    if (!root.isConnected || this.#skipped(root) || (!first && this.#queued.has(root))) return;
    if (this.#stack.length === 0) this.#bareTextCount = this.#markCount = 0;
    if (first) this.#stack.push({ el: root, ctx: null });
    else {
      this.#queued.add(root);
      this.#stack.unshift({ el: null, ctx: null }, { el: root, ctx: null });
    }
  }

  /**
   * 画面里看得见、却没扫到的东西：弹窗、提示条常挂在页面末尾一个很小（甚至没有大小）的空壳里，自己用 fixed 铺在屏幕上，
   * 按位置跳过空壳就把它们一起漏了。扫完一遍后在屏幕上取几个点问问最上面是谁，这一轮没见过的从它在画面里的最外层补扫。
   * 时间用完就停在问到的那一点，下一回接着问；返回还有没有没问的点（要补扫的已经排进去了）
   */
  lookAround(vp: { readonly width: number; readonly height: number }, deadline: number): boolean {
    const found = new Set<Element>();
    do {
      const i = this.#looked;
      let el = topmostAt(this.#win.document, ...lookPoint(i, vp));
      let top: Element | null = null;
      for (; el && !this.#seen(el); el = el.parentElement) {
        const r = el.getBoundingClientRect();
        if (r.bottom <= 0 || r.right <= 0 || r.top >= vp.height || r.left >= vp.width || r.width === 0 || r.height === 0) break;
        top = el;
      }
      if (top) found.add(top);
      this.#looked = (i + 1) % LOOK_POINTS;
    } while (this.#looked !== 0 && this.#now() < deadline);
    for (const el of found) this.enqueueSubtree(el);
    return this.#looked !== 0;
  }

  /** 这一轮扫过它；图形、嵌在别的东西里的（下拉框的选项）由外层代表 */
  #seen(el: Element): boolean {
    return this.#visited.get(el) === this.#pass || (el as Partial<SVGElement>).ownerSVGElement != null || isRoot(el);
  }

  /** 推进扫描直到截止时间；返回是否还有剩余 */
  step(deadline: number): boolean {
    const vp = this.#w.viewport();
    while (this.#stack.length > 0) {
      if (this.#now() >= deadline) return true;
      if (this.#measured >= MAX_ON_SCREEN_CANDIDATES) {
        this.#stack = [];
        this.#queued.clear();
        this.#ended = true;
        this.#fullDone = true;
        return false;
      }
      const frame = this.#stack.pop();
      if (!frame) break;
      if (frame.el === null) {
        this.#ended = true;
        if (frame.full === true) this.#fullDone = true;
        continue;
      }
      if (frame.ctx === null) this.#queued.delete(frame.el);
      if (!frame.el.isConnected) continue;
      const ctx = frame.ctx ?? this.#contextFor(frame.el);
      if (ctx) this.#visit(frame.el, ctx, vp);
    }
    return false;
  }

  /** 重测单个实体（ResizeObserver、过渡结束、租约释放后） */
  remeasure(e: Entity): void {
    const el = e.ref.deref();
    if (!el?.isConnected) return;
    if (this.#w.leases.isFrozen(e.id)) return; // 租约期间冻结为签发前几何（4.4）
    const r = el.getBoundingClientRect();
    if (e.ledge) e.ledge.stale = true;
    if (e.ledge?.line) e.ledge = { ...e.ledge, line: this.#lineNow(el, r, e.ledge) };
    if (e.foot) {
      Object.assign(e.layout, footOf(r));
      e.dirty = false;
      e.edgesStale = true;
      return;
    }
    e.layout.x = r.x;
    e.layout.y = r.y;
    e.layout.width = r.width;
    e.layout.height = r.height;
    e.dirty = false;
    e.edgesStale = true;
    // 尺寸变了，文字随之重排：字的范围也重量
    if (e.platform?.ink) e.platform = { ...e.platform, ink: e.platform.ink.whole === true ? wholeBox(r) : runsOf(el, r, (c) => this.#inline(c)) ?? inkOf(el, r) ?? e.platform.ink };
    if (e.platform?.inner) e.platform = { ...e.platform, inner: inkOf(el, r) ?? outlineOf(el, r) };
    const player = playerBar(el, el.tagName.toUpperCase(), r);
    if (e.bareText) e.bareText = player.length > 0 ? player : e.bareLoose ? looseInk(el, r, (c) => this.#inline(c)) : e.bareText.some((t) => t.whole === true) ? [wholeBox(r)] : smallInk(el, r);
    const s = this.#w.scrollerByElement.get(el);
    if (s) this.#measureScroller(s, el, r);
  }

  /** 正在转的（鼠标放上去转正的卡片）：歪到了哪儿，上沿就在哪儿。转正了的先给一条平的，等停下来重新核对 */
  lean(e: Entity): void {
    const el = e.ref.deref();
    const look = e.ledge ?? (e.platform && !e.platform.ink ? asLedge(e.platform) : null);
    if (!el || !look || e.foot) return;
    const line = this.#lineNow(el, e.layout, look);
    if (line) this.#putLedge(e, { ...look, line });
  }

  /** 这会儿上沿在哪儿。转正了、差不多转正了就是一条平的；转得太斜、说不准的，先照原来那条，停下来重新扫描时再定 */
  #lineNow(el: Element, r: Rect2D, look: LedgeLook): TopLine | null {
    const style = this.#style(el);
    const outer = this.#turnOf(parentAcrossShadow(el));
    const turn = turnedBy(style, outer);
    const { line } = look;
    if (line?.layer != null) return labelTop(el, style, r, turn, (q) => this.#style(q)) ?? line;
    const now = leaningTop(el, style, r, turn, outer, look.borderRadius, (q) => this.#style(q));
    return now === 'level' ? line && flatTop(r, look.borderRadius) : now ?? line;
  }

  /** 只重测滚动容器自己的外框与滚动位置（里面的元素各自重测） */
  remeasureScroller(s: Scroller): void {
    const el = s.ref.deref();
    if (el?.isConnected) this.#measureScroller(s, el, el.getBoundingClientRect());
  }

  /** 浏览器自己的底色：页面什么底都没铺时露出来的 */
  get base(): RGBA {
    this.#dark ??= this.#win.matchMedia('(prefers-color-scheme: dark)');
    return this.#dark.matches && this.#style(this.#win.document.documentElement).colorScheme.includes('dark') ? [18, 18, 18, 255] : [255, 255, 255, 255];
  }

  /** html、body 的底色叠在一起（半透明的也叠上去） */
  #computePageBg(): RGBA {
    const doc = this.#win.document;
    let bg = this.base;
    for (const el of [doc.documentElement as Element, doc.body as Element | null]) if (el) bg = over(background(this.#style(el)), bg);
    return bg;
  }

  /** 逐点核对边用的（EdgeProbe）：样式缓存共用一份 */
  styleOf(el: Element): CSSStyleDeclaration {
    return this.#style(el);
  }

  #style(el: Element): CSSStyleDeclaration {
    let s = this.#styles.get(el);
    if (!s) {
      s = this.#win.getComputedStyle(el); // 计算样式对象是活的，可以缓存引用
      this.#styles.set(el, s);
    }
    return s;
  }

  #inline(el: Element): boolean {
    return this.#style(el).display === 'inline';
  }

  #skipped(el: Element): boolean {
    return SKIP_TAGS.has(el.tagName.toUpperCase()) || el.localName === STAGE_HOST_TAG || el.hasAttribute('data-pawge-ignore') || el.hasAttribute('hidden');
  }

  /**
   * 为脏子树根重建继承上下文：沿祖先向上找最近的滚动容器与限制标记。
   * 祖先里有被跳过的元素（[data-pawge-ignore]、舞台宿主、hidden 等）时返回 null：整棵子树都不归感知管，
   * 哪怕变更记录的目标落在它里面（例如被忽略的工具面板每次刷新时改动的内部节点）。
   */
  #contextFor(el: Element): Ctx | null {
    let scroller: Scroller | null = null;
    let fixed = false;
    let sensitive = false;
    let noFx = false;
    let inInput = false;
    let keep = false;
    for (let cur = parentAcrossShadow(el), depth = 0; cur && depth < 64; cur = parentAcrossShadow(cur), depth++) {
      if (this.#skipped(cur)) return null;
      if (cur.hasAttribute('data-pawge-avoid')) keep = true;
      scroller ??= this.#w.scrollerByElement.get(cur) ?? null;
      if (cur.hasAttribute('data-pawge-sensitive')) sensitive = true;
      if (cur.hasAttribute('data-pawge-no-fx')) noFx = true;
      if (cur instanceof HTMLElement && cur.isContentEditable) inInput = true;
      if (!fixed && this.#style(cur).position === 'fixed') fixed = true;
    }
    let sticky: Entity | null = null;
    let platformTop: Ctx['platformTop'] = null;
    let inText: Ctx['inText'] = false;
    let front = false;
    for (let cur = parentAcrossShadow(el), depth = 0; cur && depth < 64; cur = parentAcrossShadow(cur), depth++) {
      const e = this.#w.byElement.get(cur);
      if (e && (e.platform?.ink || e.bareText)) inText ||= e.bareText !== null && e.bareLoose ? 'inline' : true;
      if (e?.occluder?.alwaysFront === true) front = true;
      if (!sticky && e?.sticky === true) sticky = e;
      // 最近的平台祖先：子树单独重扫时也要和整页扫描一样，跟它比顶边（否则窗口里的地址框单独扫到时成了另一块台面）
      if (!platformTop && e?.platform) {
        const r = cur.getBoundingClientRect();
        platformTop = { y: r.top, x0: r.left, x1: r.right };
      }
    }
    return { scroller, fixed, sensitive, noFx, inInput, sticky, platformTop, inText, front, keep, under: this.#underOf(el), turn: this.#turnOf(parentAcrossShadow(el)) };
  }

  /** 某个元素底下是什么颜色：从最近的一层实底往里叠 */
  #underOf(el: Element): Under {
    const chain: Element[] = [];
    for (let cur = parentAcrossShadow(el); cur && chain.length < 64; cur = parentAcrossShadow(cur)) chain.push(cur);
    let under: Under = this.#pageBg;
    for (const e of chain.reverse()) if (!isRoot(e)) under = underneath(this.#face(e), under);
    return under;
  }

  /** 连同外面各层一起转成什么样 */
  #turnOf(el: Element | null): Turn | null {
    const chain: Element[] = [];
    for (let cur = el; cur && chain.length < 64; cur = parentAcrossShadow(cur)) chain.push(cur);
    return chain.reduceRight<Turn | null>((outer, e) => turnedBy(this.#style(e), outer), UPRIGHT);
  }

  /** 它的框照谁的样式画：平常就是它自己，底色画在 ::before / ::after 上的控件是那一层 */
  #face(el: Element): CSSStyleDeclaration {
    const style = this.#style(el);
    return coatOf(el, style, (e) => this.#style(e)) ?? style;
  }

  #visit(el: Element, ctx: Ctx, vp: { readonly width: number; readonly height: number }): void {
    if (this.#skipped(el)) return;
    // 往里走的都算在留白区里；它自己照样登记成回避区。外壳没有大小、离得远的也一样
    const inside: Ctx = !ctx.keep && el.hasAttribute('data-pawge-avoid') ? { ...ctx, keep: true } : ctx;
    const r = el.getBoundingClientRect();
    const tag = el.tagName.toUpperCase();
    const nearY = vp.height * NEAR_VIEWPORT_RATIO;
    const far = r.bottom < -nearY || r.top > vp.height + nearY || r.right < -vp.width * 0.5 || r.left > vp.width * 1.5;
    // 没有面积的空壳：display: contents，或者里面全是 fixed / absolute 的东西（组件挂载点、插件塞进页面末尾的一层）。
    // 自己在哪儿不说明里面的在哪儿：手机标签栏、悬浮按钮、Cookie 条常常就套在页面最底下的这种壳里
    if ((r.width === 0 && r.height === 0) || (far && !ctx.fixed && (r.width === 0 || r.height === 0))) {
      if (el.childElementCount === 0 && !el.shadowRoot) return;
      const shell = this.#style(el);
      if (shell.display === 'none') return;
      this.#visited.set(el, this.#pass);
      this.#pushChildren(el, shell.position === 'fixed' ? { ...inside, fixed: true } : inside);
      return;
    }
    if (far && !ctx.fixed) {
      // 远离视口：小元素连同子树一起跳过；大容器继续向下找靠近视口的部分。
      // 内容可能比框长得多（html、body 写了 height: 100%，浮动的栏目撑不开外层）：框早滚出画面了，内容还在眼前
      const reachesDown = r.top + el.scrollHeight >= -nearY && r.top <= vp.height + nearY && el.scrollHeight > r.height + 1;
      if (r.height < vp.height * 2 && r.width < vp.width * 2 && !reachesDown) return;
      this.#visited.set(el, this.#pass);
      this.#pushChildren(el, inside);
      return;
    }
    // 名额用完了：画面外的不再量，眼前的照样量完（密密麻麻的表格、长列表，屏幕下半截的字不能当作不存在）
    if (this.#measured >= MAX_CANDIDATES && !ctx.fixed && (r.top > vp.height || r.left > vp.width || r.right < 0 || Math.max(r.bottom, r.top + el.scrollHeight) < 0)) return;
    this.#visited.set(el, this.#pass);
    const style = this.#style(el);
    this.#measured++;
    if (!isRendered(style)) {
      const holds = style.visibility === 'hidden' && style.display !== 'none' && Number.parseFloat(style.opacity) > 0.05;
      this.#w.unseen(el, !holds);
      if (holds) this.#pushChildren(el, inside);
      return;
    }
    const fixed = ctx.fixed || style.position === 'fixed';
    const sensitive = ctx.sensitive || el.hasAttribute('data-pawge-sensitive');
    const noFx = ctx.noFx || el.hasAttribute('data-pawge-no-fx');
    // 敏感容器自身已整体回避；其中的输入控件一律升级为 sensitiveInput
    const ownAvoid = avoidReasonOf(el, false);
    const marked = ctx.sensitive && ownAvoid === 'input' ? 'sensitiveInput' : ownAvoid;
    // 留白区里又写了一层：外面那一整块已经让开了，不另外记
    const avoid = ctx.keep && marked === 'keepClear' ? null : marked;
    // 宠物自己可以去的地方：当台面、记字、躲猫猫都只看这些
    const free = avoid === null && !ctx.keep;
    const area = r.width * r.height;
    const vpArea = vp.width * vp.height;

    // 滚动 / 裁剪容器
    let scroller = ctx.scroller;
    if (clipsContent(style) && tag !== 'BODY' && tag !== 'HTML' && !REPLACED.has(tag)) scroller = this.#ensureScroller(el, r, style, ctx);

    const sticky = style.position === 'sticky';
    const bg = background(style);
    const front = !ctx.keep && (el.getAttribute('data-pawge-occluder') === 'front' || ((fixed || sticky) && area <= vpArea * FRONT_OCCLUDER_MAX_AREA && bg[3] >= 217 && r.width >= vp.width * 0.4));
    // 贴着底角的小挂件（聊天按钮）整个让开；横贯窗口底部的条（手机标签栏、一行高的 Cookie 条）不是挂件，它的上沿和高一点的条一样能站
    const floating = !ctx.keep && fixed && !(front && r.width >= vp.width * BOTTOM_BAR_WIDTH) && area < vpArea * FLOATING_WIDGET_MAX_AREA && r.bottom >= vp.height - FLOATING_WIDGET_EDGE_PX && (r.left <= FLOATING_WIDGET_EDGE_PX || r.right >= vp.width - FLOATING_WIDGET_EDGE_PX) && r.top > vp.height * 0.5;
    // 比挂件大得多、自己什么也没画、里面又读不到的框：聊天插件给展开后的面板留的位置，平时只有角上一个按钮看得见
    const corner = fixed && !floating && free && !front && sealed(el, tag) && !showsBox(style, ctx.under, r, visibleFrom(el)) ? cornerOf(r, vp) : null;
    const curtain = fixed && r.width >= vp.width * 0.85 && r.height >= vp.height * 0.85 && background(style)[3] >= 38;
    const isOverlay = curtain && free;
    if (isOverlay) this.#w.overlays.add(el);

    const visible = visibleFrom(el);
    let face = style;
    let boxed = showsBox(style, ctx.under, r, visible);
    if (!boxed && (face = this.#face(el)) !== style) boxed = showsBox(face, ctx.under, r, visible);
    // 一道横线（<hr>、1px 高的分隔块）：看得见、够长就能站
    const rule = boxed && r.height < MIN_PLATFORM_HEIGHT && r.width >= MIN_RULE_WIDTH && el.childElementCount === 0 && !hasOwnText(el, false);
    // 点了名的小图案（图标、画出来的光标）：本身不是台面，也认得它，技能好对着它演；不站上去，身子让开
    const asked = r.width <= ASKED_MAX_PX && r.height <= ASKED_MAX_PX && this.#w.asked(el);
    // 浏览器自己画的进度条、刻度条：Firefox 把它没用上的旧样子写在样式里，读着像有底色、有边框。和别的浏览器一样，只有访客放才站
    const native = selfDrawn(el) && style.appearance !== 'none';
    const isPlatformCandidate =
      free &&
      !floating &&
      !ctx.inInput &&
      tag !== 'BODY' &&
      r.width >= MIN_PLATFORM_WIDTH &&
      (r.height >= MIN_PLATFORM_HEIGHT || rule) &&
      !isOverlay &&
      (style.display !== 'inline' || REPLACED.has(tag)) &&
      (BLOCK_PLATFORM_TAGS.has(tag) || (boxed && !native) || el.hasAttribute('data-pawge-perch') || el.hasAttribute('data-pawge-material') || el.hasAttribute('data-pawge-cue') || el.getAttribute('role') === 'button' || asked) &&
      !(r.width >= vp.width * 0.95 && r.height >= vp.height * 0.9 && !boxed);
    // 顶边和外层台面重合，或只在它下面几像素（窗口标题栏里的地址框）：站上去脚就陷在外层的上沿里，算同一块台面
    const below = ctx.platformTop === null ? 0 : r.top - ctx.platformTop.y;
    // 只比露出来的那一截：歪着的卡片里，照片比卡片高，它的外框就比卡片宽，多出来的早被卡片裁掉了
    const clip = clipOf(ctx.scroller);
    const duplicate = ctx.platformTop !== null && below > -3 && below < NESTED_TOP_SNAP_PX && Math.max(r.left, clip.x) >= ctx.platformTop.x0 - 1 && Math.min(r.right, clip.x + clip.width) <= ctx.platformTop.x1 + 1;

    const peekable = isPlatformCandidate && bg[3] >= 217 && r.height >= 48 && r.width >= 64 && !fixed;

    // 当不了台面的字（页脚栏目名这种 14px 高的小标题、并排的小字、卡片底下那行链接）：记下字的范围，宠物身子和气泡都让开。
    // 有底色或描边的框里自己带的字（地址栏、便签、徽章）也记：框是台面，框上的字照样不能挡；
    // 和外层台面算同一块的（贴着工具条上沿的地址框）更得记，不然它的字谁也不管。
    // 行内元素只在外面没有按字算的块时才记（段落里的链接已经算在段落的字里了）
    // 贴着外层台面上沿的一条有底色的窄条（窗口标题栏、卡片顶上的工具条）不另算台面，但它的下沿是一道看得见的线：
    // 整条记下来，宠物身子不从下面探进它、气泡也不压它
    // 浮在页面上的提示、对话框（fixed）里的字也记：宠物画在它们前面。总盖在宠物前面的页头里的不用
    const inline = style.display === 'inline' && !REPLACED.has(tag);
    const counted = ctx.inText === true || (ctx.inText === 'inline' && inline);
    const ok = !counted && free && !floating && !ctx.front && !front && !ctx.inInput && !REPLACED.has(tag) && this.#bareTextCount < MAX_BARE_TEXT;
    const small = ok && !isOverlay && tag !== 'BODY' && r.height <= BARE_TEXT_MAX_HEIGHT;
    const loose = ok && !small && (!isPlatformCandidate || duplicate || boxed);
    const drawn = ok && drawnControl(el, r, boxed, (e) => this.#style(e));
    let bare: Ink[] = [];
    let charted = false;
    if (small && duplicate && boxed && r.height >= MIN_PLATFORM_HEIGHT) bare = [wholeBox(r)];
    else if (small && ((Math.min(r.width, r.height) >= TICK_MIN_PX && el.matches(TICKS)) || drawn)) bare = [wholeBox(r)];
    // 图标带个角标数字的（铃铛上的“3+”）：字只有角标那一点，图标也不能挡，整个算；没有底色的 role="button" 同样
    else if (small && !inline && !boxed && iconControl(el, r, boxed) && el.querySelector(ICONS) !== null && (isPlatformCandidate || hasOwnText(el, true))) bare = [wholeBox(r)];
    else if (small && (!isPlatformCandidate || duplicate || boxed) && hasOwnText(el, !inline && INK_TAGS.has(tag) && el.querySelector(ICON_CONTROLS) === null)) bare = smallInk(el, r);
    else if (small && !isPlatformCandidate && iconControl(el, r, boxed)) bare = [wholeBox(r)];
    // 一段字里的图标按钮（安装命令后面的复制钮）：那段字只量了字，按钮没人记，身子就挡在它前面
    else if (ctx.inText === true && free && !floating && !front && !ctx.front && !ctx.inInput && this.#bareTextCount < MAX_BARE_TEXT && (tag === 'BUTTON' || boxed) && iconControl(el, r, boxed)) bare = [wholeBox(r)];
    // 一段字里带底色、描边的按钮（<p> 里并排放着的“安装”“看文档”）：字外面那圈底色也是按钮，身子、气泡只让开字就压在按钮边上
    else if (ctx.inText === true && !inline && boxed && free && !floating && !front && !ctx.front && !ctx.inInput && this.#bareTextCount < MAX_BARE_TEXT && (!isPlatformCandidate || duplicate) && r.height <= BARE_TEXT_MAX_HEIGHT && el.matches(CONTROLS)) bare = [wholeBox(r)];
    // 链接、按钮里和字并排的小标志、小图标（“图标 + 站名”的标志链接）：字由旁边那个元素自己记，图也不能挡
    else if ((!isPlatformCandidate || duplicate) && !counted && free && !floating && !front && !ctx.front && !ctx.inInput && this.#bareTextCount < MAX_BARE_TEXT && (tag === 'IMG' || tag === 'SVG') && Math.min(r.width, r.height) >= ICON_MIN_PX && r.height <= ICON_MAX_PX && el.closest(CONTROLS) !== null) bare = [wholeBox(r)];
    // 自己没有字、字全是样式表写上去的小标签（“新”、“deprecated”）
    else if (small && (!isPlatformCandidate || duplicate || boxed) && styledWords(el, true).length > 0) bare = smallInk(el, r);
    // 贴着外层上沿的标志、插图不另算台面，画的东西照样不能挡；照片不算（宠物本来就能站在照片前面）
    else if (duplicate && isPlatformCandidate && !boxed && !front && !ctx.front && (tag === 'IMG' || tag === 'SVG') && r.height <= LOGO_MAX_HEIGHT && this.#bareTextCount < MAX_BARE_TEXT && !fullyPainted(el, style)) bare = [wholeBox(r)];
    else if (free && !floating && !front && !ctx.front && this.#bareTextCount < MAX_BARE_TEXT && chart(el, tag, style, r, vpArea)) {
      bare = [wholeBox(r)];
      charted = true;
    }
    else if (loose) bare = looseInk(el, r, (c) => this.#inline(c));
    this.#bareTextCount += bare.length;
    // 小图案另外记数：一张热力图几百个小格子，不能把字的名额占光
    const clear = !counted && free && !floating && !ctx.front && !front && !ctx.inInput;
    if (bare.length === 0 && clear && !isOverlay && this.#markCount < MAX_MARKS) {
      if (wordlessMark(el, tag, r, style, boxed)) bare = [wholeBox(r)];
      else if (small && el.childElementCount === 0 && !boxed) bare = drawnMarks(el, r);
      this.#markCount += bare.length;
    }
    if (!floating && !ctx.front && !front && !ctx.keep) bare.push(...playerBar(el, tag, r));

    let entity: Entity | null = null;
    if (avoid !== null || floating || corner !== null || (isPlatformCandidate && !duplicate) || front || peekable || sticky || bare.length > 0) {
      entity = this.#ensureEntity(el, r, ctx.scroller, fixed, sticky, ctx.sticky);
      entity.ledgeOnly = false;
      const was = entity.avoid;
      entity.avoid = floating || corner !== null ? 'floatingWidget' : avoid;
      entity.avoidCorner = corner;
      if (entity.avoid === 'keepClear' && was !== 'keepClear') this.#w.forgetInside(el);
      entity.platform = isPlatformCandidate && !duplicate ? this.#platformInfo(el, style, face, r, boxed ? drawnEdges(face, ctx.under, r, visible) : null, asked && !boxed && !BLOCK_PLATFORM_TAGS.has(tag), sensitive || noFx || ctx.inInput, vp, drawn) : null;
      // 总盖在宠物前面的条（页头、标签栏、Cookie 条）里的按钮：宠物画在条的后面，站到按钮上沿下半身就被条切掉了
      if (ctx.front && entity.platform) entity.platform = { ...entity.platform, perch: 'never', climbable: false };
      entity.edgesStale = true;
      entity.bareText = bare.length > 0 ? bare : null;
      entity.bareLoose = loose;
      entity.chart = charted;
      entity.occluder = front || peekable ? { zOrder: this.#zOrder(style, fixed), alwaysFront: front, borderRadius: borderRadius(style, r.width, r.height) } : null;
    }

    // 人看得见上沿、宠物自己却不会去站的（PageSnapshot.ledges）：访客亲手放上去才站。已经当台面的、总盖在宠物前面的条里的
    // （身子会被条切掉）、敏感区、别人点名不让站的都不记。输入框是空着让人填的，敏不敏感都只给个位置，里面写了什么从来不读
    const kind = ownAvoid === 'keepClear' || el.hasAttribute('data-pawge-sensitive') ? inputReasonOf(el) : ownAvoid;
    const field = kind === 'input' || kind === 'sensitiveInput';
    const barred = ((sensitive || ctx.inInput) && !field) || curtain || corner !== null || isRoot(el) || el.getAttribute('data-pawge-perch') === 'never';
    // 照片底下铺着什么颜色说不准，有框也可能看不出边：台面那一份核对不出上沿时还用得着这一份
    const sure = isPlatformCandidate && !duplicate && boxed && tag !== 'IMG' && !face.backgroundImage.includes('url(');
    const turn = turnedBy(style, ctx.turn);
    this.#keepLedge(el, r, ctx, fixed, entity, barred || ctx.front ? null : this.#ledgeOf(el, tag, style, face, r, ctx, vp, { field, boxed, inline, fixed, turn, sure }));

    let foot = false;
    if (free && !floating && !fixed && !sticky && ctx.sticky === null && !front && !ctx.front && !isOverlay && !ctx.inInput && !inline && tag !== 'BODY' && el.getAttribute('data-pawge-perch') !== 'never') {
      const large = (boxed || tag === 'IMG' || tag === 'VIDEO') && r.width >= vp.width * FOOT_MIN_WIDTH_RATIO && r.height >= FOOT_MIN_HEIGHT_PX;
      if (large || (r.width >= MIN_RULE_WIDTH && r.height >= MIN_PLATFORM_HEIGHT && underlined(style, ctx.under, r))) {
        this.#footEntity(el, style, r, ctx.scroller);
        foot = true;
      }
    }
    // 页头那样的条的下沿也是：钉在窗口顶上的、吸顶的（连同套在里面画线的那一层），和不够高、当不了大版块的通栏条
    const bar = !foot && (avoid === null || avoid === 'keepClear') && !floating && !barred && !inline && !REPLACED.has(tag) && this.#bar(r, vp, fixed ? r.top < BAR_HEADROOM_PX : sticky || ctx.sticky !== null, fixed, front);
    if (bar && drawnEdges(style, ctx.under, r, VISIBLE_LEDGE).bottom) this.#footLedge(el, style, r, ctx, fixed, sticky ? entity : ctx.sticky);
    else if (!foot) this.#dropLedge(this.#w.feet.get(el));

    const childCtx: Ctx = {
      scroller,
      fixed,
      sensitive,
      noFx,
      inInput: ctx.inInput || field || avoid === 'sensitiveInput',
      sticky: sticky && entity ? entity : ctx.sticky,
      platformTop: entity?.platform ? { y: r.top, x0: r.left, x1: r.right } : ctx.platformTop,
      // 上面已经整个量过的不再放宽
      inText: counted || (bare.length > 0 && !loose) || (entity?.platform?.ink ?? null) !== null ? true : bare.length > 0 ? 'inline' : ctx.inText === 'inline' && inline ? true : false,
      front: ctx.front || front,
      keep: inside.keep,
      under: isRoot(el) ? ctx.under : underneath(face, ctx.under),
      turn,
    };
    if (tag === 'SVG' || tag === 'VIDEO' || tag === 'AUDIO' || tag === 'CANVAS' || tag === 'IFRAME' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    this.#pushChildren(el, childCtx);
  }

  /**
   * 这样东西的上沿访客看不看得见、大小够不够放一只宠物；够就记下（看不看得见进了画面再逐点核对，EdgeProbe.ledge）。
   * 自己画了框的：输入框、迷你按钮、小标签、很浅的卡片、角上的提示，矮的是一道线（进度条）；
   * 没画框、画的东西就占满整个框的：照片、视频、嵌进来的页面，浏览器自己画的进度条、音频条。
   * 这里不限个数（一轮量多少个元素另有上限）：页面一直在变时同一批按钮会反复重扫，按个数发名额早晚发完，
   * 站着宠物的那个也跟着没了。给多少处由快照决定（MAX_LEDGES）
   */
  #ledgeOf(el: Element, tag: string, style: CSSStyleDeclaration, face: CSSStyleDeclaration, r: DOMRect, ctx: Ctx, vp: { readonly width: number; readonly height: number }, on: { readonly field: boolean; readonly boxed: boolean; readonly inline: boolean; readonly fixed: boolean; readonly turn: Turn | null; readonly sure: boolean }): LedgeLook | null {
    // 折了行的行内标签，外框的上沿有一截是空的
    const wrapped = (): boolean => on.inline && el.getClientRects().length > 1;
    // 字后面垫着一块画在伪元素上的底色：看得见的是那一块的上沿
    const label = !on.boxed && !on.field && r.width >= LEDGE_MIN_WIDTH && r.height >= LEDGE_MIN_HEIGHT && r.height <= LABEL_MAX_HEIGHT && style.position !== 'static' && hasOwnText(el, true) ? labelTop(el, style, r, on.turn, (e) => this.#style(e)) : null;
    if (label && !wrapped()) return { semantic: 'media', material: 'paper', materialSource: 'fallback', surfaceColor: over(background(this.#win.getComputedStyle(el, label.layer)), this.#pageBg), borderRadius: 0, boxed: true, line: label };
    // 音频条画成两头圆的，样式里读不出来
    const radius = tag === 'AUDIO' ? r.height / 2 : borderRadius(face, r.width, r.height);
    const lean = leaningTop(el, style, r, on.turn, ctx.turn, radius, (q) => this.#style(q));
    const line = lean === 'level' ? null : lean;
    // 台面那一份已经有整条上沿了；歪着的它只认得出最高的那一头
    if (on.sure && !line) return null;
    const native = selfDrawn(el);
    if (r.width < LEDGE_MIN_WIDTH || r.height < LEDGE_LINE_MIN_HEIGHT || r.width - 2 * arcInset(radius) < MIN_SEGMENT_PX) return null;
    const low = r.height < LEDGE_MIN_HEIGHT;
    // 大多数元素什么也没画，先看一眼，不必细算
    const draws = on.boxed || background(face)[3] > 0 || hasVisualBox(face);
    const boxed = native || (low ? r.width >= MIN_PLATFORM_WIDTH && draws && showsBox(face, ctx.under, r, VISIBLE_LINE) : on.boxed || (draws && showsBox(face, ctx.under, r, VISIBLE_LEDGE)));
    const embed = EMBEDS.has(tag);
    const media = embed || tag === 'VIDEO';
    if (!boxed) {
      if (low || !(media || tag === 'IMG')) return null;
      // 铺满窗口的画面是背景；钉在窗口上的透明框（聊天插件、同意弹窗）里面画没画东西读不到
      if (r.width >= vp.width * 0.95 && r.height >= vp.height * 0.9) return null;
      if (embed && (on.fixed || style.pointerEvents === 'none' || Math.min(r.width, r.height) < LEDGE_EMBED_MIN_PX)) return null;
    }
    if (on.field && r.width * r.height > vp.width * vp.height * LEDGE_EDITOR_MAX_AREA) return null;
    if (wrapped()) return null;
    const semantic = on.field || native ? 'control' : media ? 'media' : semanticOf(el, style, face !== style);
    const mat = materialOf(el, face, semantic);
    return { semantic, material: mat.material, materialSource: mat.source, surfaceColor: surfaceColorOf(el, (e) => (e === el ? face : this.#style(e)), this.#pageBg), borderRadius: radius, boxed, line };
  }

  /**
   * 记到元素自己那一份上；它什么也不是时只为这个登记一份。
   * 原来是台面、留白区，这一眼看不再是的：那些照旧留到整页看完再撤（Perception.#finishPass），这里只添上 ledge
   */
  #keepLedge(el: Element, r: DOMRect, ctx: Ctx, fixed: boolean, entity: Entity | null, ledge: LedgeLook | null): void {
    let e = entity ?? this.#w.byElement.get(el);
    // 正借去做动作：歪的是动作，不是它
    if (e && this.#w.leases.isFrozen(e.id)) {
      this.#w.leased(el);
      if (e.ledge) e.ledge.seenPass = this.#pass;
      return;
    }
    if (!ledge) {
      this.#dropLedge(e);
      return;
    }
    if (!e || (!entity && e.ledgeOnly)) {
      const fresh = !e;
      e = this.#ensureEntity(el, r, ctx.scroller, fixed, false, ctx.sticky);
      if (fresh) e.ledgeOnly = true;
    }
    this.#putLedge(e, ledge);
  }

  /** 认出来的样子换成这一眼的，核对过的边先照用（刚歪过去的照台面那一份的） */
  #putLedge(e: Entity, ledge: LedgeLook): void {
    const was = e.ledge;
    if (ledge.line === null) straighten(e);
    const known = was?.edges == null && ledge.line?.layer === null ? e.edges : null;
    e.ledge = {
      ...ledge,
      edges: was?.edges ?? known?.top ?? null,
      extent: known ? [0, known.width] : was?.extent ?? extentOf(ledge.line, e.layout),
      lids: was?.lids ?? [], stale: true, at: was?.at ?? 0, progress: was?.progress ?? newProgress(), seenPass: this.#pass,
    };
  }

  #dropLedge(e: Entity | undefined): void {
    if (!e) return;
    straighten(e);
    e.ledge = null;
  }

  /**
   * 页头那样的条：上沿贴着窗口、页面的顶，宠物在那儿站不直，能站的是底下那道边。`pinned`：钉在窗口顶上、吸顶的；
   * 其余的要通栏，或者离页面顶不到一只宠物高。够高的（FOOT_MIN_HEIGHT_PX）大版块台面那边已经看过了
   */
  #bar(r: DOMRect, vp: { readonly width: number; readonly height: number }, pinned: boolean, fixed: boolean, front: boolean): boolean {
    if (r.width < vp.width * FOOT_MIN_WIDTH_RATIO || r.height < MIN_PLATFORM_HEIGHT || (r.height >= FOOT_MIN_HEIGHT_PX && !front)) return false;
    return pinned || (!fixed && ((r.left <= 1 && r.right >= vp.width - 1) || r.top + this.#win.scrollY < BAR_HEADROOM_PX));
  }

  #pushChildren(el: Element, ctx: Ctx): void {
    // 逆序入栈，保证按文档顺序出栈（祖先先于后代，滚动容器先于其内容）
    const shadow = el.shadowRoot; // 只有 open 的 Shadow 可读；closed 的宿主整体视为不透明盒子
    if (shadow) this.#w.entered(shadow);
    if (shadow) for (let c = shadow.lastElementChild; c; c = c.previousElementSibling) this.#stack.push({ el: c, ctx });
    for (let c = el.lastElementChild; c; c = c.previousElementSibling) this.#stack.push({ el: c, ctx });
  }

  #ensureEntity(el: Element, r: DOMRect, scroller: Scroller | null, fixed: boolean, sticky: boolean, stickyHost: Entity | null): Entity {
    let e = this.#w.byElement.get(el);
    if (!e) {
      const id = this.#w.registrar.register(el);
      e = { id, foot: false, ref: new WeakRef(el), scrollParent: scroller, layout: { x: r.x, y: r.y, width: r.width, height: r.height }, fixed, sticky, platform: null, bareText: null, bareLoose: false, chart: false, occluder: null, avoid: null, ledge: null, ledgeOnly: false, avoidCorner: null, edges: null, edgesStale: true, edgesAt: 0, edgesProgress: newProgress(), bornAt: this.#now(), near: true, dirty: false, seenPass: this.#pass, stickyHost };
      this.#w.byElement.set(el, e);
      this.#w.entities.set(id, e);
      this.#w.observe(el);
    } else {
      if (e.scrollParent !== scroller) {
        e.scrollParent?.entities.delete(e);
        e.scrollParent = scroller;
      }
      const leased = this.#w.leases.isFrozen(e.id);
      if (leased) this.#w.leased(el);
      else {
        e.layout.x = r.x;
        e.layout.y = r.y;
        e.layout.width = r.width;
        e.layout.height = r.height;
      }
      e.fixed = fixed;
      e.sticky = sticky;
      e.stickyHost = stickyHost;
      e.seenPass = this.#pass;
      e.dirty = leased; // 没重新记：还回来再量
    }
    scroller?.entities.add(e);
    return e;
  }

  /** 下沿单独记一份；`host`：吸顶的条自己，条跟着窗口走多少、下沿跟着走多少 */
  #ensureFoot(el: Element, r: DOMRect, scroller: Scroller | null, fixed: boolean, host: Entity | null): Entity {
    let e = this.#w.feet.get(el);
    if (!e || e.scrollParent !== scroller) {
      if (e) e.scrollParent?.entities.delete(e);
      const id = `${this.#w.registrar.register(el)}${FOOT_SUFFIX}` as EntityId;
      e = { id, foot: true, ref: new WeakRef(el), scrollParent: scroller, layout: footOf(r), fixed, sticky: false, platform: null, bareText: null, bareLoose: false, chart: false, occluder: null, avoid: null, ledge: null, ledgeOnly: false, avoidCorner: null, edges: null, edgesStale: true, edgesAt: 0, edgesProgress: newProgress(), bornAt: this.#now(), near: true, dirty: false, seenPass: this.#pass, stickyHost: host };
      this.#w.feet.set(el, e);
      this.#w.observe(el);
    }
    e.fixed = fixed;
    e.stickyHost = host;
    this.#w.entities.set(e.id, e);
    Object.assign(e.layout, footOf(r));
    e.seenPass = this.#pass;
    e.dirty = false;
    scroller?.entities.add(e);
    return e;
  }

  /** 大版块、大图的下沿，和只在底下画了一道线的（表格行、列表行、标题），登记成单独一块台面；看不看得见由 edges.ts 核对 */
  #footEntity(el: Element, style: StyleView, r: DOMRect, scroller: Scroller | null): void {
    const e = this.#ensureFoot(el, r, scroller, false, null);
    e.ledge = null;
    e.ledgeOnly = false;
    e.edgesStale = true;
    e.platform = {
      semantic: 'media',
      material: 'ground',
      materialSource: 'inferred',
      surfaceColor: this.#pageBg,
      borderRadius: borderRadius(style, r.width, r.height),
      perch: 'normal',
      hostCue: null,
      domCapabilities: { canComposite: false, canClip: false, canLiftGlyph: false, liftRegion: null },
      climbable: false,
      boxed: true,
      drawn: { sides: false, bottom: false },
      ink: null,
      inner: null,
    };
  }

  /** 页头那样的条的下沿：宠物自己不去站，访客放上去才算 */
  #footLedge(el: Element, style: StyleView, r: DOMRect, ctx: Ctx, fixed: boolean, host: Entity | null): void {
    let e = this.#w.feet.get(el);
    if (!e || e.ledgeOnly) {
      e = this.#ensureFoot(el, r, ctx.scroller, fixed, host);
      e.ledgeOnly = true;
    }
    this.#putLedge(e, { semantic: 'media', material: 'ground', materialSource: 'inferred', surfaceColor: this.#pageBg, borderRadius: borderRadius(style, r.width, r.height), boxed: true, line: null });
  }

  #ensureScroller(el: Element, r: DOMRect, style: CSSStyleDeclaration, ctx: Ctx): Scroller {
    let s = this.#w.scrollerByElement.get(el);
    if (!s) {
      const id = this.#w.registrar.register(el);
      s = {
        id,
        ref: new WeakRef(el),
        parent: ctx.scroller,
        fixed: ctx.fixed || style.position === 'fixed',
        layout: { x: r.x, y: r.y, width: r.width, height: r.height },
        inset: { l: 0, t: 0, w: r.width, h: r.height },
        scrollLeft: el.scrollLeft,
        scrollTop: el.scrollTop,
        turn: UPRIGHT,
        turnFor: { width: NaN, height: NaN },
        clip: { x: r.x, y: r.y, width: r.width, height: r.height },
        scrollable: isScroller(style),
        scrolls: false,
        children: new Set(),
        entities: new Set(),
        scrollDirty: false,
      };
      ctx.scroller?.children.add(s);
      this.#w.scrollerByElement.set(el, s);
      this.#w.scrollers.set(id, s);
      this.#w.observe(el);
    }
    this.#measureScroller(s, el, r, turnedBy(style, ctx.turn));
    return s;
  }

  /** `turn` 不给的自己算，外框还是那么大的照上回的：要一层层问到最外面，上面展开一块、几百块一起往下挪时每帧都问就慢了 */
  #measureScroller(s: Scroller, el: Element, r: DOMRect, turn?: Turn | null): void {
    s.layout.x = r.x;
    s.layout.y = r.y;
    s.layout.width = r.width;
    s.layout.height = r.height;
    if (turn !== undefined || r.width !== s.turnFor.width || r.height !== s.turnFor.height) {
      // 正着的按量到的框算放大了多少（最准）；歪着的，量到的是它外面那个正的框，比它自己宽
      const [k, all] = [scaleOf(el, r), turn === undefined ? this.#turnOf(el) : turn];
      const now = (all && !upright(all) ? turnedAs(el, r, all) : null) ?? ([k, 0, 0, k] as const);
      if (now.some((v, i) => v !== s.turn[i])) s.turn = now;
      s.turnFor = { width: r.width, height: r.height };
    }
    s.inset = insideOf(el, r, s.turn);
    s.scrollLeft = el.scrollLeft;
    s.scrollTop = el.scrollTop;
    s.scrollDirty = false;
    recomputeClip(s);
  }

  #zOrder(style: StyleView, fixed: boolean): number {
    const z = Number.parseInt(style.zIndex, 10);
    return (Number.isFinite(z) ? z : 0) + (fixed ? 1 : 0);
  }

  /**
   * 没有可见外框、里面也量不出字的段落类元素占着的范围：
   * - 空的（等着填提示的状态行、占位的空段落）页面上什么也看不见：不登记，站上去就是站在透明的线上；
   * - 只装着别的块的列表项、引用：同样不登记，里面的卡片、图各自当台面；
   * - 字太多没逐个量的长段落、只靠伪元素画图标的按钮：整个框都算字，不站，身子让开。
   * 页面点名要用的（data-pawge-perch / material / cue）照元素框算
   */
  #unmeasured(el: Element, r: DOMRect, control: boolean): Ink | 'nothing' | null {
    if (el.hasAttribute('data-pawge-perch') || el.hasAttribute('data-pawge-material') || el.hasAttribute('data-pawge-cue')) return null;
    return control || hasOwnText(el, !BLOCK_HOLDERS.has(el.tagName.toUpperCase())) ? wholeBox(r) : 'nothing';
  }

  #platformInfo(el: Element, style: CSSStyleDeclaration, face: CSSStyleDeclaration, r: DOMRect, drawn: PlatformInfo['drawn'], named: boolean, restricted: boolean, vp: { readonly width: number; readonly height: number }, control: boolean): PlatformInfo | null {
    const boxed = drawn !== null;
    const semantic = control ? 'control' : semanticOf(el, style, face !== style);
    const mat = materialOf(el, face, semantic);
    const surface = surfaceColorOf(el, (e) => (e === el ? face : this.#style(e)), this.#pageBg);
    const radius = borderRadius(face, r.width, r.height);
    const perchAttr = el.getAttribute('data-pawge-perch');
    const wordy = (semantic === 'heading' || semantic === 'text' || semantic === 'code' || semantic === 'control') && INK_TAGS.has(el.tagName.toUpperCase()) && !boxed;
    const ink = wordy ? runsOf(el, r, (c) => this.#inline(c)) ?? inkOf(el, r) ?? this.#unmeasured(el, r, semantic === 'control') : null;
    if (ink === 'nothing') return null;
    return {
      semantic,
      material: mat.material,
      materialSource: mat.source,
      surfaceColor: surface,
      borderRadius: radius,
      perch: perchAttr === 'preferred' || perchAttr === 'never' ? perchAttr : named && ink === null ? 'never' : 'normal',
      hostCue: el.getAttribute('data-pawge-cue'),
      domCapabilities: domCapabilitiesOf(el, style, semantic, {
        area: r.width * r.height,
        viewportArea: vp.width * vp.height,
        restricted,
        styleOf: (e) => this.#style(e),
        highlightApi: this.#w.highlightApi,
        compositeAdd: this.#w.compositeAdd,
        solidBackground: surface[3] >= 250,
      }),
      // 看不见外框的文字块没有墙可爬；两侧看不看得见（只有一道横线的条目就没有）进了画面再核对
      // 胶囊形的条、圆形的两头是弧，没有一截直边可抓：爬上去身子悬在弧外面的空处
      climbable: ink === null && perchAttr !== 'never' && r.height >= 40 && r.width >= 48 && r.height - 2 * radius >= MIN_STRAIGHT_SIDE_PX,
      boxed,
      drawn,
      ink,
      inner: semantic === 'code' && ink === null ? inkOf(el, r) ?? outlineOf(el, r) : null,
    };
  }
}

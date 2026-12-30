/**
 * 隐私白名单模块（蓝图 9.1、11.3）：全仓库唯一允许读取宿主文字的地方。
 *
 * 读取的字符只用于在 Pawge 自己的画布上按原字体重画（文字租约的单字、整块复绘的文字行），
 * 只在内存中即时使用：不存储、不记录、不进入诊断、不外发。任何改动都需要代码审查。
 */
import type { Rect2D } from '@pawge/contracts';
import { GLYPH_SCAN_LIMIT } from './constants.js';

export interface GlyphLocation {
  /** 活动 Range（随宿主 DOM 变化而更新；折叠即视为失效） */
  readonly range: Range;
  /** 应用 text-transform 之后、屏幕上看到的那个字素 */
  readonly char: string;
  /** 字素所在文本节点的父元素（取排版样式用） */
  readonly parent: Element;
  readonly rect: DOMRect;
}

export interface TextRun {
  readonly text: string;
  readonly rect: DOMRect;
  readonly parent: Element;
}

const LIFTABLE = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;
/** 依赖字形连写或上下文变形的文字：单独画出一个字会与原文形状不同（蓝图 5.3） */
const COMPLEX_SCRIPT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Thai}\p{Script=Lao}\p{Script=Tibetan}\p{Script=Myanmar}\p{Script=Khmer}\p{Script=Mongolian}]/u;
/** 常见拉丁连字的组成对 */
const LIGATURE_PAIRS = new Set(['ff', 'fi', 'fl', 'fj', 'ft', 'ffi', 'ffl', 'st', 'ct', 'Th']);

export type GlyphPreference = 'start' | 'end' | 'nearPoint';

interface Grapheme {
  readonly node: Text;
  readonly start: number;
  readonly end: number;
  readonly segment: string;
  readonly prev: string;
  readonly next: string;
  readonly wordStart: boolean;
}

function textNodesOf(el: Element): Text[] {
  const doc = el.ownerDocument;
  const out: Text[] = [];
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let parent: Element | null = null;
  let folded = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (t.length === 0) continue;
    // 折起来的字（没展开的 <details>、content-visibility: hidden）谁也看不见，浏览器照样报得出行盒
    if (t.parentElement !== parent) {
      parent = t.parentElement;
      folded = isFolded(parent);
    }
    if (!folded) out.push(t);
  }
  return out;
}

/** 老一点的 Safari（17.4 之前）没有 checkVisibility：当作没折。`display: contents` 自己没有盒子，字照样看得见：看它外面那层 */
function isFolded(el: Element | null): boolean {
  let box = el;
  while (box && getComputedStyle(box).display === 'contents') box = box.parentElement;
  return typeof (box as Partial<Element> | null)?.checkVisibility === 'function' && box?.checkVisibility() === false;
}

let graphemeSegmenter: Intl.Segmenter | null = null;
let wordSegmenter: Intl.Segmenter | null = null;

function graphemesOf(node: Text): Grapheme[] {
  graphemeSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const data = node.data;
  const segs = [...graphemeSegmenter.segment(data)];
  const out: Grapheme[] = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (!s) continue;
    const prevSeg = segs[i - 1]?.segment ?? '';
    out.push({
      node,
      start: s.index,
      end: s.index + s.segment.length,
      segment: s.segment,
      prev: prevSeg,
      next: segs[i + 1]?.segment ?? '',
      wordStart: prevSeg === '' || !/[\p{L}\p{N}]/u.test(prevSeg),
    });
  }
  return out;
}

/** 字素在父元素排版样式下是否可以单独抠出 */
function liftable(g: Grapheme, style: CSSStyleDeclaration): boolean {
  if (!LIFTABLE.test(g.segment) || COMPLEX_SCRIPT.test(g.segment)) return false;
  if (style.fontVariantLigatures !== 'none' && (LIGATURE_PAIRS.has(g.prev + g.segment) || LIGATURE_PAIRS.has(g.segment + g.next))) return false;
  return true;
}

/** 文本所在父元素的排版是否允许抠字（蓝图 5.3 适用条件，签发时逐父元素复核） */
export function typographyAllowsLift(style: CSSStyleDeclaration): boolean {
  if (style.visibility !== 'visible' || style.writingMode !== 'horizontal-tb' || style.direction === 'rtl') return false;
  if (style.backgroundClip === 'text' || style.getPropertyValue('-webkit-background-clip') === 'text') return false;
  const stroke = style.getPropertyValue('-webkit-text-stroke-width');
  if (stroke !== '' && parseFloat(stroke) > 0) return false;
  return true;
}

export function applyTextTransform(text: string, transform: string, wordStart: boolean): string {
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  if (transform === 'capitalize' && wordStart) return text.toUpperCase();
  return text;
}

function rectOf(range: Range, g: Grapheme): DOMRect | null {
  range.setStart(g.node, g.start);
  range.setEnd(g.node, g.end);
  const rects = range.getClientRects();
  const r = rects[0];
  if (!r || r.width < 1 || r.height < 1 || rects.length > 1) return null;
  return r;
}

/**
 * 定位一个可抠的字素（蓝图 5.3 第 1 步）。
 * @param visible 只接受与该矩形相交的字（通常是视口）
 */
export function locateGlyph(el: Element, prefer: GlyphPreference, point: { readonly x: number; readonly y: number } | null, visible: DOMRectReadOnly): GlyphLocation | null {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view) return null;
  const nodes = textNodesOf(el);
  if (prefer === 'end') nodes.reverse();
  const probe = doc.createRange();
  const styles = new Map<Element, CSSStyleDeclaration | null>();
  const styleFor = (parent: Element): CSSStyleDeclaration | null => {
    let s = styles.get(parent);
    if (s === undefined) {
      const cs = view.getComputedStyle(parent);
      s = typographyAllowsLift(cs) ? cs : null;
      styles.set(parent, s);
    }
    return s;
  };
  let best: { g: Grapheme; rect: DOMRect; parent: Element; style: CSSStyleDeclaration; d: number } | null = null;
  let measured = 0;
  for (const node of nodes) {
    const parent = node.parentElement;
    if (!parent) continue;
    const style = styleFor(parent);
    if (!style) continue;
    if (prefer === 'nearPoint' && point) {
      // 先测整段文本节点，离得比当前最佳还远的整段跳过
      probe.selectNodeContents(node);
      const whole = probe.getBoundingClientRect();
      if (best && distanceToRect(point, whole) > best.d) continue;
    }
    const gs = graphemesOf(node);
    if (prefer === 'end') gs.reverse();
    for (const g of gs) {
      if (measured >= GLYPH_SCAN_LIMIT) break;
      if (!liftable(g, style)) continue;
      measured++;
      const rect = rectOf(probe, g);
      if (!rect || !intersects(rect, visible)) continue;
      if (prefer !== 'nearPoint' || !point) {
        best = { g, rect, parent, style, d: 0 };
        break;
      }
      const d = distanceToRect(point, rect);
      if (!best || d < best.d) best = { g, rect, parent, style, d };
    }
    if (measured >= GLYPH_SCAN_LIMIT || (best && (prefer !== 'nearPoint' || !point))) break;
  }
  if (!best) return null;
  const range = doc.createRange();
  range.setStart(best.g.node, best.g.start);
  range.setEnd(best.g.node, best.g.end);
  return { range, char: applyTextTransform(best.g.segment, best.style.textTransform, best.g.wordStart), parent: best.parent, rect: best.rect };
}

/**
 * 整块复绘用的文字行（蓝图 5.3 整块代理第 1 种）：按行切成若干段，各自带屏幕矩形与父元素。
 * 只服务于在 Pawge 画布上原样重画，不做任何别的用途。within：只要和这一块相交的（整块很长、只看得见一截）。
 */
export function readTextRuns(el: Element, within?: DOMRectReadOnly): TextRun[] {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view) return [];
  wordSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' });
  graphemeSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const probe = doc.createRange();
  const runs: TextRun[] = [];
  for (const node of textNodesOf(el)) {
    const parent = node.parentElement;
    if (!parent) continue;
    const style = view.getComputedStyle(parent);
    if (style.visibility !== 'visible') continue;
    if (within) {
      probe.selectNodeContents(node);
      if (!intersects(probe.getBoundingClientRect(), within)) continue;
    }
    const data = node.data;
    // 代码里连着的几个空格是对齐用的，照样画出来；制表符有多宽画布上说不准，在那儿断开
    const spaced = style.whiteSpace.startsWith('pre') && style.whiteSpace !== 'pre-line' || style.whiteSpace === 'break-spaces';
    let cur: { text: string; left: number; top: number; right: number; bottom: number } | null = null;
    const flush = (): void => {
      if (cur && cur.text.trim() !== '') runs.push({ text: (spaced ? cur.text.replace(/[\r\n]+/g, '') : cur.text.replace(/\s+/g, ' ')).trimEnd(), rect: new DOMRect(cur.left, cur.top, cur.right - cur.left, cur.bottom - cur.top), parent });
      cur = null;
    };
    const add = (shown: string, r: DOMRect | undefined): void => {
      if (!r || r.height < 1) return;
      if (spaced && shown.includes('\t')) {
        flush();
        return;
      }
      if (within && (r.bottom <= within.top || r.top >= within.bottom)) return;
      // 上沿对齐可高矮差很多的（放大的首字母和它后面的字）不是一段
      if (cur && Math.abs(r.top - cur.top) <= 1 && Math.abs(r.bottom - cur.bottom) <= r.height / 4) {
        cur.text += shown;
        // 末尾的空白不画，也不算宽；夹着从右往左的字时，后一个词可能排在左边
        if (shown.trim() !== '') [cur.left, cur.right] = [Math.min(cur.left, r.left), Math.max(cur.right, r.right)];
        cur.bottom = Math.max(cur.bottom, r.bottom);
      } else {
        flush();
        // 换行处的空白不作为新行的开头
        if (shown.trim() === '') return;
        cur = { text: shown, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      }
    };
    for (const seg of wordSegmenter.segment(data)) {
      probe.setStart(node, seg.index);
      probe.setEnd(node, seg.index + seg.segment.length);
      const rects = probe.getClientRects();
      const text = applyTextTransform(seg.segment, style.textTransform === 'capitalize' ? 'none' : style.textTransform, false);
      const shown = style.textTransform === 'capitalize' && seg.isWordLike === true ? text.charAt(0).toUpperCase() + text.slice(1) : text;
      // 一个词折成两行（中文哪儿都能折）、首字母由样式放大了：框不止一个，一个字一个字地量
      if (rects.length > 1 && shown.trim() !== '' && shown.length === seg.segment.length) {
        for (const g of graphemeSegmenter.segment(shown)) {
          probe.setStart(node, seg.index + g.index);
          probe.setEnd(node, seg.index + g.index + g.segment.length);
          add(g.segment, probe.getClientRects()[0]);
        }
      } else add(shown, rects[0]);
    }
    flush();
  }
  return runs;
}

function intersects(a: DOMRectReadOnly, b: DOMRectReadOnly): boolean {
  return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
}

function distanceToRect(p: { readonly x: number; readonly y: number }, r: DOMRectReadOnly): number {
  const dx = p.x < r.left ? r.left - p.x : p.x > r.right ? p.x - r.right : 0;
  const dy = p.y < r.top ? r.top - p.y : p.y > r.bottom ? p.y - r.bottom : 0;
  return Math.hypot(dx, dy);
}

interface ClipWindow {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** 某个元素里的东西透过一层层滚动区、裁切框还看得见的那一块（视口坐标）。同一次量里按元素缓存 */
function clipWindows(doc: Document): (el: Element | null) => ClipWindow {
  const all: ClipWindow = { x0: -Infinity, x1: Infinity, y0: -Infinity, y1: Infinity };
  const view = doc.defaultView;
  const known = new Map<Element, ClipWindow>();
  const of = (el: Element | null): ClipWindow => {
    if (!el || !view || el === doc.documentElement || el === doc.body) return all;
    const had = known.get(el);
    if (had) return had;
    const outer = of(el.parentElement);
    const st = view.getComputedStyle(el);
    const [cx, cy] = [st.overflowX !== 'visible', st.overflowY !== 'visible'];
    let win = outer;
    if ((cx || cy) && st.display !== 'inline' && st.display !== 'contents') {
      const r = el.getBoundingClientRect();
      win = { x0: cx ? Math.max(outer.x0, r.left) : outer.x0, x1: cx ? Math.min(outer.x1, r.right) : outer.x1, y0: cy ? Math.max(outer.y0, r.top) : outer.y0, y1: cy ? Math.min(outer.y1, r.bottom) : outer.y1 };
    }
    known.set(el, win);
    return win;
  };
  return of;
}

/** 同一高度的两段字横向隔开超过这么多倍行高，就是两栏里的两行 */
const LINE_GAP_EM = 1.5;

/** 窗口上面、下面的行各最多记这么多：盖章要知道后面还有没有字，再多就只是白量 */
const LINES_OFFSCREEN = 64;

/**
 * 元素里文字的逐行外框（视口坐标，从上到下）：把每个文本节点的行盒按行合并（竖向重叠过半算同一行）。
 * 只读几何，不读文字；看不见的文本节点（零宽、被隐藏）没有行盒，折起来的在 textNodesOf 里就去掉了。
 * 窗口里看得见的行一行不落（很长的代码块滚到中间，要的就是那几行），上面、下面各最多再记 LINES_OFFSCREEN 行。
 */
export function textLineRects(el: Element): Rect2D[] {
  const range = el.ownerDocument.createRange();
  const windowHeight = el.ownerDocument.defaultView?.innerHeight ?? 0;
  const offscreen = { above: 0, below: 0 };
  const windowOf = clipWindows(el.ownerDocument);
  const lines: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
  for (const node of textNodesOf(el)) {
    if (node.data.trim().length === 0) continue;
    // 代码块角上的复制按钮：它的字不是一行正文，不去划线、也不拿放大镜照
    const label = node.parentElement?.closest('button, [role="button"]');
    if (label && label !== el && el.contains(label)) continue;
    range.selectNodeContents(node);
    const seen = windowOf(node.parentElement);
    for (const r of range.getClientRects()) {
      if (r.width < 1 || r.height < 1) continue;
      // 滚动区里滚到框外去的行看不见：不算（露出多半行高、露着一截的照算）
      if (Math.min(r.bottom, seen.y1) - Math.max(r.top, seen.y0) < r.height * 0.6) continue;
      // 横着滚的代码块里比框宽的行：只算看得见的那一截，滚到框外去的两头不算
      const [x0, x1] = [Math.max(r.left, seen.x0), Math.min(r.right, seen.x1)];
      if (x1 - x0 < 1) continue;
      const side = r.bottom <= 0 ? 'above' : r.top >= windowHeight ? 'below' : null;
      if (side && offscreen[side] >= LINES_OFFSCREEN) continue;
      // 同一行：竖向大半重叠，且横向挨着（两栏、两张卡片里同一高度的字是两行，不连成一条跨过中间空白的线）。多半就是刚记的那一行，从后往前找
      let line: (typeof lines)[number] | undefined;
      for (let i = lines.length - 1; i >= 0 && !line; i--) {
        const l = lines[i];
        const h = l ? Math.min(l.y1 - l.y0, r.height) : 0;
        if (l && Math.min(l.y1, r.bottom) - Math.max(l.y0, r.top) > h * 0.5 && Math.max(l.x0 - x1, x0 - l.x1) <= h * LINE_GAP_EM) line = l;
      }
      if (line) {
        line.x0 = Math.min(line.x0, x0);
        line.x1 = Math.max(line.x1, x1);
        line.y0 = Math.min(line.y0, r.top);
        line.y1 = Math.max(line.y1, r.bottom);
      } else {
        if (side) offscreen[side]++;
        lines.push({ x0, x1, y0: r.top, y1: r.bottom });
      }
    }
  }
  return lines.sort((a, b) => a.y0 - b.y0).map((l) => ({ x: l.x0, y: l.y0, width: l.x1 - l.x0, height: l.y1 - l.y0 }));
}

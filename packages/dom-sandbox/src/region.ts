/**
 * T2 整块租约（蓝图 5.3 整块代理、5.4 RegionLease）：原元素在同一租约内以 WAAPI opacity:0 隐形留位（零回流），
 * 代理体二选一：画布复绘（paint，零 DOM）或样式内联克隆（clone，放入舞台 Shadow 的代理层）。
 */
import type { EntityId, Rect2D, RegionClip, RegionLease } from '@pawge/contracts';
import { CLONE_MAX_NODES, PAINT_MAX_DESCENDANTS, REGION_MAX_AREA } from './constants.js';
import { isForbiddenTarget } from './forbidden.js';
import { glassUnder, type Glass } from './glass.js';
import { readTextRuns, type TextRun } from './glyph-read.js';
import { scaleOf, transformScaleOf, typographyOf, zoomOf, type Typography } from './glyph.js';
import { LeaseBase, cancelOwn, toRect2D, type LeaseHost } from './lease-base.js';

const FORBIDDEN_CLONE_TAGS = new Set(['VIDEO', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'OPTION', 'FORM', 'AUDIO', 'DIALOG', 'SLOT', 'FRAME', 'FRAMESET', 'PORTAL']);
const STRIP_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT', 'META', 'BASE', 'SOURCE', 'TRACK']);
/** 简单盒的后代只允许文字级行内元素 */
/** Pictures: the canvas repaint draws boxes and text only, so a picture repainted would leave the hidden original's place empty */
const PICTURE_TAGS = new Set(['IMG', 'SVG', 'PICTURE']);
const PAINT_INLINE_TAGS = new Set(['SPAN', 'B', 'I', 'EM', 'STRONG', 'SMALL', 'SUP', 'SUB', 'BR', 'MARK', 'CODE', 'ABBR', 'S', 'U', 'Q', 'TIME', 'DATA', 'KBD', 'VAR', 'DEL', 'INS']);
/** 克隆体逐节点写回的视觉相关计算样式（克隆体位于 Shadow 层，页面 CSS 作用不到） */
const CLONE_PROPS = [
  'display', 'box-sizing', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
  'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
  'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
  'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius',
  'background-color', 'background-image', 'background-size', 'background-position', 'background-repeat', 'background-clip', 'background-origin',
  'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant-caps', 'font-stretch', 'font-feature-settings', 'font-variant-ligatures',
  'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-transform', 'text-indent', 'text-decoration-line', 'text-decoration-color', 'text-decoration-style', 'text-decoration-thickness', 'text-shadow',
  'white-space', 'word-break', 'overflow-wrap', 'text-overflow', 'vertical-align', 'direction', 'writing-mode',
  'overflow-x', 'overflow-y', 'opacity', 'box-shadow', 'filter', 'outline-style', 'outline-width', 'outline-color', 'outline-offset',
  'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'align-content', 'align-self', 'flex-grow', 'flex-shrink', 'flex-basis', 'order', 'row-gap', 'column-gap',
  'grid-template-columns', 'grid-template-rows', 'grid-column-start', 'grid-column-end', 'grid-row-start', 'grid-row-end', 'grid-auto-flow',
  'list-style-type', 'list-style-position', 'object-fit', 'object-position', 'aspect-ratio',
  'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin',
  'position', 'top', 'right', 'bottom', 'left', 'transform', 'transform-origin', 'z-index', 'visibility',
];

export type RegionStrategy = 'paint' | 'clone';

/** 签发时复核整块代理的策略（与感知层预检同规则；含 SVG 的简单盒改用克隆，因为画布复绘无法安全栅格化 SVG） */
export function regionStrategyOf(el: Element, viewportArea: number, view: Window & typeof globalThis): RegionStrategy | null {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1 || r.width * r.height > viewportArea * REGION_MAX_AREA) return null;
  const descendants = el.getElementsByTagName('*');
  if (descendants.length > CLONE_MAX_NODES - 1) return null;
  if (FORBIDDEN_CLONE_TAGS.has(el.tagName.toUpperCase()) || el.tagName.includes('-')) return null;
  let simple = descendants.length <= PAINT_MAX_DESCENDANTS && !PICTURE_TAGS.has(el.tagName.toUpperCase());
  for (const d of descendants) {
    const tag = d.tagName.toUpperCase();
    if (FORBIDDEN_CLONE_TAGS.has(tag) || tag.includes('-')) return null;
    if ((d as HTMLElement).shadowRoot) return null;
    if (tag === 'USE') {
      const href = d.getAttribute('href') ?? d.getAttribute('xlink:href') ?? '';
      if (!href.startsWith('#')) return null;
    }
    if (simple && !PAINT_INLINE_TAGS.has(tag)) simple = false;
  }
  if (simple) {
    const cs = view.getComputedStyle(el);
    // 竖排、从右往左的字，画布上一段段重画会错位：让浏览器自己排
    if (horizontal(cs) && (cs.backgroundImage === 'none' || /^linear-gradient\(/.test(cs.backgroundImage))) return 'paint';
  }
  return 'clone';
}

const horizontal = (cs: CSSStyleDeclaration): boolean => cs.writingMode === 'horizontal-tb' && cs.direction !== 'rtl';

/** 放大镜照不着的：按钮、输入框里的字不是给人读的 */
const CONTROLS = 'button, input, select, textarea, option, [role="button"], [contenteditable]';

/**
 * 整块搬不动（带复制按钮、着了色的长代码、太大的一篇字），原物又不用藏起来（keepOrigin）：看得见的字照样能放大重画一份，
 * 按钮和插图的地方空着
 */
export function readableRegion(el: Element, view: Window & typeof globalThis): boolean {
  if (FORBIDDEN_CLONE_TAGS.has(el.tagName.toUpperCase()) || el.tagName.includes('-') || el.matches(CONTROLS)) return false;
  return horizontal(view.getComputedStyle(el));
}

// —— 画布复绘 ——

interface PaintBox {
  readonly width: number;
  readonly height: number;
  readonly radius: readonly [number, number, number, number];
  readonly background: string;
  readonly gradient: { readonly angleRad: number; readonly stops: ReadonlyArray<readonly [number, string]> } | null;
  readonly border: { readonly widths: readonly [number, number, number, number]; readonly colors: readonly [string, string, string, string] } | null;
  readonly shadow: { readonly x: number; readonly y: number; readonly blur: number; readonly color: string } | null;
  readonly opacity: number;
  /** 垫在字底下、里面那些元素自己的底色（行内代码、标黄的几个字） */
  readonly patches: ReadonlyArray<{ readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly color: string; readonly pane: Pane | null }>;
  readonly runs: ReadonlyArray<{ readonly text: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly typo: Typography; readonly decoration: string; readonly pane: Pane | null }>;
}

/** 块里（或者就是它自己）裁住内容的一个框：里面的东西出了框就看不见，框里滚动了跟着挪 */
interface Pane {
  readonly el: Element;
  readonly outer: Pane | null;
  /** 框（相对这一块的左上角），没有裁的那个方向给得很大 */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** 量的时候已经滚了多少 */
  readonly left: number;
  readonly top: number;
  readonly zoom: number;
}

/** 块里自己又滚了这么远（px）：量的时候备下的字快用完了 */
const farPanned = (pane: Pane): boolean => {
  const { x, y } = panned(pane);
  return Math.max(Math.abs(x), Math.abs(y)) > READ_AHEAD_PX / 2;
};

const CLIPS = /auto|scroll|hidden|clip/;
const UNCLIPPED_PX = 1e6;

/** 元素里（含 el）每一处内容都落在哪个框里 */
function panesIn(el: Element, view: Window & typeof globalThis, scales: Map<Element, number>): (e: Element | null) => Pane | null {
  const origin = el.getBoundingClientRect();
  const known = new Map<Element, Pane | null>();
  const of = (e: Element | null): Pane | null => {
    if (!e || !el.contains(e)) return null;
    let pane = known.get(e);
    if (pane !== undefined) return pane;
    pane = of(e === el ? null : e.parentElement);
    const cs = view.getComputedStyle(e);
    const [clipX, clipY] = [CLIPS.test(cs.overflowX), CLIPS.test(cs.overflowY)];
    if ((clipX || clipY) && cs.display !== 'inline' && cs.display !== 'contents') {
      const r = e.getBoundingClientRect();
      const zoom = scaleOf(e, view, scales);
      const n = (v: string): number => (parseFloat(v) || 0) * zoom;
      const [bl, bt] = [n(cs.borderLeftWidth), n(cs.borderTopWidth)];
      pane = {
        el: e,
        outer: pane,
        x: clipX ? r.left - origin.left + bl : -UNCLIPPED_PX,
        y: clipY ? r.top - origin.top + bt : -UNCLIPPED_PX,
        w: clipX ? r.width - bl - n(cs.borderRightWidth) : UNCLIPPED_PX * 2,
        h: clipY ? r.height - bt - n(cs.borderBottomWidth) : UNCLIPPED_PX * 2,
        left: e.scrollLeft,
        top: e.scrollTop,
        zoom,
      };
    }
    known.set(e, pane);
    return pane;
  };
  return of;
}

/** 量过以后这个框里的东西一共又挪了多少（连外面几层的） */
function panned(pane: Pane | null): { readonly x: number; readonly y: number } {
  let [x, y] = [0, 0];
  for (let q = pane; q; q = q.outer) {
    x += (q.left - q.el.scrollLeft) * q.zoom;
    y += (q.top - q.el.scrollTop) * q.zoom;
  }
  return { x, y };
}

/** 拆分顶层逗号（括号内的逗号不拆） */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const SIDE_ANGLES: Record<string, number> = { 'to top': 0, 'to right': 90, 'to bottom': 180, 'to left': 270, 'to top right': 45, 'to right top': 45, 'to bottom right': 135, 'to right bottom': 135, 'to bottom left': 225, 'to left bottom': 225, 'to top left': 315, 'to left top': 315 };

export function parseLinearGradient(value: string): PaintBox['gradient'] {
  const m = /^linear-gradient\((.*)\)$/.exec(value.trim());
  if (!m?.[1]) return null;
  const parts = splitTop(m[1]);
  let angleDeg = 180;
  const first = parts[0] ?? '';
  if (/^-?[\d.]+(deg|turn|rad|grad)$/.test(first)) {
    const v = parseFloat(first);
    angleDeg = first.endsWith('turn') ? v * 360 : first.endsWith('rad') ? (v * 180) / Math.PI : first.endsWith('grad') ? v * 0.9 : v;
    parts.shift();
  } else if (first in SIDE_ANGLES) {
    angleDeg = SIDE_ANGLES[first] ?? 180;
    parts.shift();
  }
  const stops: Array<readonly [number, string]> = [];
  parts.forEach((p, i) => {
    const sm = /^(.*\))\s*(-?[\d.]+%)?$/.exec(p) ?? /^(\S+)\s*(-?[\d.]+%)?$/.exec(p);
    if (!sm?.[1]) return;
    const pos = sm[2] !== undefined ? parseFloat(sm[2]) / 100 : parts.length === 1 ? 0 : i / (parts.length - 1);
    stops.push([Math.max(0, Math.min(1, pos)), sm[1].trim()]);
  });
  if (stops.length < 2) return null;
  return { angleRad: (angleDeg * Math.PI) / 180, stops };
}

function parseShadow(value: string): PaintBox['shadow'] {
  if (value === 'none' || value === '') return null;
  const first = splitTop(value)[0] ?? '';
  if (/\binset\b/.test(first)) return null;
  const color = /(rgba?\([^)]*\)|#[0-9a-f]{3,8}|[a-z]+)/i.exec(first)?.[1] ?? 'rgba(0,0,0,0.3)';
  const nums = first.replace(/(rgba?\([^)]*\))/i, '').match(/-?[\d.]+px/g)?.map((v) => parseFloat(v)) ?? [];
  return { x: nums[0] ?? 0, y: nums[1] ?? 0, blur: nums[2] ?? 0, color };
}

/** 一段段字，和垫在它们底下的、里面那些元素自己的底色 */
function readInside(el: Element, runs: readonly TextRun[], view: Window & typeof globalThis): Pick<PaintBox, 'patches' | 'runs'> {
  const rect = el.getBoundingClientRect();
  const scales = new Map<Element, number>();
  const paneOf = panesIn(el, view, scales);
  const box = (r: DOMRect): { x: number; y: number; w: number; h: number } => ({ x: r.left - rect.left, y: r.top - rect.top, w: r.width, h: r.height });
  const seen = new Set<Element>([el]);
  const patches: Array<PaintBox['patches'][number]> = [];
  const patch = (e: Element | null): void => {
    if (!e || seen.has(e) || !el.contains(e)) return;
    seen.add(e);
    patch(e.parentElement); // 外面的先画
    const color = view.getComputedStyle(e).backgroundColor;
    // 折成几行的行内元素一行一块
    if (!isClear(color)) for (const r of e.getClientRects()) patches.push({ ...box(r), color, pane: paneOf(e.parentElement) });
  };
  return {
    runs: runs.map((run) => {
      patch(run.parent);
      const pcs = view.getComputedStyle(run.parent);
      return { text: run.text, ...box(run.rect), typo: typographyOf(pcs, scaleOf(run.parent, view, scales)), decoration: pcs.textDecorationLine, pane: paneOf(run.parent) };
    }),
    patches,
  };
}

function buildPaintBox(el: Element, view: Window & typeof globalThis): PaintBox {
  const cs = view.getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const zoom = scaleOf(el, view);
  const n = (v: string): number => (parseFloat(v) || 0) * zoom;
  const widths: [number, number, number, number] = [n(cs.borderTopWidth), n(cs.borderRightWidth), n(cs.borderBottomWidth), n(cs.borderLeftWidth)];
  return {
    width: rect.width,
    height: rect.height,
    radius: [n(cs.borderTopLeftRadius), n(cs.borderTopRightRadius), n(cs.borderBottomRightRadius), n(cs.borderBottomLeftRadius)],
    background: cs.backgroundColor,
    gradient: cs.backgroundImage !== 'none' ? parseLinearGradient(cs.backgroundImage) : null,
    border: widths.some((w) => w > 0) ? { widths, colors: [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor] } : null,
    shadow: parseShadow(cs.boxShadow),
    opacity: Number(cs.opacity) || 1,
    ...readInside(el, readTextRuns(el), view),
  };
}

const isClear = (color: string): boolean => /^rgba\(.*,\s*0\)$|^transparent$/.test(color);

/** 滚动时镜片跟着字走：窗口四周各多备这么远的字（px）。块里自己滚出去这么远就重读一遍 */
const READ_AHEAD_PX = 400;

/** 只有底色和看得见的字（readableRegion） */
function buildReadable(el: Element, view: Window & typeof globalThis): PaintBox {
  const near = new view.DOMRect(-READ_AHEAD_PX, -READ_AHEAD_PX, view.innerWidth + READ_AHEAD_PX * 2, view.innerHeight + READ_AHEAD_PX * 2);
  const cs = view.getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const gradient = cs.backgroundImage === 'none' ? null : parseLinearGradient(cs.backgroundImage);
  return {
    width: rect.width,
    height: rect.height,
    radius: [0, 0, 0, 0],
    background: cs.backgroundImage === 'none' || gradient ? cs.backgroundColor : 'transparent', // 底下是图：由镜片自己的玻璃垫
    gradient,
    border: null,
    shadow: null,
    opacity: 1,
    ...readInside(el, readTextRuns(el, near).filter((run) => run.parent.closest(CONTROLS) === null), view),
  };
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: readonly [number, number, number, number]): void {
  const lim = (v: number): number => Math.max(0, Math.min(v, w / 2, h / 2));
  const [tl, tr, br, bl] = [lim(r[0]), lim(r[1]), lim(r[2]), lim(r[3])];
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  ctx.arcTo(x + w, y, x + w, y + tr, tr);
  ctx.lineTo(x + w, y + h - br);
  ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
  ctx.lineTo(x + bl, y + h);
  ctx.arcTo(x, y + h, x, y + h - bl, bl);
  ctx.lineTo(x, y + tl);
  ctx.arcTo(x, y, x + tl, y, tl);
  ctx.closePath();
}

/** `seen`：只有落在这个圆里的看得见（元素自己的坐标），圆外面的字不用画 */
export function paintBox(ctx: CanvasRenderingContext2D, box: PaintBox, seen?: RegionClip): void {
  const { width: w, height: h } = box;
  ctx.globalAlpha *= box.opacity;
  roundRectPath(ctx, 0, 0, w, h, box.radius);
  if (box.shadow) {
    ctx.save();
    ctx.shadowOffsetX = box.shadow.x;
    ctx.shadowOffsetY = box.shadow.y;
    ctx.shadowBlur = box.shadow.blur;
    ctx.shadowColor = box.shadow.color;
    ctx.fillStyle = box.background === 'rgba(0, 0, 0, 0)' ? 'rgba(0,0,0,0.001)' : box.background;
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = box.background;
  ctx.fill();
  if (box.gradient) {
    // CSS 渐变角：0deg 指向上方，顺时针；渐变线长度使角点恰好落在 0% 与 100%
    const a = box.gradient.angleRad;
    const len = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a));
    const dx = (Math.sin(a) * len) / 2;
    const dy = (-Math.cos(a) * len) / 2;
    const g = ctx.createLinearGradient(w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy);
    for (const [pos, color] of box.gradient.stops) {
      try {
        g.addColorStop(pos, color);
      } catch {
        // 无法解析的颜色跳过
      }
    }
    ctx.fillStyle = g;
    ctx.fill();
  }
  if (box.border) {
    const bw = Math.max(...box.border.widths);
    ctx.save();
    ctx.clip();
    ctx.lineWidth = bw * 2; // 一半在裁剪外，内侧恰为边框宽度
    ctx.strokeStyle = box.border.colors[0];
    ctx.stroke();
    ctx.restore();
  }
  const pans = new Map<Pane | null, { readonly x: number; readonly y: number }>([[null, { x: 0, y: 0 }]]);
  /** 挪到它这会儿滚到的地方、裁在它的框里；镜片里看不见的不画 */
  const inPane = (q: { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly pane: Pane | null }, draw: () => void): void => {
    let pan = pans.get(q.pane);
    if (!pan) pans.set(q.pane, (pan = panned(q.pane)));
    const [x, y] = [q.x + pan.x, q.y + pan.y];
    if (seen && (x > seen.x + seen.r || x + q.w < seen.x - seen.r || y > seen.y + seen.r || y + q.h < seen.y - seen.r)) return;
    ctx.save();
    for (let p = q.pane; p; p = p.outer) {
      const at = panned(p.outer);
      ctx.beginPath();
      ctx.rect(p.x + at.x, p.y + at.y, p.w, p.h);
      ctx.clip();
    }
    ctx.translate(pan.x, pan.y);
    draw();
    ctx.restore();
  };
  for (const q of box.patches) {
    inPane(q, () => {
      ctx.fillStyle = q.color;
      ctx.fillRect(q.x, q.y, q.w, q.h);
    });
  }
  for (const run of box.runs) inPane(run, () => {
    ctx.font = run.typo.font;
    ctx.fillStyle = run.typo.color;
    const spacing = ctx as CanvasRenderingContext2D & { letterSpacing?: string; wordSpacing?: string };
    if ('letterSpacing' in spacing && run.typo.letterSpacing !== 'normal') spacing.letterSpacing = run.typo.letterSpacing;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let m = ctx.measureText(run.text);
    // 样式把首字母放大了（::first-letter），父元素的字号里看不出来：行盒高出多少，字就大多少。光是高、不宽的不是放大，是后备字体把行撑高了
    const tall = run.h / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent);
    if (tall > 1.25 && run.w > m.width * 1.25) {
      ctx.font = run.typo.font.replace(/[\d.]+px/, `${String(run.typo.fontSizePx * tall)}px`);
      m = ctx.measureText(run.text);
    }
    // 两端对齐的一行比字自己排出来的宽：差的那点照样分到空格里（没有空格的分到字和字之间），不然越往后越对不上原来的位置
    const spare = run.w - m.width;
    const [gaps, chars] = [run.text.split(' ').length - 1, Array.from(run.text).length - 1];
    if (Math.abs(spare) > 1 && gaps > 0 && 'wordSpacing' in spacing) spacing.wordSpacing = `${String(spare / gaps)}px`;
    else if (Math.abs(spare) > 1 && chars > 0 && 'letterSpacing' in spacing) spacing.letterSpacing = `${String((parseFloat(run.typo.letterSpacing) || 0) + spare / chars)}px`;
    const baseline = run.y + run.h / 2 + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2;
    ctx.fillText(run.text, run.x, baseline);
    if (run.decoration.includes('underline')) ctx.fillRect(run.x, baseline + 2, m.width, Math.max(1, run.typo.fontSizePx / 14));
  });
}

// —— 样式内联克隆 ——

const STRIP_ATTRS = /^(id|name|style|on.*|href|xlink:href|src|srcset|sizes|action|formaction|autofocus|tabindex|contenteditable|draggable|popover|popovertarget|slot|is|nonce|integrity|ping|download|target|accesskey|form|for)$/i;
const SVG_NS = 'http://www.w3.org/2000/svg';
/** SVG 里另外要抄的计算样式：站点常用 class 给渐变的色标、裁切框上色 */
const SVG_PROPS = ['stop-color', 'stop-opacity', 'fill-rule', 'clip-rule', 'clip-path', 'mask', 'marker-start', 'marker-mid', 'marker-end', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-miterlimit', 'paint-order'];
/** `<use>` 自己带的样子，里面的东西照着继承 */
const USE_PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'color', 'opacity', 'visibility', 'filter', 'clip-path', 'mask', 'transform', 'transform-origin'];
/** 用 href 套用别的渐变、花纹的，这个引用要留着（见 linkRefs） */
const TEMPLATED_TAGS = new Set(['linearGradient', 'radialGradient', 'pattern', 'filter', 'textPath']);

/** 脚本把图当 XML 读进来再插进页面，里面别的命名空间的元素（Inkscape 存的 rdf:RDF、sodipodi:namedview）没有 style */
const styleOf = (el: Element): CSSStyleDeclaration | undefined => (el as Partial<ElementCSSInlineStyle>).style;

const hrefOf = (el: Element): string => el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '';

function sanitizeAttrs(el: Element): void {
  const template = TEMPLATED_TAGS.has(el.tagName) ? hrefOf(el) : '';
  for (const a of [...el.attributes]) {
    if (a.name === 'src' && el.tagName === 'IMG') continue;
    if (STRIP_ATTRS.test(a.name)) el.removeAttribute(a.name);
  }
  if (template.startsWith('#')) el.setAttribute('href', template);
}

/** 树里叫这个名字的头一个：url(#id) 认的就是它，页面里重名的不少（同一套图标贴了两遍） */
function named(from: Element, id: string): Element | null {
  const root = from.getRootNode();
  return root instanceof Document || root instanceof ShadowRoot ? root.getElementById(id) : null;
}

/**
 * 抄一棵子树：去掉脚本、id、事件和链接，`<use>` 换成它引用的东西。
 * @param made 每个原元素抄成了哪个；给了它，计算样式也抄（不给的是 `<use>` 引用的，样子从用它的地方继承）
 */
function copyTree(src: Element, view: Window & typeof globalThis, made: Map<Element, Element> | null, depth = 0): Element {
  const copy = src.cloneNode(true) as Element;
  // 原元素与克隆体逐节点对齐（先对齐，再删减，删减不影响已取得的样式）
  const dstAll = [copy, ...copy.querySelectorAll('*')];
  const pairs: Array<readonly [Element, Element]> = [];
  [src, ...src.querySelectorAll('*')].forEach((s, i) => {
    const d = dstAll[i];
    if (d) pairs.push([s, d]);
  });
  for (const [s, d] of pairs) {
    sanitizeAttrs(d);
    if (!made) continue;
    made.set(s, d);
    const cs = view.getComputedStyle(s);
    const decl = styleOf(d);
    if (decl) for (const p of s.namespaceURI === SVG_NS ? [...CLONE_PROPS, ...SVG_PROPS] : CLONE_PROPS) decl.setProperty(p, cs.getPropertyValue(p));
    if (s.tagName === 'IMG') {
      const img = s as HTMLImageElement;
      d.setAttribute('src', img.currentSrc || img.getAttribute('src') || '');
      d.setAttribute('loading', 'eager');
      d.setAttribute('alt', '');
    }
  }
  for (const [s, d] of pairs) {
    if (STRIP_TAGS.has(d.tagName.toUpperCase())) d.remove();
    else if (d.tagName.toLowerCase() === 'use') inlineUse(s, d, view, depth);
  }
  return copy;
}

/** `<use>` 套着 `<use>` 最多跟几层 */
const USE_DEPTH = 4;

/** 把 <use href="#id"> 换成被引用内容的副本（Shadow 中无法跨树解析 #id） */
function inlineUse(src: Element, copy: Element, view: Window & typeof globalThis, depth: number): void {
  const href = hrefOf(src);
  const ref = href.startsWith('#') && depth < USE_DEPTH ? named(src, href.slice(1)) : null;
  if (!ref) {
    copy.remove();
    return;
  }
  const doc = copy.ownerDocument;
  const symbol = ref.tagName.toLowerCase() === 'symbol';
  const body = copyTree(ref, view, null, depth + 1);
  const moved = src.hasAttribute('x') || src.hasAttribute('y') ? `translate(${src.getAttribute('x') ?? '0'} ${src.getAttribute('y') ?? '0'})` : '';
  if (copy.parentElement?.tagName === 'clipPath' && !symbol) {
    // 裁切框里只认图形，套一层 <g> 就不裁了
    const way = [src.getAttribute('transform'), moved, body.getAttribute('transform')].filter(Boolean).join(' ');
    if (way !== '') body.setAttribute('transform', way);
    copy.replaceWith(body);
    return;
  }
  const holder = doc.createElementNS(SVG_NS, symbol ? 'svg' : 'g');
  if (symbol) {
    for (const name of ['x', 'y', 'width', 'height']) {
      const v = src.getAttribute(name);
      if (v !== null) holder.setAttribute(name, v);
    }
    const vb = ref.getAttribute('viewBox');
    if (vb !== null) holder.setAttribute('viewBox', vb);
    holder.append(...body.childNodes);
  } else {
    if (moved !== '') holder.setAttribute('transform', moved);
    holder.append(body);
  }
  const look = doc.createElementNS(SVG_NS, 'g');
  // 照搬属性节点：`@click` 这样的名字 HTML 里写得出来，setAttribute 却不认、会抛错
  for (const a of [...copy.attributes]) if (!/^(x|y|width|height|style)$/.test(a.name)) look.setAttributeNode(a.cloneNode() as Attr);
  const style = styleOf(copy);
  for (const p of USE_PROPS) if (style && style.getPropertyValue(p) !== '') look.style.setProperty(p, style.getPropertyValue(p));
  look.append(holder);
  copy.replaceWith(look);
}

/** url(#id) 这样的引用；浏览器算出来的有时在前面带上整页的网址 */
const URL_REF = /url\(\s*["']?([^"'()]*)#([^"'()]+)["']?\s*\)/g;
let refSeq = 0;

/**
 * 渐变、遮罩、裁切框、滤镜是按 id 引用的，而克隆体不带原来的 id：被用到的那几个换一个页面里没有的新名字，引用一起改过来。
 * 引用的东西不在这一块里（整站共用的一张图标表）就一起抄来，放在 wrap 里不占地方的角落
 */
function linkRefs(el: Element, copy: Element, made: Map<Element, Element>, wrap: HTMLElement, view: Window & typeof globalThis): void {
  const doc = wrap.ownerDocument;
  const names = new Map<string, string | null>();
  const todo: Element[] = [copy];
  let shelf: SVGElement | null = null;
  const rename = (id: string): string | null => {
    const had = names.get(id);
    if (had !== undefined) return had;
    names.set(id, null); // 引用的东西不在了（或者自己引用自己）
    const ref = named(el, id);
    if (!ref) return null;
    let to = made.get(ref);
    if (!to || !wrap.contains(to)) {
      if (ref.namespaceURI !== SVG_NS || ref.contains(el) || ref.querySelector('foreignObject') || ref.getElementsByTagName('*').length > CLONE_MAX_NODES) return null;
      to = copyTree(ref, view, made);
      if (!shelf) {
        shelf = doc.createElementNS(SVG_NS, 'svg');
        for (const [p, v] of [['position', 'absolute'], ['width', '0'], ['height', '0']] as const) shelf.style.setProperty(p, v);
        wrap.append(shelf);
      }
      shelf.append(to);
      todo.push(to);
    }
    const name = `pawge-ref-${String(++refSeq)}`;
    to.id = name;
    names.set(id, name);
    return name;
  };
  const page = [view.location.href, doc.baseURI].map((u) => u.replace(/#.*/s, ''));
  const relink = (text: string): string =>
    text.replace(URL_REF, (all: string, url: string, id: string) => {
      const name = url === '' || page.includes(url) ? rename(id) : null;
      return name === null ? all : `url("#${name}")`;
    });
  for (const top of todo) {
    for (const e of [top, ...top.querySelectorAll('*')]) {
      for (const a of [...e.attributes]) {
        const text = e.getAttribute(a.name) ?? '';
        if (a.name === 'href' && TEMPLATED_TAGS.has(e.tagName)) {
          const name = rename(text.slice(1));
          if (name === null) e.removeAttribute(a.name);
          else a.value = `#${name}`;
        } else if (a.name !== 'style' && text.includes('url(')) a.value = relink(text);
      }
      const style = styleOf(e);
      if (style?.cssText.includes('url(') && style.cssText.includes('#')) style.cssText = relink(style.cssText);
    }
  }
}

/** 块里自己能滚动的元素，和克隆体里对应的那个 */
type ScrollPair = readonly [from: Element, to: Element];

/** 克隆体总是从头开始：原物滚到哪儿，它也滚到哪儿 */
function matchScroll(pairs: readonly ScrollPair[]): void {
  for (const [from, to] of pairs) {
    if (to.scrollLeft !== from.scrollLeft) to.scrollLeft = from.scrollLeft;
    if (to.scrollTop !== from.scrollTop) to.scrollTop = from.scrollTop;
  }
}

function buildClone(el: Element, rect: DOMRectReadOnly, view: Window & typeof globalThis, proxyHost: HTMLElement): { readonly wrap: HTMLElement; readonly scrolls: readonly ScrollPair[] } {
  const made = new Map<Element, Element>();
  const copy = copyTree(el, view, made);
  const root = copy as HTMLElement;
  root.style.setProperty('position', 'static');
  root.style.setProperty('margin', '0');
  root.style.setProperty('box-sizing', 'border-box');
  // 抄来的样式是缩放前的尺寸，放进没有缩放的舞台里要自己缩放到看见的那么大
  const zoom = zoomOf(el, view);
  if (zoom !== 1) root.style.setProperty('zoom', String(zoom));
  const scale = transformScaleOf(el, view);
  root.style.setProperty('transform', scale === 1 ? 'none' : `scale(${String(scale)})`);
  root.style.setProperty('transform-origin', '0 0');
  root.style.setProperty('width', `${String(rect.width / zoom / scale)}px`);
  root.style.setProperty('height', `${String(rect.height / zoom / scale)}px`);
  const wrap = proxyHost.ownerDocument.createElement('div');
  wrap.setAttribute('inert', '');
  wrap.setAttribute('aria-hidden', 'true');
  wrap.style.setProperty('position', 'absolute');
  wrap.style.setProperty('left', '0');
  wrap.style.setProperty('top', '0');
  wrap.style.setProperty('width', `${String(rect.width)}px`);
  wrap.style.setProperty('height', `${String(rect.height)}px`);
  wrap.style.setProperty('pointer-events', 'none');
  wrap.style.setProperty('transform-origin', '50% 50%');
  wrap.style.setProperty('transform', `translate(${String(rect.left)}px, ${String(rect.top)}px)`);
  wrap.append(copy);
  linkRefs(el, copy, made, wrap, view);
  proxyHost.append(wrap);
  const scrolls = [...made].filter(([s, d]) => wrap.contains(d) && (s.scrollWidth > s.clientWidth || s.scrollHeight > s.clientHeight) && CLIPS.test(d instanceof HTMLElement ? d.style.overflowX + d.style.overflowY : ''));
  matchScroll(scrolls);
  return { wrap, scrolls };
}

/** 垫的颜色伸到这一块外面多远（px）：比一只镜片的半径大就行 */
const GLASS_PAST_PX = 200;

/** 克隆体（和它外面）先垫上玻璃：盖得住底下原来的字 */
function backClone(wrap: HTMLElement, [base, ...tints]: Glass): void {
  const layers = [...tints.reverse(), base]; // 写在前面的画在上面
  wrap.style.setProperty('background-color', base);
  if (tints.length > 0) wrap.style.setProperty('background-image', tints.map((c) => `linear-gradient(${c}, ${c})`).join(', '));
  wrap.style.setProperty('box-shadow', layers.map((c) => `0 0 0 ${String(GLASS_PAST_PX)}px ${c}`).join(', '));
}

/** 里面那些字的颜色：挑玻璃用 */
function inksOf(el: Element, view: Window & typeof globalThis): string[] {
  return [el, ...el.getElementsByTagName('*')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && (n as CharacterData).length > 0)).map((e) => typographyOf(view.getComputedStyle(e)).color);
}

export class RegionLeaseImpl extends LeaseBase implements RegionLease {
  readonly tier = 'proxy' as const;
  readonly kind = 'region' as const;
  readonly strategy: RegionStrategy;
  readonly #keepOrigin: boolean;
  #hide: Animation | null = null;
  readonly #cancelFlag = { self: false };
  #box: PaintBox | null = null;
  #panes: readonly Pane[] = [];
  #clone: HTMLElement | null = null;
  #scrolls: readonly ScrollPair[] = [];
  #size = { w: 0, h: 0 };
  /** 原物照常显示时镜片里先垫的玻璃：不垫的话，放大的字和原来的字叠在一起 */
  #glass: Glass | null = null;
  /** 原物照常显示时它自己变了（换了字、变了大小、里面滚远了）：手里这一份下次用之前重做 */
  #stale = false;

  constructor(init: {
    readonly id: string;
    readonly targetId: EntityId;
    readonly slotId: string;
    readonly sessionId: number;
    readonly el: Element;
    readonly host: LeaseHost;
    readonly maxDurationMs: number;
    /** null：整块搬不动，只重画看得见的字（只在 keepOrigin 时，见 readableRegion） */
    readonly strategy: RegionStrategy | null;
    readonly keepOrigin?: boolean | undefined;
  }) {
    super(init);
    this.strategy = init.strategy ?? 'paint';
    this.#keepOrigin = init.keepOrigin === true;
    this.#make(init.strategy);
    if (!this.active) return;
    // 克隆体此刻就盖在原物上，可以马上藏；画在画布上的代理下一帧才有，藏早了中间空一帧，原物会闪一下
    if (this.#clone && !this.#keepOrigin) this.#hideOrigin();
    this.arm(init.maxDurationMs);
  }

  /** 原物没藏也没动：访客滚动、点别处都不碍着它，不用让位 */
  override get intact(): boolean {
    return this.#keepOrigin;
  }

  /** 照着原物此刻的样子做一份代理。网页里什么都可能有：做不出来就当场收走（要的人当作没拿到），不把错抛给正在演的技能和宿主页面 */
  #make(strategy: RegionStrategy | null): void {
    try {
      this.#copy(strategy);
    } catch (err) {
      this.host.fault(`region/${this.strategy}: ${err instanceof Error ? err.message : String(err)}`);
      this.revoke('host-mutation');
    }
  }

  #copy(strategy: RegionStrategy | null): void {
    const { el, host } = this;
    const { view } = host;
    const rect = el.getBoundingClientRect();
    this.#size = { w: rect.width, h: rect.height };
    if (strategy === 'clone') {
      const old = this.#clone;
      const made = buildClone(el, rect, view, host.proxyHost);
      this.#clone = made.wrap;
      this.#scrolls = made.scrolls;
      // 给 clip 之前什么都不露；重做的先待在原来那个的位置上
      if (this.#keepOrigin) made.wrap.style.setProperty('clip-path', old?.style.clipPath ?? 'circle(0px at 0px 0px)');
      if (old) made.wrap.style.setProperty('transform', old.style.transform);
      old?.remove();
    } else {
      this.#box = strategy === 'paint' ? buildPaintBox(el, view) : buildReadable(el, view);
      this.#panes = [...new Set(this.#box.runs.map((run) => run.pane))].filter((p) => p !== null);
    }
    if (!this.#keepOrigin) return;
    const { backgroundColor, backgroundImage } = view.getComputedStyle(el);
    const own = backgroundImage === 'none' ? backgroundColor : strategy === 'clone' || this.#box?.gradient ? 'opaque' : 'unknown';
    this.#glass = glassUnder(el, this.#box?.runs.map((run) => run.typo.color) ?? inksOf(el, view), own, host.proxyHost, view);
    if (this.#clone) backClone(this.#clone, this.#glass);
  }

  /** 原物照常显示的：换了字不用收走，重做一份就是；变得不许碰、抄不了了才收 */
  protected override changed(): void {
    if (!this.#keepOrigin) super.changed();
    else this.#stale = true;
  }

  #refresh(): void {
    if (!this.#stale) return;
    this.#stale = false;
    const { el, host } = this;
    const strategy = isForbiddenTarget(el) ? null : regionStrategyOf(el, host.viewportArea(), host.view);
    if (this.#clone ? strategy === null : isForbiddenTarget(el) || !readableRegion(el, host.view)) this.revoke('host-mutation');
    else this.#make(this.#clone ? 'clone' : strategy === 'paint' ? 'paint' : null);
  }

  /** 原物隐形留位：占位不变、零回流；属于本租约，不另占合成租约 */
  #hideOrigin(): void {
    const { view } = this.host;
    const effect = new view.KeyframeEffect(this.el, [{ opacity: '0' }, { opacity: '0' }], { duration: 0, fill: 'forwards' });
    const anim = new view.Animation(effect, this.el.ownerDocument.timeline);
    anim.id = this.animationId('hide');
    anim.oncancel = () => {
      if (!this.#cancelFlag.self) this.revoke('host-cancel');
    };
    anim.play();
    this.#hide = anim;
  }

  protected override check(): boolean {
    if (!this.#keepOrigin) {
      if (!this.#hide) this.#hideOrigin();
      return true;
    }
    // 变了大小（窗口变窄、展开了一段），里面的字换了地方；块里自己滚远了，备下的字快用完了
    const { width, height } = this.el.getBoundingClientRect();
    if (Math.abs(width - this.#size.w) > 1 || Math.abs(height - this.#size.h) > 1 || this.#panes.some(farPanned)) this.#stale = true;
    this.#refresh();
    return this.active;
  }

  getCurrentOriginRect(): Rect2D | null {
    return this.active ? toRect2D(this.el.getBoundingClientRect()) : null;
  }

  moveProxy(cx: number, cy: number, rotationRad: number, scale: number, ctx?: CanvasRenderingContext2D, clip?: RegionClip): void {
    if (!this.active) return;
    const { w, h } = this.#size;
    if (this.#clone) {
      matchScroll(this.#scrolls);
      const rot = rotationRad !== 0 ? ` rotate(${String(rotationRad)}rad)` : '';
      const sc = scale !== 1 ? ` scale(${String(scale)})` : '';
      this.#clone.style.setProperty('transform', `translate(${String(cx - w / 2)}px, ${String(cy - h / 2)}px)${rot}${sc}`);
      if (clip) {
        // 圆心换到克隆体自己的坐标里（变换以它的中心为原点；镜片不转，只按缩放折算）
        const s = scale > 0 ? scale : 1;
        const lx = w / 2 + (clip.x - cx) / s;
        const ly = h / 2 + (clip.y - cy) / s;
        this.#clone.style.setProperty('clip-path', `circle(${String(Math.max(0, clip.r / s))}px at ${String(lx)}px ${String(ly)}px)`);
      }
      return;
    }
    if (this.#box && ctx) {
      ctx.save();
      if (clip) {
        ctx.beginPath();
        ctx.arc(clip.x, clip.y, Math.max(0, clip.r), 0, Math.PI * 2);
        ctx.clip();
        for (const color of this.#glass ?? []) {
          ctx.fillStyle = color;
          ctx.fill();
        }
      }
      ctx.translate(cx, cy);
      if (rotationRad !== 0) ctx.rotate(rotationRad);
      if (scale !== 1) ctx.scale(scale, scale);
      ctx.translate(-w / 2, -h / 2);
      paintBox(ctx, this.#box, clip && rotationRad === 0 && scale > 0 ? { x: w / 2 + (clip.x - cx) / scale, y: h / 2 + (clip.y - cy) / scale, r: clip.r / scale } : undefined);
      ctx.restore();
    }
  }

  protected teardown(): void {
    cancelOwn(this.#hide, this.#cancelFlag);
    this.#hide = null;
    this.#clone?.remove();
    this.#clone = null;
  }
}

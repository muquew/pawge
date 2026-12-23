import { STAGE_HOST_TAG } from '@pawge/vocab';
import { borderRadius } from './classify.js';
import { colorDistance, over, parseColor, type RGBA } from './color.js';
import { cornerInset } from './model.js';

/**
 * 台面的边看不看得见。任何网站都有大量“有盒子、没有边”的元素：底色和周围一样的卡片和整段版块、`box-shadow` 全透明、
 * 四周透明的插图、被别的东西盖住的卡片。宠物站在它们的上沿上，看着就是站在透明的盒子上。
 *
 * 做法是按样式推算“紧挨着上沿的外面”和“紧挨着上沿的里面”各画着什么颜色，两边分得开才算有边：
 * - 扫描时先沿祖先粗算一遍（showsBox）：这个元素自己画没画出一个看得见的框；
 * - 进了画面再逐点核对（EdgeProbe）：那一点从上到下叠着哪些元素，盖住它的、紧挨着它的同色邻居都算进去。
 * 只读样式和几何，不读图片像素、不读文字
 */

/** 两边颜色差到这么多才算看得出一道边 */
const VISIBLE_DISTANCE = 3;
/** 代码框：里面是一行行等宽的字、四周留着空，底色浅一点（GitHub 那种 #f6f8fa）也看得出是个框 */
const VISIBLE_CODE = 2.5;
/** 细细一道线要比一大块底色差得多一些才看得见：白底上 1px 的 #f4f4f4 几乎没有，#eee 才算一道线 */
const VISIBLE_LINE = 5;
/** 照片上面叠一层半透明的色块：照片本身花，差得多一些才分得出 */
const VISIBLE_OVER_PICTURE = 6;
/** 一段上沿隔这么宽取一个点 */
const PROBE_EVERY_PX = 90;
const MIN_PROBES = 3;
const MAX_PROBES = 9;
/** 取点离边多远：外面贴着一点取（上面那块的下边线紧挨着它，也是一道看得见的边），里面在边线以内取 */
const OUTSIDE_GAP_PX = 1;
const INSIDE_GAP_PX = 1.5;
/** 侧边：在这几个高度上取点，多数看得见才算墙 */
const SIDE_PROBES = [0.25, 0.5, 0.75] as const;
/** 看不出内容的图片底下按中灰算 */
const PICTURE_GREY: RGBA = [128, 128, 128, 255];

/** 看得见的一段段上沿（相对元素框左边） */
export type EdgeRuns = ReadonlyArray<readonly [number, number]>;

export interface VisibleEdges {
  readonly top: EdgeRuns;
  readonly left: boolean;
  readonly right: boolean;
}

/**
 * 一个元素核对到哪一点了。问浏览器“这一点叠着什么”不便宜（低端手机、Safari 上一整个元素要好几毫秒），
 * 一片时间不够就停在这儿，下一片接着问。`key` 是取点的位置：框变了、露出的范围变了就从头来。
 * `last` 是上一回问完的答案：框没变时每回只抽查其中三分之一（`turn` 轮着来），有一处变了才整个重问
 */
export interface ProbeProgress {
  key: string;
  readonly seen: boolean[];
  last: { readonly key: string; readonly seen: readonly boolean[] } | null;
  turn: number;
}

export function newProgress(): ProbeProgress {
  return { key: '', seen: [], last: null, turn: 0 };
}

/** 再核对时每隔这么多点抽一点 */
export const SAMPLE_EVERY = 3;

type Style = CSSStyleDeclaration;

function splitTop(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) {
      out.push(list.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(list.slice(from).trim());
  return out;
}

const COLOR = /(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|\btransparent\b/g;

/** 看哪一头：渐变竖着铺时上沿、下沿的颜色不一样；null 取平均 */
type At = 'top' | 'bottom' | null;

/** 渐变在上沿（下沿）那一行的颜色：竖着的取头一个（或末一个）色标，斜的、放射的取平均 */
function gradientColor(layer: string, at: At): RGBA | null {
  const stops = (layer.match(COLOR) ?? []).map(parseColor).filter((c): c is RGBA => c !== null);
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!first || !last) return null;
  if (at !== null && layer.startsWith('linear-gradient(')) {
    const dir = /^linear-gradient\(\s*(to [a-z ]+|-?[\d.]+deg)?/.exec(layer)?.[1];
    if (dir === undefined || dir === 'to bottom' || dir === '180deg') return at === 'top' ? first : last;
    if (dir === 'to top' || dir === '0deg') return at === 'top' ? last : first;
  }
  const sum = [0, 0, 0, 0];
  for (const c of stops) {
    for (const i of [0, 1, 2] as const) sum[i] = (sum[i] ?? 0) + c[i] * c[3];
    sum[3] = (sum[3] ?? 0) + c[3];
  }
  const a = sum[3] ?? 0;
  if (a === 0) return [0, 0, 0, 0];
  return [(sum[0] ?? 0) / a, (sum[1] ?? 0) / a, (sum[2] ?? 0) / a, a / stops.length];
}

/** 背景图铺满整个框（小图标、下划线那种只占一角的不算） */
function fillsBox(size: string | undefined): boolean {
  if (size === undefined || size === '' || size === 'auto' || size === 'auto auto') return true;
  if (size.includes('cover')) return true;
  const [w = 'auto', h = 'auto'] = size.split(/\s+/);
  const full = (v: string): boolean => v.endsWith('%') && Number.parseFloat(v) >= 99;
  return full(w) && (h === 'auto' || full(h));
}

interface Fill {
  readonly color: RGBA;
  /** 铺满的背景图：画的是什么看不出来 */
  readonly picture: boolean;
}

/** 元素自己的底：底色加上渐变；`background-clip: text` 的只染字，不画框 */
function fillOf(style: Style, at: At): Fill {
  if (style.backgroundClip.includes('text')) return { color: [0, 0, 0, 0], picture: false };
  let color = parseColor(style.backgroundColor) ?? [0, 0, 0, 0];
  let picture = false;
  if (style.backgroundImage !== 'none' && style.backgroundImage !== '') {
    const layers = splitTop(style.backgroundImage);
    const sizes = splitTop(style.backgroundSize);
    const repeats = splitTop(style.backgroundRepeat);
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i] ?? '';
      const size = sizes[i % Math.max(1, sizes.length)];
      if (layer.includes('gradient(')) {
        if (!fillsBox(size)) continue;
        const g = gradientColor(layer, at);
        if (g) color = stack(g, color);
      } else if (layer !== 'none') {
        // 平铺、铺满的才算底；不平铺又没说铺满的多半是角上的小图标
        const repeat = repeats[i % Math.max(1, repeats.length)] ?? '';
        if (size?.includes('cover') === true || (size !== 'auto' && size !== 'auto auto' && fillsBox(size)) || (!repeat.includes('no-repeat') && fillsBox(size))) picture = true;
      }
    }
  }
  return { color, picture };
}

/** 两层都可能半透明的叠加 */
function stack(fg: RGBA, bg: RGBA): RGBA {
  const fa = fg[3] / 255;
  const ba = bg[3] / 255;
  const a = fa + ba * (1 - fa);
  if (a <= 0) return [0, 0, 0, 0];
  const ch = (f: number, b: number): number => (f * fa + b * ba * (1 - fa)) / a;
  return [ch(fg[0], bg[0]), ch(fg[1], bg[1]), ch(fg[2], bg[2]), a * 255];
}

function faded(c: RGBA, opacity: number): RGBA {
  return opacity >= 1 ? c : [c[0], c[1], c[2], c[3] * opacity];
}

type Side = 'Top' | 'Left' | 'Right' | 'Bottom';

function borderOf(style: Style, side: Side): { readonly width: number; readonly color: RGBA } | null {
  const width = Number.parseFloat(style[`border${side}Width`]);
  const kind = style[`border${side}Style`];
  if (!(width > 0) || kind === 'none' || kind === 'hidden') return null;
  const color = parseColor(style[`border${side}Color`]);
  return color && color[3] > 0 ? { width, color } : null;
}

/** 投影在框外紧挨着那条边的地方有多浓（inset 的画在里面，看 inner） */
function shadowAt(style: Style, side: Side): { readonly outer: RGBA; readonly inner: RGBA } {
  let outer: RGBA = [0, 0, 0, 0];
  let inner: RGBA = [0, 0, 0, 0];
  if (style.boxShadow !== 'none' && style.boxShadow !== '') {
    for (const layer of splitTop(style.boxShadow).reverse()) {
      const color = parseColor(layer.match(COLOR)?.[0] ?? '');
      if (!color || color[3] === 0) continue;
      const [ox = 0, oy = 0, blur = 0, spread = 0] = (layer.replace(COLOR, '').match(/-?[\d.]+(?=px)/g) ?? []).map(Number);
      const inset = layer.includes('inset');
      // 往这条边外面伸出多少（inset 是往里伸进多少）
      const along = side === 'Top' ? -oy : side === 'Bottom' ? oy : side === 'Left' ? -ox : ox;
      const reach = inset ? spread - along : spread + along;
      const strength = blur <= 0 ? (reach >= 0.75 ? 1 : 0) : 1 / (1 + Math.exp((-1.7 * (reach - 1)) / (blur / 2)));
      const c: RGBA = [color[0], color[1], color[2], color[3] * strength];
      if (inset) inner = stack(c, inner);
      else outer = stack(c, outer);
    }
  }
  if (Number.parseFloat(style.outlineWidth) > 0 && style.outlineStyle !== 'none' && Number.parseFloat(style.outlineOffset) < 4) {
    const c = parseColor(style.outlineColor);
    if (c) outer = stack(c, outer);
  }
  return { outer, inner };
}

/** 扫描时沿祖先带下来的“底下是什么颜色”；null 表示底下是图片，看不出颜色 */
export type Under = RGBA | null;

/** 这个元素往下传给子元素的底色 */
export function underneath(style: Style, under: Under): Under {
  const f = fillOf(style, null);
  if (f.picture) return null;
  if (f.color[3] >= 250) return f.color;
  if (under === null) return f.color[3] >= 200 ? over(f.color, PICTURE_GREY) : null;
  return f.color[3] <= 0 ? under : over(f.color, under);
}

/** 这个元素的底色和周围差多少才算看得见 */
export function visibleFrom(el: Element): number {
  return el.matches('pre, pre > code') || el.querySelector(':scope > pre') !== null ? VISIBLE_CODE : VISIBLE_DISTANCE;
}

/** 元素自己画出了一个和周围分得开的框：底色、描边、投影里至少有一样看得见 */
export function showsBox(style: Style, under: Under, visible: number = VISIBLE_DISTANCE): boolean {
  const f = fillOf(style, 'top');
  if (f.picture) return true;
  const base = under ?? PICTURE_GREY;
  const need = under === null ? VISIBLE_OVER_PICTURE : visible;
  const seen = (c: RGBA, on: RGBA): boolean => c[3] > 0 && colorDistance(over(c, on), on) >= need;
  if (seen(f.color, base)) return true;
  const inside = over(f.color, base);
  const top = borderOf(style, 'Top');
  if (top && seen(top.color, inside)) return true;
  // 只有一侧、只有底下一道线的（侧栏的竖线、标题的下划线）上面没有边，不算框
  const s = shadowAt(style, 'Top');
  return seen(s.outer, base) || seen(s.inner, inside) || (seen(shadowAt(style, 'Bottom').outer, base) && seen(shadowAt(style, 'Left').outer, base));
}

/** showsBox 的框：两侧、下沿各自有没有画出来。只有顶上一道线的条目、分节，下面和两边都是空的 */
export function drawnEdges(style: Style, under: Under, visible: number = VISIBLE_DISTANCE): { readonly sides: boolean; readonly bottom: boolean } {
  const f = fillOf(style, 'bottom');
  if (f.picture) return { sides: true, bottom: true };
  const base = under ?? PICTURE_GREY;
  const need = under === null ? VISIBLE_OVER_PICTURE : visible;
  const seen = (c: RGBA, on: RGBA): boolean => c[3] > 0 && colorDistance(over(c, on), on) >= need;
  const at = (side: Side): boolean => {
    const inside = over(fillOf(style, side === 'Bottom' ? 'bottom' : 'top').color, base);
    if (seen(inside, base)) return true;
    const line = borderOf(style, side);
    const s = shadowAt(style, side);
    return (line !== null && seen(line.color, inside)) || seen(s.outer, base) || seen(s.inner, inside);
  };
  return { sides: at('Left') || at('Right'), bottom: at('Bottom') };
}

/** 没有底色、两侧也没有边，只在底下画了一道看得见的线：手机上一行行隔开的表格、列表、带下划线的标题，线就画在下边框上 */
export function underlined(style: Style, under: Under): boolean {
  if (borderOf(style, 'Bottom') === null) return false;
  const drawn = drawnEdges(style, under, VISIBLE_LINE);
  return drawn.bottom && !drawn.sides;
}

interface Paint {
  readonly color: RGBA;
  /** 露在最上面的是一张图（看不出画的什么）：图片元素，或者铺着背景图的框 */
  readonly picture: Element | null;
}

/** 图片右下左上都画满：照片格式、裁切铺满的、被切了圆角的；四周可能透明的插图、图标不算 */
export function fullyPainted(el: Element, style: Style): boolean {
  const tag = el.tagName.toUpperCase();
  if (tag === 'VIDEO') return true;
  if (tag !== 'IMG') return style.backgroundSize.includes('cover');
  const img = el as HTMLImageElement;
  if (!img.complete || img.naturalWidth === 0) return false;
  if (style.objectFit === 'cover') return true;
  if (/\.jpe?g(?:$|[?#])|^data:image\/jpeg|[?&,/](?:fm|format|f)[=_]jpe?g\b/i.test(img.currentSrc)) return true;
  if (Number.parseFloat(style.borderTopLeftRadius) > 0) return true;
  // 圆角卡片顶上的封面图：圆角是外层切的
  const parent = img.parentElement;
  const ps = parent && img.ownerDocument.defaultView?.getComputedStyle(parent);
  if (!parent || !ps || ps.overflowX === 'visible' || !(Number.parseFloat(ps.borderTopLeftRadius) > 0)) return false;
  const r = img.getBoundingClientRect();
  const p = parent.getBoundingClientRect();
  return r.width >= p.width * 0.95 && Math.abs(r.top - p.top) < 4;
}

/** 内联 SVG 里的图形（svg 自己不算） */
function isShape(el: Element): boolean {
  return ((el as Partial<SVGElement>).ownerSVGElement ?? null) !== null;
}

/** 图形的填色（没填就看描边）；渐变、图案（多半是淡淡的底纹）填的看不出颜色，按看不清的图片算 */
function shapeColor(style: Style): RGBA | null {
  const [paint, opacity] = style.fill === 'none' ? [style.stroke, style.strokeOpacity] : [style.fill, style.fillOpacity];
  const c = parseColor(paint);
  return c ? faded(c, Number.parseFloat(opacity) || 0) : null;
}

/** 图片按比例缩进框里（object-fit: contain 等）时真正画到的范围 */
function paintedBox(el: Element, style: Style, r: DOMRect): { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number } {
  const img = el as Partial<Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>>;
  const nw = img.naturalWidth ?? 0;
  const nh = img.naturalHeight ?? 0;
  if (el.tagName.toUpperCase() !== 'IMG' || nw === 0 || nh === 0 || !['contain', 'scale-down', 'none'].includes(style.objectFit)) return { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
  let k = Math.min(r.width / nw, r.height / nh);
  if (style.objectFit !== 'contain') k = Math.min(1, k);
  const w = nw * k;
  const h = nh * k;
  return { x0: r.left + (r.width - w) / 2, x1: r.left + (r.width + w) / 2, y0: r.top + (r.height - h) / 2, y1: r.top + (r.height + h) / 2 };
}

const SIDES = ['Top', 'Bottom', 'Left', 'Right'] as const;

/** 一格一格的结果连成一段段；两头的格子一直算到画出来的边 `from`、`to`（圆角由台面几何另外缩进） */
function runsOf(seen: readonly boolean[], x0: number, cell: number, from: number, to: number): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const [i, hit] of seen.entries()) {
    if (!hit) continue;
    const a = i === 0 ? from : x0 + cell * i;
    const b = i === seen.length - 1 ? to : x0 + cell * (i + 1);
    const last = runs[runs.length - 1];
    if (last && a - last[1] < 1) last[1] = b;
    else runs.push([a, b]);
  }
  return runs;
}

/** 元素自己画的底和四边 */
interface Look {
  readonly color: RGBA;
  /** 下半截的底：竖着的渐变两头颜色不一样 */
  readonly bottom: RGBA;
  readonly picture: boolean;
  readonly borders: ReadonlyArray<{ readonly side: Side; readonly width: number; readonly color: RGBA }>;
}

interface ProbePoint {
  readonly side: Side;
  readonly out: { readonly x: number; readonly y: number };
  readonly inside: { readonly x: number; readonly y: number };
  readonly line: { readonly x: number; readonly y: number };
}

/** 逐点核对一个元素的边：只对画面里的元素有效（浏览器只答得出视口里某一点叠着哪些元素） */
export class EdgeProbe {
  readonly #win: Window;
  readonly #styleOf: (el: Element) => Style;
  /** 整张画布的底：html 的底色，没有就是 body 的（浏览器把它铺满整页） */
  readonly #canvas: Paint;
  readonly #bodyIsCanvas: boolean;
  readonly #rects = new Map<Element, DOMRect>();
  readonly #opacity = new Map<Element, number>();
  readonly #looks = new Map<Element, Look | null>();
  /** 正在核对的那个元素四边的投影 */
  #shadows: { el: Element | null } & Partial<Record<Side, ReturnType<typeof shadowAt>>> = { el: null };

  /** 一次核对用一个：里面缓存着这一刻量到的框。`base` 是浏览器自己的底色（浅色主题白、深色主题黑） */
  constructor(win: Window, styleOf: (el: Element) => Style, base: RGBA) {
    this.#win = win;
    this.#styleOf = styleOf;
    const doc = win.document;
    const own = fillOf(styleOf(doc.documentElement), null);
    this.#bodyIsCanvas = own.color[3] <= 0 && !own.picture && (doc.body as HTMLElement | null) !== null;
    const f = this.#bodyIsCanvas ? fillOf(styleOf(doc.body), null) : own;
    this.#canvas = { color: f.picture ? PICTURE_GREY : over(f.color, base), picture: f.picture ? doc.documentElement : null };
  }

  /**
   * `clip`：祖先裁剪后看得见的范围；`boxed`：扫描时粗算它自己画了框；`sides`：要不要也看两侧。
   * 上沿不在画面里时返回 null（这会儿答不出）；每问完一点看一眼 `late`，时间用完返回 'more'，下回带着同一个 `progress` 接着来
   */
  probe(
    el: Element,
    clip: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
    vp: { readonly width: number; readonly height: number },
    boxed: boolean,
    sides: boolean,
    progress: ProbeProgress,
    late: () => boolean,
  ): VisibleEdges | 'more' | null {
    const r = this.#rect(el);
    const style = this.#styleOf(el);
    const painted = paintedBox(el, style, r);
    if (r.top - OUTSIDE_GAP_PX < 0 || r.top + INSIDE_GAP_PX >= vp.height) return null;
    // 图片按比例缩在框里，真正的上沿比框低：框的上沿是空的
    if (painted.y0 - r.top > 3) return { top: [], left: false, right: false };
    const inset = cornerInset(borderRadius(style, r.width, r.height));
    const x0 = Math.max(painted.x0 + inset, clip.x, 0);
    const x1 = Math.min(painted.x1 - inset, clip.x + clip.width, vp.width);
    if (x1 - x0 < 4) return null;
    const n = Math.min(MAX_PROBES, Math.max(MIN_PROBES, Math.round((x1 - x0) / PROBE_EVERY_PX)));
    const cell = (x1 - x0) / n;
    const border = borderOf(style, 'Top')?.width ?? 0;
    const inside = Math.min(r.top + border + INSIDE_GAP_PX, r.top + Math.max(0.5, r.height - 0.5), vp.height - 1);
    const left = sides ? this.#sidePoints(style, r, 'Left', clip, vp) : [];
    const right = sides ? this.#sidePoints(style, r, 'Right', clip, vp) : [];
    const points: ProbePoint[] = [];
    for (let i = 0; i < n; i++) {
      const x = x0 + cell * (i + 0.5);
      points.push({ side: 'Top', out: { x, y: r.top - OUTSIDE_GAP_PX }, inside: { x, y: inside }, line: { x, y: r.top + 0.5 } });
    }
    points.push(...left, ...right);
    const seen = this.#ask(el, style, points, [x0 - r.left, x1 - r.left, r.width, r.height], progress, late);
    if (seen === 'more') return 'more';
    const runs = runsOf(seen.slice(0, n), x0 - r.left, cell, painted.x0 - r.left, painted.x1 - r.left);
    const hits = seen.slice(0, n).filter(Boolean).length;
    // 自己没画框、靠里面的东西显出边来的（表格、插图）：大半条都有才算，零星碰上一根线条的不算
    if (!boxed && hits < n * 0.6) runs.length = 0;
    // 自己没画框的两侧要从上到下都看得见：只有一截是里面那张卡片的边，别的地方是空的，爬上去就是爬一堵看不见的墙
    const wall = (from: number, count: number): boolean => seen.slice(from, from + count).filter(Boolean).length >= (boxed ? 2 : Math.max(2, count));
    return { top: runs, left: wall(n, left.length), right: wall(n + left.length, right.length) };
  }

  /** 只核对下沿：大图、整段底色的下边缘和下面那一段分得开吗。`top` 里是看得见的那几段下沿 */
  foot(el: Element, clip: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, vp: { readonly width: number; readonly height: number }, progress: ProbeProgress, late: () => boolean): VisibleEdges | 'more' | null {
    const r = this.#rect(el);
    const style = this.#styleOf(el);
    const painted = paintedBox(el, style, r);
    if (r.bottom - INSIDE_GAP_PX < 0 || r.bottom + OUTSIDE_GAP_PX >= vp.height) return null;
    // 被外层裁掉了，或者图片按比例缩在框里、真正的下沿比框高
    if (r.bottom > clip.y + clip.height + 0.5 || r.bottom - painted.y1 > 3) return { top: [], left: false, right: false };
    // 接着问上一片没问完的点时不再看一遍
    if (progress.seen.length === 0 && this.#fadesOut(el, style)) return { top: [], left: false, right: false };
    const inset = cornerInset(borderRadius(style, r.width, r.height));
    const x0 = Math.max(painted.x0 + inset, clip.x, 0);
    const x1 = Math.min(painted.x1 - inset, clip.x + clip.width, vp.width);
    if (x1 - x0 < 4) return null;
    const n = Math.min(MAX_PROBES, Math.max(MIN_PROBES, Math.round((x1 - x0) / PROBE_EVERY_PX)));
    const cell = (x1 - x0) / n;
    const border = borderOf(style, 'Bottom')?.width ?? 0;
    const points = Array.from({ length: n }, (_, i): ProbePoint => {
      const x = x0 + cell * (i + 0.5);
      return { side: 'Bottom', out: { x, y: r.bottom + OUTSIDE_GAP_PX }, inside: { x, y: r.bottom - border - INSIDE_GAP_PX }, line: { x, y: r.bottom - 0.5 } };
    });
    const seen = this.#ask(el, style, points, [x0 - r.left, x1 - r.left, r.width, r.height], progress, late);
    return seen === 'more' ? 'more' : { top: runsOf(seen, x0 - r.left, cell, painted.x0 - r.left, painted.x1 - r.left), left: false, right: false };
  }

  /**
   * 下边缘渐渐淡进页面里的头图（蒙版，或者用 ::before / ::after 盖一层渐变）：那儿看不出一道边。
   * 伪元素不在“某一点叠着哪些元素”里，浏览器不报，单独问一句
   */
  #fadesOut(el: Element, style: Style): boolean {
    // 旧一点的 Safari 只认带前缀的，读出来是 undefined
    const masked = (s: Style): boolean => ((s.maskImage as string | undefined) ?? 'none').replace('none', '') !== '';
    if (masked(style)) return true;
    return ['::before', '::after'].some((pseudo) => {
      const s = this.#win.getComputedStyle(el, pseudo);
      if (s.content === 'none' || s.content === 'normal' || (s.position !== 'absolute' && s.position !== 'fixed')) return false;
      return s.backgroundImage.includes('gradient(') || masked(s);
    });
  }

  /** 一点一点问过去，时间用完就停；`at` 只看相对元素自己的位置，整页滚动时接得上 */
  #ask(el: Element, style: Style, points: ReadonlyArray<ProbePoint>, at: readonly number[], progress: ProbeProgress, late: () => boolean): readonly boolean[] | 'more' {
    const key = [...at, points.length].map(Math.round).join();
    if (progress.key !== key) {
      progress.key = key;
      progress.seen.length = 0;
    }
    const seen = progress.seen;
    while (seen.length < points.length) {
      const i = seen.length;
      const known = progress.last?.key === key ? progress.last.seen[i] : undefined;
      if (known !== undefined && i % SAMPLE_EVERY !== progress.turn) {
        seen.push(known);
        continue;
      }
      const p = points[i] as ProbePoint;
      const now = this.#differs(el, style, p.side, p.out, p.inside, p.line);
      if (known !== undefined && now !== known) {
        progress.last = null;
        seen.length = 0;
      } else seen.push(now);
      if (seen.length < points.length && late()) return 'more';
    }
    progress.last = { key, seen: [...seen] };
    progress.turn = (progress.turn + 1) % SAMPLE_EVERY;
    return seen;
  }

  #sidePoints(style: Style, r: DOMRect, side: 'Left' | 'Right', clip: { readonly y: number; readonly height: number }, vp: { readonly width: number; readonly height: number }): ProbePoint[] {
    const dir = side === 'Left' ? -1 : 1;
    const at = side === 'Left' ? r.left : r.right;
    const outX = at + dir * OUTSIDE_GAP_PX;
    // 贴着窗口边：那儿没有边，只有窗口自己
    if (outX < 0 || outX >= vp.width) return [];
    const border = borderOf(style, side)?.width ?? 0;
    const y0 = Math.max(r.top, clip.y, 0);
    const y1 = Math.min(r.bottom, clip.y + clip.height, vp.height);
    if (y1 - y0 < 8) return [];
    return SIDE_PROBES.map((f) => {
      const y = y0 + (y1 - y0) * f;
      return { side, out: { x: outX, y }, inside: { x: at - dir * (border + INSIDE_GAP_PX), y }, line: { x: at - dir * 0.5, y } };
    });
  }

  /** 紧挨着边的外面、边线上、里面三处颜色分得开吗 */
  #differs(el: Element, style: Style, side: Side, out: { readonly x: number; readonly y: number }, inside: { readonly x: number; readonly y: number }, line: { readonly x: number; readonly y: number }): boolean {
    const inStack = this.#stack(inside.x, inside.y, el);
    const outStack = this.#stack(out.x, out.y, null);
    // 这一点上根本没有它：圆角外、被裁掉了
    if (!inStack.includes(el)) return false;
    // 外面那一点按紧贴着边的半个像素算颜色（上面那块 1px 的下边线就在那儿）；浏览器按整像素答，问的时候要退够一格
    const k = side === 'Top' ? { x: 0, y: 0.5 } : side === 'Bottom' ? { x: 0, y: -0.5 } : { x: side === 'Left' ? 0.5 : -0.5, y: 0 };
    const a = this.#paint(outStack, out.x + k.x, out.y + k.y);
    const b = this.#paint(inStack, inside.x, inside.y);
    const l = this.#paint(inStack, line.x, line.y);
    const shadow = this.#shadow(el, style, side);
    const o = this.#fade(el);
    // 自己的投影落在外面；外面那点要是被别的东西盖着，投影也看不见
    const under = outStack[0];
    const outside = under === undefined || under.contains(el) ? over(faded(shadow.outer, o), a.color) : a.color;
    // 图片、内嵌页面画在自己的内阴影上面，内阴影看不见；整个框被别的东西（提示条、弹窗）盖着的也看不见
    const covered = b.picture === el || !el.contains(inStack[0] ?? el);
    const edge = over(faded(covered ? [0, 0, 0, 0] : shadow.inner, o), l.color);
    if (b.picture !== null && b.picture !== a.picture) {
      if (fullyPainted(b.picture, this.#styleOf(b.picture))) return true;
      // 图片四周可能是透明的，看它有没有描边、投影
      const line2 = l.picture === null && colorDistance(edge, outside) >= VISIBLE_DISTANCE;
      return line2 || colorDistance(outside, a.color) >= VISIBLE_DISTANCE;
    }
    if (b.picture === null && a.picture !== null) return true;
    const need = b.picture === null ? visibleFrom(el) : VISIBLE_OVER_PICTURE;
    return colorDistance(b.color, outside) >= need || colorDistance(edge, outside) >= need || colorDistance(edge, b.color) >= need;
  }

  /** 某一点从上到下叠着的元素（进 open shadow，舞台自己不算）；el 不收指针事件时浏览器不报它，补在它该在的位置 */
  #stack(x: number, y: number, el: Element | null): Element[] {
    const out: Element[] = [];
    const walk = (root: Document | ShadowRoot): void => {
      for (const e of root.elementsFromPoint(x, y)) {
        if (e.getRootNode() !== root || e.localName === STAGE_HOST_TAG) continue;
        if (e.shadowRoot) walk(e.shadowRoot);
        out.push(e);
      }
    };
    walk(this.#win.document);
    if (el && !out.includes(el)) {
      const chain: Element[] = [];
      for (let cur: Element | null = el; cur && !out.includes(cur) && this.#styleOf(cur).pointerEvents === 'none'; cur = cur.parentElement) {
        const r = this.#rect(cur);
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) chain.push(cur);
      }
      const host = chain[chain.length - 1]?.parentElement;
      const at = host ? out.indexOf(host) : -1;
      if (chain.length > 0) out.splice(at < 0 ? 0 : at, 0, ...chain);
    }
    return out;
  }

  /** 这一点上一层层画下来是什么颜色 */
  #paint(els: ReadonlyArray<Element>, x: number, y: number): Paint {
    let { color, picture } = this.#canvas;
    const put = (c: RGBA, opacity: number): void => {
      const f = faded(c, opacity);
      if (f[3] <= 0) return;
      color = over(f, color);
      if (f[3] >= 245) picture = null;
    };
    for (let i = els.length - 1; i >= 0; i--) {
      const e = els[i];
      if (!e) continue;
      const r = this.#rect(e);
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const look = this.#look(e);
      if (!look) continue;
      const o = this.#fade(e);
      if (o <= 0.02) continue;
      put(y - r.top > r.height / 2 ? look.bottom : look.color, o);
      if (look.picture) {
        picture = e;
        color = PICTURE_GREY;
      }
      for (const { side, width, color: line } of look.borders) {
        const depth = side === 'Top' ? y - r.top : side === 'Bottom' ? r.bottom - y : side === 'Left' ? x - r.left : r.right - x;
        if (depth >= 0 && depth <= 12 && depth < width) put(line, o);
      }
    }
    return { color, picture };
  }

  #shadow(el: Element, style: Style, side: Side): ReturnType<typeof shadowAt> {
    if (this.#shadows.el !== el) this.#shadows = { el };
    return (this.#shadows[side] ??= shadowAt(style, side));
  }

  /** 元素自己画了什么；画布（html、铺满整页的 body）另算，返回 null。同一层底被问到很多次，只读一次样式 */
  #look(el: Element): Look | null {
    let look = this.#looks.get(el);
    if (look === undefined) this.#looks.set(el, (look = this.#lookOf(el)));
    return look;
  }

  #lookOf(el: Element): Look | null {
    const tag = el.tagName.toUpperCase();
    if (tag === 'HTML' || (tag === 'BODY' && this.#bodyIsCanvas)) return null;
    const style = this.#styleOf(el);
    if (isShape(el)) {
      const c = shapeColor(style);
      return { color: c ?? [0, 0, 0, 0], bottom: c ?? [0, 0, 0, 0], picture: c === null, borders: [] };
    }
    const f = fillOf(style, 'top');
    const bottom = style.backgroundImage.includes('gradient(') ? fillOf(style, 'bottom').color : f.color;
    const borders = SIDES.flatMap((side) => {
      const b = borderOf(style, side);
      return b ? [{ side, ...b }] : [];
    });
    // svg 自己是透明的，点得中里面的图形才算画了东西
    return { color: f.color, bottom, picture: f.picture || tag === 'IMG' || tag === 'CANVAS' || tag === 'VIDEO' || tag === 'IFRAME', borders };
  }

  #rect(el: Element): DOMRect {
    let r = this.#rects.get(el);
    if (!r) this.#rects.set(el, (r = el.getBoundingClientRect()));
    return r;
  }

  /** 连同祖先一起算的不透明度 */
  #fade(el: Element): number {
    const known = this.#opacity.get(el);
    if (known !== undefined) return known;
    const own = Number.parseFloat(this.#styleOf(el).opacity);
    const o = (Number.isFinite(own) ? own : 1) * (el.parentElement ? this.#fade(el.parentElement) : 1);
    this.#opacity.set(el, o);
    return o;
  }
}

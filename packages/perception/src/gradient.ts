import { parseColor, type RGBA } from './color.js';

/**
 * 渐变在某一点是什么颜色。落地页上常见的“光晕”就是一个方盒子，里面放射渐变到边上已经淡没了：
 * 按整个渐变取平均，盒子的边就成了看得见的边，宠物会站在半空。所以要按点算。
 * 只认计算样式里的写法（颜色已经换成 rgb()/lab() 这些，关键字多半换成了百分比）
 */

export const COLOR: RegExp = /(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|\btransparent\b/g;

/** 按最外层的逗号切开 */
export function splitTop(list: string): string[] {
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

/** 框里的一点：离框左上角多远，框多大 */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Gradient {
  /** 整个平均下来的颜色 */
  readonly average: RGBA;
  /** 这一点的颜色 */
  readonly at: (p: Spot) => RGBA;
  /** 有一头淡没了 */
  readonly fades: boolean;
}

interface Length {
  readonly v: number;
  readonly px: boolean;
}

interface Stop {
  readonly at: Length | null;
  readonly color: RGBA;
}

/** 这一点走到了渐变的几分之几；`length` 是整条渐变线多长（写成像素的色标按它折算） */
type Along = (p: Spot) => { readonly t: number; readonly length: number };

/** 淡得只剩这么多就当是要淡没了 */
const FADED_ALPHA = 25;
const CLEAR: RGBA = [0, 0, 0, 0];

const cache = new Map<string, Gradient | null>();
const CACHE_MAX = 200;

/** 一层 `…-gradient(…)`；一个颜色都读不出来时返回 null */
export function gradientOf(layer: string): Gradient | null {
  let g = cache.get(layer);
  if (g === undefined) {
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(layer, (g = parse(layer)));
  }
  return g;
}

function parse(layer: string): Gradient | null {
  const colors = (layer.match(COLOR) ?? []).map(parseColor).filter((c): c is RGBA => c !== null);
  if (colors.length === 0) return null;
  const average = mean(colors);
  const m = /^(?:-webkit-)?(linear|radial|conic)-gradient\((.*)\)$/s.exec(layer);
  const exact = m ? readable(m[1] ?? '', splitTop(m[2] ?? '')) : null;
  // 重复的条纹、网点铺满整块，照平均算
  const fades = !layer.startsWith('repeating-') && colors.some((c) => c[3] < FADED_ALPHA);
  // 读不懂又有淡没的一头：不知道淡在哪儿，宁可当成没画
  return { average, fades, at: exact ?? (() => (fades ? CLEAR : average)) };
}

function mean(colors: readonly RGBA[]): RGBA {
  let [r, g, b, a] = [0, 0, 0, 0];
  for (const c of colors) {
    r += c[0] * c[3];
    g += c[1] * c[3];
    b += c[2] * c[3];
    a += c[3];
  }
  return a === 0 ? CLEAR : [r / a, g / a, b / a, a / colors.length];
}

function readable(kind: string, parts: string[]): ((p: Spot) => RGBA) | null {
  let head = '';
  if ((parts[0]?.match(COLOR) ?? []).length === 0) head = (parts.shift() ?? '').replace(/\bin [a-z0-9-]+(?: (?:shorter|longer|increasing|decreasing) hue)?/, '').trim();
  const along = kind === 'linear' ? linear(head) : kind === 'radial' ? radial(head) : conic(head);
  const stops = stopsOf(parts, kind === 'conic');
  return along && stops ? (p) => colorAt(stops, along(p)) : null;
}

function stopsOf(parts: readonly string[], turning: boolean): Stop[] | null {
  const out: Stop[] = [];
  for (const part of parts) {
    const c = parseColor(part.match(COLOR)?.[0] ?? 'none');
    if (!c || part.includes('calc(')) return null;
    const ats = part.replace(COLOR, '').trim().split(/\s+/).filter(Boolean);
    if (ats.length === 0) out.push({ at: null, color: c });
    for (const a of ats) {
      const at = turning ? turnOf(a) : lengthOf(a);
      if (!at) return null;
      out.push({ at, color: c });
    }
  }
  return out.length >= 2 ? out : null;
}

/** 预乘着透明度过渡，和浏览器一样：淡到透明时颜色不发灰 */
function colorAt(stops: readonly Stop[], { t, length }: { readonly t: number; readonly length: number }): RGBA {
  const ats: Array<number | null> = stops.map((s) => (s.at === null ? null : s.at.px ? s.at.v / Math.max(1, length) : s.at.v));
  ats[0] ??= 0;
  ats[ats.length - 1] ??= 1;
  // 没写位置的平分在前后两个之间；写得比前面还小的跟前面对齐
  let before = 0;
  for (let i = 0; i < ats.length; i++) {
    const v = ats[i];
    if (v !== null && v !== undefined) {
      ats[i] = i === 0 ? v : Math.max(v, ats[before] ?? 0);
      before = i;
      continue;
    }
    const next = ats.findIndex((q, k) => k > i && q !== null);
    const from = ats[before] ?? 0;
    ats[i] = from + (Math.max(from, ats[next] ?? 1) - from) / (next - i + 1);
    before = i;
  }
  const i = ats.findIndex((a) => (a ?? 0) > t);
  if (i === 0) return stops[0]?.color ?? CLEAR;
  if (i < 0) return stops[stops.length - 1]?.color ?? CLEAR;
  const [a, b] = [stops[i - 1]?.color ?? CLEAR, stops[i]?.color ?? CLEAR];
  const [from, to] = [ats[i - 1] ?? 0, ats[i] ?? 1];
  const k = (t - from) / (to - from);
  const alpha = a[3] + (b[3] - a[3]) * k;
  if (alpha <= 0) return CLEAR;
  const ch = (j: 0 | 1 | 2): number => (a[j] * a[3] * (1 - k) + b[j] * b[3] * k) / alpha;
  return [ch(0), ch(1), ch(2), alpha];
}

function linear(head: string): Along | null {
  const corner = /^to (top|bottom) (left|right)$|^to (left|right) (top|bottom)$/.exec(head);
  const side = { '': 180, 'to top': 0, 'to right': 90, 'to bottom': 180, 'to left': 270 }[head];
  const deg = side ?? degrees(head);
  if (!corner && deg === null) return null;
  return ({ x, y, width: w, height: h }) => {
    let dx: number;
    let dy: number;
    if (corner) {
      // 朝着角走：过中心的那条等色线正好穿过另外两个角
      const d = Math.hypot(w, h) || 1;
      dx = (head.includes('right') ? h : -h) / d;
      dy = (head.includes('bottom') ? w : -w) / d;
    } else {
      const rad = ((deg ?? 180) * Math.PI) / 180;
      [dx, dy] = [Math.sin(rad), -Math.cos(rad)];
    }
    const length = Math.abs(w * dx) + Math.abs(h * dy) || 1;
    return { t: ((x - w / 2) * dx + (y - h / 2) * dy) / length + 0.5, length };
  };
}

function radial(head: string): Along | null {
  const [shape, pos] = split2(head, /(?:^|\s)at\s/);
  const center = positionOf(pos);
  const words = shape.split(/\s+/).filter((s) => s !== '');
  const sizes = words.filter((s) => s !== 'circle' && s !== 'ellipse');
  const keyword = sizes[0] === undefined ? 'farthest-corner' : /^(?:closest|farthest)-(?:side|corner)$/.test(sizes[0]) ? sizes[0] : null;
  const lengths = keyword === null ? sizes.map(lengthOf) : [];
  if (!center || lengths.includes(null) || lengths.length > 2) return null;
  const circle = words.includes('circle') || lengths.length === 1;
  return ({ x, y, width: w, height: h }) => {
    const cx = resolve(center.x, w);
    const cy = resolve(center.y, h);
    let rx: number;
    let ry: number;
    if (keyword === null) {
      rx = resolve(lengths[0] ?? null, w);
      ry = lengths.length === 1 ? rx : resolve(lengths[1] ?? null, h);
    } else {
      const pick = keyword.startsWith('closest') ? Math.min : Math.max;
      const sx = pick(Math.abs(cx), Math.abs(w - cx));
      const sy = pick(Math.abs(cy), Math.abs(h - cy));
      const far = keyword.endsWith('corner');
      if (circle) rx = ry = far ? Math.hypot(sx, sy) : pick(sx, sy);
      else [rx, ry] = far ? [sx * Math.SQRT2, sy * Math.SQRT2] : [sx, sy];
    }
    return { t: Math.hypot((x - cx) / Math.max(0.01, rx), (y - cy) / Math.max(0.01, ry)), length: rx };
  };
}

function conic(head: string): Along | null {
  const [from, pos] = split2(head, /(?:^|\s)at\s/);
  const center = positionOf(pos);
  const start = from.trim() === '' ? 0 : degrees(from.replace(/^from\s+/, '').trim());
  if (!center || start === null) return null;
  return ({ x, y, width, height }) => {
    const deg = (Math.atan2(x - resolve(center.x, width), resolve(center.y, height) - y) * 180) / Math.PI - start;
    return { t: (((deg % 360) + 360) % 360) / 360, length: 1 };
  };
}

function split2(s: string, by: RegExp): [string, string] {
  const m = by.exec(s);
  return m ? [s.slice(0, m.index).trim(), s.slice(m.index + m[0].length).trim()] : [s.trim(), ''];
}

const PLACES: Readonly<Record<string, number>> = { left: 0, top: 0, center: 0.5, right: 1, bottom: 1 };

function positionOf(pos: string): { readonly x: Length; readonly y: Length } | null {
  const words = pos === '' ? ['center'] : pos.split(/\s+/);
  if (words.length > 2) return null;
  if (/^(?:top|bottom)$/.test(words[0] ?? '') || /^(?:left|right)$/.test(words[1] ?? '')) words.unshift(words.length === 2 ? (words.pop() ?? '') : 'center');
  const [x, y] = [words[0] ?? 'center', words[1] ?? 'center'].map((s) => (s in PLACES ? { v: PLACES[s] ?? 0, px: false } : lengthOf(s)));
  return x && y ? { x, y } : null;
}

function lengthOf(s: string): Length | null {
  const m = /^(-?[\d.]+(?:e-?\d+)?)(%|px)?$/.exec(s);
  if (!m || (m[2] === undefined && Number(m[1]) !== 0)) return null;
  return m[2] === 'px' ? { v: Number(m[1]), px: true } : { v: Number(m[1]) / 100, px: false };
}

/** conic 的色标：角度或百分比，都折成一圈的几分之几 */
function turnOf(s: string): Length | null {
  const d = degrees(s);
  return d === null ? lengthOf(s) : { v: d / 360, px: false };
}

function degrees(s: string): number | null {
  const m = /^(-?[\d.]+(?:e-?\d+)?)(deg|rad|turn|grad)$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * { deg: 1, rad: 180 / Math.PI, turn: 360, grad: 0.9 }[m[2] as 'deg' | 'rad' | 'turn' | 'grad'];
}

function resolve(l: Length | null, full: number): number {
  return l === null ? 0 : l.px ? l.v : l.v * full;
}

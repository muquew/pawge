import type { Rect2D } from '@pawge/contracts';
import { hasVisualBox, isRendered, parentAcrossShadow } from './classify.js';
import { LEAN_MAX_SLOPE, LEAN_MIN_PX, LEAN_STEPS_MAX, LEAN_STEP_MAX_PX, LEDGE_MIN_WIDTH } from './constants.js';
import { buried, COAT_OPACITY, maskOf, pseudoSize, px, solidGround, unset } from './edges.js';
import { arcInset, type TopLine } from './model.js';

type Style = CSSStyleDeclaration;

/** 转、斜、放大缩小（不算平移），和 matrix() 的前四个数一样；连同外面各层的一起算 */
export type Turn = readonly [a: number, b: number, c: number, d: number];
export const UPRIGHT: Turn = Object.freeze([1, 0, 0, 1]);

const times = (m: Turn, n: Turn): Turn => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3]];

/** 单独写的 rotate、scale 合起来转成什么样；翻转出平面的（3D）说不准，返回 null */
function spunBy(style: Style): Turn | null {
  let own = UPRIGHT;
  if (!unset(style.scale)) {
    const [x = 1, y = x, z] = style.scale.split(' ').map(Number);
    if (z !== undefined && z !== 1) return null;
    own = [x, 0, 0, y];
  }
  if (!unset(style.rotate)) {
    const deg = /^(-?[\d.]+)deg$/.exec(style.rotate)?.[1];
    if (deg === undefined) return null;
    const t = (Number(deg) * Math.PI) / 180;
    own = times([Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t)], own);
  }
  return own;
}

/** 在 `outer` 里面、自己又写了变换的：一共转成什么样；翻转出平面的（3D）说不准，返回 null */
export function turnedBy(style: Style, outer: Turn | null): Turn | null {
  if (outer === null || (style.transform === 'none' && unset(style.rotate) && unset(style.scale))) return outer;
  const m = matrixOf(style);
  const spun = spunBy(style);
  return m && spun && times(outer, times(spun, [m[0], m[1], m[2], m[3]]));
}

/** 网页写了 zoom 的：里面写的一个像素画出来有多大（元素自己报的大小不算它，量到的框算） */
function zoomed(turn: Turn, el: Element): Turn {
  const z = (el as { readonly currentCSSZoom?: number }).currentCSSZoom ?? zoomAt(el);
  return z === 1 ? turn : times(turn, [z, 0, 0, z]);
}

/** Safari 还不报合起来放大了多少：一层层乘上去 */
function zoomAt(el: Element): number {
  let z = 1;
  for (let cur: Element | null = el; cur; cur = parentAcrossShadow(cur)) z *= Number(cur.ownerDocument.defaultView?.getComputedStyle(cur).zoom) || 1;
  return z;
}

/** transform 算出来的数，按 matrix3d() 的次序排：没写是不变，读不懂的返回 null */
function matrix3dOf(style: Style): readonly number[] | null {
  const m = style.transform === 'none' || style.transform === '' ? [1, 0, 0, 1, 0, 0] : /^matrix(?:3d)?\(([^)]*)\)$/.exec(style.transform)?.[1]?.split(',').map(Number) ?? [];
  if (!m.every(Number.isFinite)) return null;
  if (m.length === 6) return [m.slice(0, 2), [0, 0], m.slice(2, 4), [0, 0], [0, 0, 1, 0], m.slice(4), [0, 1]].flat();
  return m.length === 16 ? m : null;
}

/** transform 在平面里的六个数，和 matrix() 一样；翻转出平面的（3D）返回 null。只写了 translateZ(0) 的没出平面，有的浏览器照样按 3D 报 */
function matrixOf(style: Style): readonly [number, number, number, number, number, number] | null {
  const m = matrix3dOf(style);
  return m?.[15] === 1 && [2, 3, 6, 7, 8, 9, 11].every((i) => m[i] === 0) ? ([0, 1, 4, 5, 12, 13].map((i) => m[i]) as [number, number, number, number, number, number]) : null;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * 左上角、右上角（相对元素框左上角）连成的一条上沿；太斜、太短的是 null。
 * `cuts` 是两头圆角弧线低下去、站不了的那一截各占多少
 */
function lineOf(box: { readonly width: number; readonly height: number }, l: Point, r: Point, cuts: readonly [number, number], layer: TopLine['layer']): TopLine | null {
  const [w, h] = [r.x - l.x, r.y - l.y];
  if (!(w > 0) || Math.abs(h) > w * LEAN_MAX_SLOPE || Math.abs(h) > LEAN_STEPS_MAX * LEAN_STEP_MAX_PX) return null;
  const line: TopLine = { width: box.width, height: box.height, x0: l.x + w * cuts[0], y0: l.y + h * cuts[0], x1: r.x - w * cuts[1], y1: r.y - h * cuts[1], layer };
  return line.x1 - line.x0 < LEDGE_MIN_WIDTH ? null : line;
}

/** 站得稳的转法：没有倒过来、没有翻面，斜得也不厉害 */
const standable = ([a, , c, d]: Turn): boolean => a > 0 && d > 0 && Math.abs(c) <= d;
/** 算出来的宽、高和量到的差在这么多以内（offsetWidth 取过整） */
const FITS_PX = 2;
/** 转过以后外面那个正的框该有多大，和量到的对得上吗（对不上就是还有别的变换） */
const fits = ([a, b, c, d]: Turn, w: number, h: number, r: { readonly width: number; readonly height: number }): boolean => Math.abs(Math.abs(a) * w + Math.abs(c) * h - r.width) <= FITS_PX && Math.abs(Math.abs(b) * w + Math.abs(d) * h - r.height) <= FITS_PX;

/** 量到的框是 `r` 的这个元素转成了什么样，连网页放大的一起算；算出来的外框和量到的对不上（还有别的变换）就说不准，返回 null */
export function turnedAs(el: Element, r: { readonly width: number; readonly height: number }, turn: Turn): Turn | null {
  const { offsetWidth: w = 0, offsetHeight: h = 0 } = el as Partial<HTMLElement>;
  const m = zoomed(turn, el);
  return w > 0 && h > 0 && fits(m, w, h, r) ? m : null;
}

/**
 * 装着它的那一层写了 perspective（鼠标放上去翻转的卡片多半这么写）：眼睛离多远，正对着哪一点（相对它没变换过时的左上角）。
 * 没写、说不准它排在里面哪儿的返回 null
 */
function eyeOf(el: Element): (Point & { readonly far: number }) | null {
  const box = parentAcrossShadow(el);
  const style = box?.ownerDocument.defaultView?.getComputedStyle(box);
  if (!(el instanceof HTMLElement) || !(box instanceof HTMLElement) || !style || !(px(style.perspective) > 0)) return null;
  const [x = 0, y = 0] = style.perspectiveOrigin.split(' ').map(px);
  // 眼睛对着的是看得见的那一框，里面的东西按滚动前的位置排；整页的滚动不算在 <body> 头上
  const [sx, sy] = box === box.ownerDocument.scrollingElement ? [0, 0] : [box.scrollLeft, box.scrollTop];
  if (el.offsetParent === box) return { x: x - box.clientLeft - el.offsetLeft + sx, y: y - box.clientTop - el.offsetTop + sy, far: px(style.perspective) };
  return el.offsetParent === box.offsetParent ? { x: x + box.offsetLeft - el.offsetLeft + sx, y: y + box.offsetTop - el.offsetTop + sy, far: px(style.perspective) } : null;
}

/**
 * 四个角画在哪儿（相对元素框左上角；左上、右上、左下、右下）：元素框是它外面那个正的方框，中心和它重合，
 * 转多少、原来多大知道了就算得出来。自己翻转出平面的（3D）按透视（写在自己身上的、写在外面那层的）投回平面上算。
 * `outer` 是外面各层一起转成的样子；只要它里面的一块（`part`，相对它没变换过时的左上角），`r` 就是那一块量到的框。
 * 算出来的外框和量到的对不上（还有别的变换）就说不准，返回 null
 */
function cornersOf(el: Element, style: Style, r: Rect2D, outer: Turn, part?: Rect2D): readonly [Point, Point, Point, Point] | null {
  const { offsetWidth: w = 0, offsetHeight: h = 0 } = el as Partial<HTMLElement>;
  const [m, spun] = [matrix3dOf(style), spunBy(style)];
  if (w === 0 || h === 0 || !m || !spun) return null;
  const [a, b, c, d] = zoomed(outer, el);
  const [ox = w / 2, oy = h / 2, oz = 0] = style.transformOrigin.split(' ').map(px);
  const eye = [2, 6, 14].some((i) => m[i] !== 0) ? eyeOf(el) : null;
  const at = (x: number, y: number): Point => {
    const [u = 0, v = 0, z = 0, k = 1] = [0, 1, 2, 3].map((i) => (m[i] ?? 0) * (x - ox) + (m[i + 4] ?? 0) * (y - oy) - (m[i + 8] ?? 0) * oz + (m[i + 12] ?? 0));
    let [p, q] = [(spun[0] * u + spun[2] * v) / k, (spun[1] * u + spun[3] * v) / k];
    if (eye) {
      const [ex, ey, near] = [eye.x - ox, eye.y - oy, eye.far / (eye.far - z / k - oz)];
      [p, q] = [ex + (p - ex) * near, ey + (q - ey) * near];
    }
    return { x: a * p + c * q, y: b * p + d * q };
  };
  const [l, t] = [part?.x ?? 0, part?.y ?? 0];
  const [right, foot] = [l + (part?.width ?? w), t + (part?.height ?? h)];
  const all = [at(l, t), at(right, t), at(l, foot), at(right, foot)] as const;
  const [xs, ys] = [all.map((p) => p.x), all.map((p) => p.y)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  if (!(Math.abs(x1 - x0 - r.width) <= FITS_PX && Math.abs(y1 - y0 - r.height) <= FITS_PX)) return null;
  const [dx, dy] = [(r.width - x0 - x1) / 2, (r.height - y0 - y1) / 2];
  return all.map((p) => ({ x: p.x + dx, y: p.y + dy })) as unknown as readonly [Point, Point, Point, Point];
}

/** 自己没转、没斜、没挪 */
const still = (s: Style): boolean => s.transform === 'none' && unset(s.rotate) && unset(s.scale) && unset(s.translate);

/** `el` 的左上角在外层 `a` 里面的哪儿（都按没变换过时算）；说不准的返回 null */
function placeIn(el: HTMLElement, a: HTMLElement): Point | null {
  let [x, y] = [0, 0];
  for (let p = el; ; ) {
    [x, y] = [x + p.offsetLeft, y + p.offsetTop];
    const up = p.offsetParent;
    if (up === a) {
      [x, y] = [x + a.clientLeft, y + a.clientTop];
      break;
    }
    // 有的浏览器不把转过的那层算作 offsetParent：两个都从更外面的同一层量起
    if (up === a.offsetParent) {
      [x, y] = [x - a.offsetLeft, y - a.offsetTop];
      break;
    }
    if (!(up instanceof HTMLElement)) return null;
    [x, y] = [x + up.clientLeft, y + up.clientTop];
    p = up;
  }
  for (let p = parentAcrossShadow(el); p && p !== a; p = parentAcrossShadow(p)) [x, y] = [x - p.scrollLeft, y - p.scrollTop];
  return { x, y };
}

/**
 * 自己没转，外面有一层翻转出了平面（会跟着鼠标歪的卡片多半这么写：外面一层管转，里面一层画底色）：
 * 它是那一层上的一块，跟着那一层一起投回平面。翻转的不止一层、自己也转了的说不准，返回 null
 */
function cornersInside(el: Element, r: Rect2D, styleOf: (e: Element) => Style): readonly [Point, Point, Point, Point] | null {
  if (!(el instanceof HTMLElement) || !still(styleOf(el))) return null;
  let a = parentAcrossShadow(el);
  while (a && still(styleOf(a))) a = parentAcrossShadow(a);
  if (!(a instanceof HTMLElement)) return null;
  const chain: Element[] = [];
  for (let cur = parentAcrossShadow(a); cur && chain.length < 64; cur = parentAcrossShadow(cur)) chain.push(cur);
  const outer = chain.reduceRight<Turn | null>((o, e) => turnedBy(styleOf(e), o), UPRIGHT);
  const at = outer && placeIn(el, a);
  return at && cornersOf(a, styleOf(a), r, outer, { ...at, width: el.offsetWidth, height: el.offsetHeight });
}

/**
 * 歪着放的（自己转过、斜过，或者在转过的东西里面）：真的上沿在哪儿。`turn` 是它转成的样子，`outer` 是装着它的。
 * 和元素框的上边差不多的是 'level'；站不住、说不准的是 null
 */
export function leaningTop(el: Element, style: Style, r: Rect2D, turn: Turn | null, outer: Turn | null, radius: number, styleOf: (e: Element) => Style): TopLine | 'level' | null {
  if (turn && upright(turn)) return 'level';
  const corners = outer ? cornersOf(el, style, r, outer) : cornersInside(el, r, styleOf);
  if (!corners) return null;
  const [tl, tr, bl, br] = corners;
  // 倒过来、翻了面、斜得厉害的
  if (Math.abs(bl.x - tl.x) > bl.y - tl.y || Math.abs(br.x - tr.x) > br.y - tr.y) return null;
  if (Math.max(Math.abs(tl.x), Math.abs(tl.y), Math.abs(tr.x - r.width), Math.abs(tr.y)) < LEAN_MIN_PX) return 'level';
  const cut = arcInset((radius * (bl.y - tl.y)) / (el as HTMLElement).offsetHeight) / (tr.x - tl.x);
  return lineOf(r, tl, tr, [cut, cut], null);
}

/** 正着：没转、没斜。放大缩小、挪动都还是正的 */
export function upright(turn: Turn | null): boolean {
  return turn !== null && Math.abs(turn[1]) < 1e-3 && Math.abs(turn[2]) < 1e-3;
}

/** 转正了的：一条平的上沿 */
export function flatTop(r: Rect2D, radius: number): TopLine {
  const inset = arcInset(radius);
  return { width: r.width, height: r.height, x0: inset, y0: 0, x1: r.width - inset, y1: 0, layer: null };
}

/** 标签的底色画在伪元素上：铺得和字差不多宽、差不多高才是标签（盖住字的下半截的荧光笔、下划线、角上的装饰都不是） */
const LABEL_WIDE = 0.8;
const LABEL_TALL = 0.6;
const LABEL_LOW = 0.35;
const LABEL_WIDER = 1.6;
const LABEL_WIDER_PX = 40;

/** 左上、右上两个圆角各占掉上边多长（占整条的几分之几）：写成百分比的（圆的、一团一团的）、大得顶到头的（药丸）按画出来的算 */
function cutsOf(s: Style, w: number, h: number, scale: number): readonly [number, number] {
  const radius = (v: string): readonly [number, number] => {
    const [x = '0', y = x] = v.split(' ');
    const by = (q: string, size: number): number => (q.endsWith('%') ? (px(q) / 100) * size : px(q));
    return [by(x, w), by(y, h)];
  };
  const [tl, tr, bl, br] = [radius(s.borderTopLeftRadius), radius(s.borderTopRightRadius), radius(s.borderBottomLeftRadius), radius(s.borderBottomRightRadius)];
  const k = Math.min(1, w / (tl[0] + tr[0]), w / (bl[0] + br[0]), h / (tl[1] + bl[1]), h / (tr[1] + br[1]));
  // 竖着多高的弧，算出让开的那一截占它的几分之几，横着也是这么多
  const cut = ([rx, ry]: readonly [number, number]): number => (rx * ry === 0 ? 0 : (arcInset(ry * k * scale) / (ry * k * scale)) * ((rx * k) / w));
  return [cut(tl), cut(tr)];
}

/**
 * 字后面垫着一块画在 ::before / ::after 上的底色（标题里斜着涂出来的一块、丝带样的小标题）：看得见的是那一块的上沿，不是字的框。
 * 两层都像的（底下一层是错开的影子）认画在前面的那一层。控件铺满整个框的那一层另外认（edges.ts coatOf）
 */
export function labelTop(el: Element, style: Style, r: Rect2D, turn: Turn | null, styleOf: (e: Element) => Style): TopLine | null {
  if (turn === null || style.position === 'static') return null;
  const outer = zoomed(turn, el);
  if (!standable(outer)) return null;
  const [oa, ob, oc, od] = outer;
  // 正着的按量到的框算（最准）；字自己歪着、在歪着的东西里面的，按它报的大小算，和量到的对得上才认
  const { offsetWidth = 0, offsetHeight = 0 } = el as Partial<HTMLElement>;
  const [W, H] = upright(outer) ? [r.width / oa, r.height / od] : [offsetWidth, offsetHeight];
  if (W === 0 || H === 0 || !fits(outer, W, H, r)) return null;
  const out = (p: Point): Point => ({ x: r.width / 2 + oa * (p.x - W / 2) + oc * (p.y - H / 2), y: r.height / 2 + ob * (p.x - W / 2) + od * (p.y - H / 2) });
  const [bl, bt, br] = [px(style.borderLeftWidth), px(style.borderTopWidth), px(style.borderRightWidth)];
  const clips = style.overflowX !== 'visible' || style.overflowY !== 'visible';
  const win = el.ownerDocument.defaultView;
  let best: { readonly line: TopLine; readonly z: number } | null = null;
  for (const layer of ['::before', '::after'] as const) {
    const s = win?.getComputedStyle(el, layer);
    if (!s || s.content === 'none' || s.content === 'normal' || s.position !== 'absolute' || !isRendered(s) || !hasVisualBox(s) || Number.parseFloat(s.opacity) < COAT_OPACITY) continue;
    if (s.clipPath !== 'none' || maskOf(s) !== '' || !solidGround(s)) continue;
    const m = matrixOf(s);
    const spun = spunBy(s);
    const [left, top] = [Number.parseFloat(s.left), Number.parseFloat(s.top)];
    if (!m || !spun || Number.isNaN(left) || Number.isNaN(top) || /%/.test(s.left + s.top)) continue;
    const [a, b, c, d] = times(spun, [m[0], m[1], m[2], m[3]]);
    const { w, h } = pseudoSize(s);
    if (a <= 0 || d <= 0 || a * w < W * LABEL_WIDE || a * w > W * LABEL_WIDER + LABEL_WIDER_PX || d * h < H * LABEL_TALL) continue;
    // 位置从元素的内边距算起，绕着变换的原点转；transform 里的平移跟着外面单独写的 rotate、scale 一起转
    const [ox = w / 2, oy = h / 2] = s.transformOrigin.split(' ').map(px);
    const [tx = '0', ty = '0'] = unset(s.translate) ? [] : s.translate.split(' ');
    const by = (v: string, size: number): number => (v.endsWith('%') ? (px(v) / 100) * size : px(v));
    const [e, f] = [by(tx, w) + spun[0] * m[4] + spun[2] * m[5], by(ty, h) + spun[1] * m[4] + spun[3] * m[5]];
    const [x0, y0] = [bl + left + px(s.marginLeft), bt + top + px(s.marginTop)];
    const at = (x: number, y: number): Point => ({ x: x0 + ox + a * (x - ox) + c * (y - oy) + e, y: y0 + oy + b * (x - ox) + d * (y - oy) + f });
    let [tl, tr] = [at(0, 0), at(w, 0)];
    const high = (tl.y + tr.y) / 2;
    if (high > H * LABEL_LOW || high < -H * LABEL_TALL || Math.abs(at(w / 2, h / 2).x - W / 2) > W * (1 - LABEL_WIDE) + 10) continue;
    if (Number.parseInt(s.zIndex, 10) < 0 && buried(el, style, styleOf)) continue;
    let cuts = cutsOf(s, w, h, d * od);
    if (clips) {
      // 它自己把伸出去的裁掉了：露着的只到它的内边
      const on = (x: number): Point => ({ x, y: Math.max(bt, tl.y + ((x - tl.x) / (tr.x - tl.x)) * (tr.y - tl.y)) });
      const [x1, x2] = [Math.max(bl, tl.x), Math.min(W - br, tr.x)];
      if (x1 > tl.x || x2 < tr.x || Math.min(tl.y, tr.y) < bt) cuts = [0, 0];
      [tl, tr] = [on(x1), on(x2)];
    }
    const line = lineOf(r, out(tl), out(tr), cuts, layer);
    const z = Number.parseInt(s.zIndex, 10) || 0;
    if (line && (!best || z >= best.z)) best = { line, z };
  }
  return best?.line ?? null;
}

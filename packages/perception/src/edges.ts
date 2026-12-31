import type { Rect2D } from '@pawge/contracts';
import { STAGE_HOST_TAG } from '@pawge/vocab';
import { borderRadius, hasVisualBox, isRendered, parentAcrossShadow } from './classify.js';
import { colorDistance, over, parseColor, type RGBA } from './color.js';
import { COLOR, gradientOf, splitTop, type Spot } from './gradient.js';
import { nativeModals } from './modal.js';
import { arcInset, between, cornerInset, placed, type TopLine } from './model.js';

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
export const VISIBLE_LINE = 5;
/**
 * 访客亲手把宠物放上去的上沿（PageSnapshot.ledges）：宠物自己不去站，访客看得出那儿有一块才会放，
 * 所以浅得多的也认（白底上的 #f6f8fa、#f8f9fa、#f9fafb）；再浅就真的看不出了
 */
export const VISIBLE_LEDGE = 1.8;
/** 照片上面叠一层半透明的色块：照片本身花，差得多一些才分得出 */
const VISIBLE_OVER_PICTURE = 6;
/** 一团光淡到框边还剩一点点：那是光的余晕，不是一道边 */
const VISIBLE_GLOW = 9;
/** 一段上沿隔这么宽取一个点 */
const PROBE_EVERY_PX = 90;
const MIN_PROBES = 3;
const MAX_PROBES = 9;
/** 相邻两点一处看得见、一处看不见：在中间对半问下去，量到只差这么宽为止。那儿多半是另一块的边（卡片盖住了大版块的下沿） */
const CUT_WITHIN_PX = 4;
/** 头一点离这条边的头超过这么远，两头各再问一点（离头这么近）：头上那一截和上面一块同色（深色栏下面接着深色侧栏）时，不能跟着算看得见 */
const END_UNSEEN_PX = 24;
const END_AT_PX = 8;
/** 从边上横穿过去的别的块里最多各加问这么多点 */
const MAX_CROSSING = 6;
/** 取点离边多远：外面贴着一点取（上面那块的下边线紧挨着它，也是一道看得见的边），里面在边线以内取 */
const OUTSIDE_GAP_PX = 1;
const INSIDE_GAP_PX = 1.5;
/** 歪着的边：浏览器按整像素答，边又是斜着穿过去的，退远一点 */
const LEAN_GAP_PX = 2;
/** 侧边：在这几个高度上取点，多数看得见才算墙 */
const SIDE_PROBES = [0.25, 0.5, 0.75] as const;
/** 淡得只剩这么多的图片看不出边 */
const FAINT = 0.15;
/** 虚化超过这么多（px），边就糊得认不出 */
const SOFT_BLUR_PX = 4;
/** 投影不怎么虚化、伸出去不太宽的，是一圈描边；宽的是给整个窗口蒙的一层（`0 0 0 100vmax`），边不在这儿 */
const RING_BLUR_PX = 1;
const RING_MAX_PX = 8;
/**
 * 照片的底常常就是纯白、纯黑（网店的商品图）：挨着差不多的白、黑时，照片和页面之间多半看不出边。
 * 颜色离纯白、纯黑这么近就当作“看不出”，另找描边、投影
 */
const PLAIN_WITHIN = 6;
const WHITE: RGBA = [255, 255, 255, 255];
const BLACK: RGBA = [0, 0, 0, 255];
/** 写在背景照片上的字和外面同色（白页面上的头图写着白字）：字要看得清，照片就不能是那个颜色 */
const SAME_TONE = 20;
const WORDS_ON_PICTURE = 'h1, h2, h3, h4, p, a, button, li';
const WORDS_LOOKED_AT = 6;
/** 看不出内容的图片底下按中灰算 */
const PICTURE_GREY: RGBA = [128, 128, 128, 255];
const NOTHING: RGBA = [0, 0, 0, 0];

/** 看得见的一段段上沿（相对元素框左边） */
export type EdgeRuns = ReadonlyArray<readonly [number, number]>;

/** 上沿让别的东西盖住的一截（相对元素框左边）；`by` 是盖着它的那样东西的框，相对元素框左上角 */
export interface Lid {
  readonly x0: number;
  readonly x1: number;
  readonly by: Rect2D;
}

/** 问一点的答案：边看得见、看不见，或者让别的东西盖住了（那样东西的框，相对元素框左上角） */
type Answer = boolean | Rect2D;

export interface VisibleEdges {
  readonly top: EdgeRuns;
  readonly lids: ReadonlyArray<Lid>;
  readonly left: boolean;
  readonly right: boolean;
}

/**
 * 一个元素核对到哪一点了。问浏览器“这一点叠着什么”不便宜（低端手机、Safari 上一整个元素要好几毫秒），
 * 一片时间不够就停在这儿，下一片接着问。`key` 是取点的位置：框变了、露出的范围变了就从头来。
 * `cuts` 是看得见和看不见的分界量到了哪儿（第几点后面 → 靠里、靠外两个位置）。
 * `last` 是上一回问完的答案：框没变时每回只抽查其中三分之一（`turn` 轮着来），有一处变了才整个重问
 */
export interface ProbeProgress {
  key: string;
  readonly seen: Answer[];
  readonly cuts: Map<number, { yes: number; no: number }>;
  /** 这一回已经看过（或刚量完）的分界 */
  readonly checked: Set<number>;
  last: { readonly key: string; readonly seen: readonly Answer[] } | null;
  turn: number;
}

export function newProgress(): ProbeProgress {
  return { key: '', seen: [], cuts: new Map(), checked: new Set(), last: null, turn: 0 };
}

/** 再核对时每隔这么多点抽一点 */
export const SAMPLE_EVERY = 3;

type Style = CSSStyleDeclaration;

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

/** 元素自己画的底，一层层从下到上；渐变每一点颜色不同，留着到问的时候再算 */
interface Ground {
  readonly layers: ReadonlyArray<RGBA | ((p: Spot | null) => RGBA)>;
  readonly picture: boolean;
  /** 叠在背景图上面的渐变（给照片压暗的那一层） */
  readonly veil: Ground['layers'];
  /** 只有渐变、而且渐变有一头是透明的：一团光，不是一块底 */
  readonly glow: boolean;
}

/**
 * 一层底按 background-clip 只铺到边框里面（padding-box）、内边距里面（content-box）：外面那一圈透出底下的层。
 * 渐变描边就是这么写的：边框透明，白底只铺到内边距，渐变铺满边框那一圈
 */
function clipped(layer: Ground['layers'][number], clip: string, style: Style): Ground['layers'][number] {
  if ((clip !== 'padding-box' && clip !== 'content-box') || (typeof layer !== 'function' && layer[3] === 0)) return layer;
  const inset = (side: Side): number => (Number.parseFloat(style[`border${side}Width`]) || 0) + (clip === 'content-box' ? Number.parseFloat(style[`padding${side}`]) || 0 : 0);
  const [t, r, b, l] = [inset('Top'), inset('Right'), inset('Bottom'), inset('Left')];
  if (t + r + b + l === 0) return layer;
  return (p) => (p !== null && (p.x < l || p.y < t || p.x > p.width - r || p.y > p.height - b) ? NOTHING : typeof layer === 'function' ? layer(p) : layer);
}

/** 元素自己的底：底色加上渐变；`background-clip: text` 的那一层只染字，不画框 */
function groundOf(style: Style): Ground {
  const { backgroundImage: image, backgroundClip: clip } = style;
  const color = parseColor(style.backgroundColor) ?? NOTHING;
  if (image === 'none' || image === '') return { layers: clip.includes('text') ? [] : [clipped(color, clip, style)], picture: false, veil: [], glow: false };
  const layers = splitTop(image);
  // 几层底各铺各的；底色跟着最底下那一层
  const clips = splitTop(clip);
  const clipAt = (i: number): string => clips[i % clips.length] ?? '';
  const under = clipAt(layers.length - 1);
  const flat = under.includes('text') ? NOTHING : color;
  const own: Array<Ground['layers'][number]> = [clipped(flat, under, style)];
  let picture = false;
  let veilFrom = 0;
  let glow = false;
  const sizes = splitTop(style.backgroundSize);
  const repeats = splitTop(style.backgroundRepeat);
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i] ?? '';
    const size = sizes[i % Math.max(1, sizes.length)];
    if (clipAt(i).includes('text')) continue;
    if (layer.includes('gradient(')) {
      if (!fillsBox(size)) continue;
      const g = gradientOf(layer);
      if (!g) continue;
      own.push(clipped((p) => (p === null ? g.average : g.at(p)), clipAt(i), style));
      glow ||= g.fades;
    } else if (layer !== 'none') {
      // 平铺、铺满的才算底；不平铺又没说铺满的多半是角上的小图标
      const repeat = repeats[i % Math.max(1, repeats.length)] ?? '';
      if (size?.includes('cover') === true || (size !== 'auto' && size !== 'auto auto' && fillsBox(size)) || (!repeat.includes('no-repeat') && fillsBox(size))) {
        picture = true;
        veilFrom = own.length;
      }
    }
  }
  return { layers: own, picture, veil: picture ? own.slice(veilFrom) : [], glow: glow && !picture && flat[3] === 0 };
}

/** 底在这一点的颜色；null 取平均 */
function groundAt(g: Ground, p: Spot | null, layers: Ground['layers'] = g.layers): RGBA {
  let color: RGBA = [0, 0, 0, 0];
  for (const layer of layers) color = stack(typeof layer === 'function' ? layer(p) : layer, color);
  return color;
}

function fillOf(style: Style, p: Spot | null): Fill {
  const g = groundOf(style);
  return { color: groundAt(g, p), picture: g.picture };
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

/** 差不多是纯白或者纯黑 */
function plain(c: RGBA): boolean {
  return colorDistance(c, WHITE) < PLAIN_WITHIN || colorDistance(c, BLACK) < PLAIN_WITHIN;
}

type Side = 'Top' | 'Left' | 'Right' | 'Bottom';

function borderOf(style: Style, side: Side): { readonly width: number; readonly color: RGBA } | null {
  const width = Number.parseFloat(style[`border${side}Width`]);
  const kind = style[`border${side}Style`];
  if (!(width > 0) || kind === 'none' || kind === 'hidden') return null;
  const color = parseColor(style[`border${side}Color`]);
  return color && color[3] > 0 ? { width, color } : null;
}

/**
 * 投影在框外紧挨着那条边的地方有多浓（inset 的画在里面，看 inner）。
 * `ring`：其中窄窄一圈、不虚化的（`0 0 0 1.5px`、`outline`），那是拿投影画的描边：它自己和外面分得开就是一道边，
 * 和框里同一个颜色也一样
 */
function shadowAt(style: Style, side: Side): { readonly outer: RGBA; readonly inner: RGBA; readonly ring: RGBA } {
  let outer: RGBA = [0, 0, 0, 0];
  let inner: RGBA = [0, 0, 0, 0];
  let ring: RGBA = [0, 0, 0, 0];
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
      if (!inset && blur <= RING_BLUR_PX && reach >= 0.75 && reach <= RING_MAX_PX) ring = stack(c, ring);
    }
  }
  if (Number.parseFloat(style.outlineWidth) > 0 && style.outlineStyle !== 'none' && Number.parseFloat(style.outlineOffset) < 4) {
    const c = parseColor(style.outlineColor);
    if (c) [outer, ring] = [stack(c, outer), stack(c, ring)];
  }
  return { outer, inner, ring };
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

/** 粗算时沿一条边看这几处：放射的、横着的渐变只有一截看得见 */
const ROUGH_SPOTS = [0.1, 0.3, 0.5, 0.7, 0.9] as const;

export interface BoxSize {
  readonly width: number;
  readonly height: number;
}

/** 紧挨着这条边里面的底色，一处一处；没有渐变、各层铺得一样大的只有一种。有边框的在边框上、边框里面各看一遍：两处铺的可能不是同一层 */
function alongSide(g: Ground, style: Style, side: Side, { width, height }: BoxSize): RGBA[] {
  if (!g.layers.some((l) => typeof l === 'function')) return [groundAt(g, null)];
  const line = Number.parseFloat(style[`border${side}Width`]) || 0;
  return (line > 0 ? [0.5, line + 0.5] : [0.5]).flatMap((d) => ROUGH_SPOTS.map((f) => {
    const x = side === 'Left' ? d : side === 'Right' ? width - d : width * f;
    const y = side === 'Top' ? d : side === 'Bottom' ? height - d : height * f;
    return groundAt(g, { x, y, width, height });
  }));
}

/** 元素自己画出了一个和周围分得开的框：底色、描边、投影里至少有一样看得见 */
export function showsBox(style: Style, under: Under, box: BoxSize, visible: number = VISIBLE_DISTANCE): boolean {
  const g = groundOf(style);
  if (g.picture) return true;
  const base = under ?? PICTURE_GREY;
  const need = under === null ? VISIBLE_OVER_PICTURE : visible;
  const seen = (c: RGBA, on: RGBA): boolean => c[3] > 0 && colorDistance(over(c, on), on) >= need;
  const top = borderOf(style, 'Top');
  // 只有一侧、只有底下一道线的（侧栏的竖线、标题的下划线）上面没有边，不算框
  const s = shadowAt(style, 'Top');
  for (const color of alongSide(g, style, 'Top', box)) {
    if (seen(color, base)) return true;
    const inside = over(color, base);
    if ((top && seen(top.color, inside)) || seen(s.inner, inside)) return true;
  }
  return seen(s.outer, base) || (seen(shadowAt(style, 'Bottom').outer, base) && seen(shadowAt(style, 'Left').outer, base));
}

/** showsBox 的框：两侧、下沿各自有没有画出来。只有顶上一道线的条目、分节，下面和两边都是空的 */
export function drawnEdges(style: Style, under: Under, box: BoxSize, visible: number = VISIBLE_DISTANCE): { readonly sides: boolean; readonly bottom: boolean } {
  const g = groundOf(style);
  if (g.picture) return { sides: true, bottom: true };
  const base = under ?? PICTURE_GREY;
  const need = under === null ? VISIBLE_OVER_PICTURE : visible;
  const seen = (c: RGBA, on: RGBA): boolean => c[3] > 0 && colorDistance(over(c, on), on) >= need;
  const at = (side: Side): boolean => {
    const line = borderOf(style, side);
    const s = shadowAt(style, side);
    if (seen(s.outer, base)) return true;
    return alongSide(g, style, side, box).some((color) => {
      const inside = over(color, base);
      return seen(inside, base) || (line !== null && seen(line.color, inside)) || seen(s.inner, inside);
    });
  };
  return { sides: at('Left') || at('Right'), bottom: at('Bottom') };
}

/** 没有底色、两侧也没有边，只在底下画了一道看得见的线：手机上一行行隔开的表格、列表、带下划线的标题，线就画在下边框上 */
export function underlined(style: Style, under: Under, box: BoxSize): boolean {
  if (borderOf(style, 'Bottom') === null) return false;
  const drawn = drawnEdges(style, under, box, VISIBLE_LINE);
  return drawn.bottom && !drawn.sides;
}

interface Paint {
  readonly color: RGBA;
  /** 露在最上面的是一张图（看不出画的什么）：图片元素，或者铺着背景图的框 */
  readonly picture: Element | null;
}

/** 底色、描边常常画在伪元素上的控件（一层按下去会动的底、一圈渐变边）。别的元素不看：问伪元素的样式要花钱 */
const COATED = 'button, a, summary, label, [role="button"], [role="link"], [role="tab"]';
/** 伪元素四边离控件的框不到这么远（px）就算铺满；往下、往两侧多伸出去一些也算（底下露出一截厚度的按钮） */
const COAT_WITHIN_PX = 4;
const COAT_BEYOND_PX = 16;
/** 平行四边形的底色，上边最多往旁边错开这么多 */
const COAT_SKEW_PX = 12;
/** 淡得只剩这么点的多半是鼠标移上去才变实的那一层 */
export const COAT_OPACITY = 0.9;

/** 占到窗口这么大（宽、高各自的比例）就是铺满窗口的一层：弹窗的暗幕、全屏的菜单 */
const SPANS_WINDOW = 0.85;
/** 铺满窗口的那一层实到这个份上才算盖住了底下的边；淡一点的暗幕只是把整页压暗，边还看得见 */
const CURTAIN_OPACITY = 0.75;
/** 毛玻璃把后面糊到这个份上（px）就认不出边了，它自己多淡都一样 */
const FROST_PX = 3;

export const px = (v: string): number => Number.parseFloat(v) || 0;
/** translate、rotate、scale 这三个单独的属性没写；旧内核不认识它们，读出来是空的 */
export const unset = (v: string | undefined): boolean => v === undefined || v === '' || v === 'none';

/** 伪元素连内边距、边框多宽多高 */
export function pseudoSize(s: Style): { readonly w: number; readonly h: number } {
  const out = s.boxSizing === 'border-box' ? 0 : 1;
  return {
    w: px(s.width) + out * (px(s.paddingLeft) + px(s.paddingRight) + px(s.borderLeftWidth) + px(s.borderRightWidth)),
    h: px(s.height) + out * (px(s.paddingTop) + px(s.paddingBottom) + px(s.borderTopWidth) + px(s.borderBottomWidth)),
  };
}

/** 里面 z-index 为负的东西只垫到它自己的底上，不会垫到它后面去 */
function stacks(el: Element, s: Style, styleOf: (e: Element) => Style): boolean {
  // 没定位的写了 z-index 也不算数，除非排在弹性盒、网格里
  const raised = s.zIndex !== 'auto' && (s.position !== 'static' || (el.parentElement !== null && /flex|grid/.test(styleOf(el.parentElement).display)));
  return s.position === 'fixed' || s.position === 'sticky' || raised || Number.parseFloat(s.opacity) < 1 || s.transform !== 'none' || s.filter !== 'none' || s.isolation === 'isolate' || /transform|opacity/.test(s.willChange);
}

function frosted(style: Style): boolean {
  const filter = style.getPropertyValue('backdrop-filter') || style.getPropertyValue('-webkit-backdrop-filter');
  return Number(/\bblur\(([\d.]+)px\)/.exec(filter)?.[1] ?? 0) >= FROST_PX;
}

/** 铺着一整块实色（没有图，也不是渐变） */
export function solidGround(style: Style): boolean {
  const g = groundOf(style);
  return !g.picture && !g.layers.some((l) => typeof l === 'function') && groundAt(g, null)[3] >= 200;
}

/** 垫到外面哪一层实底的后面去了：画了也看不见 */
export function buried(el: Element, style: Style, styleOf: (e: Element) => Style): boolean {
  if (stacks(el, style, styleOf)) return false;
  for (let cur = parentAcrossShadow(el); cur && cur !== el.ownerDocument.body; cur = parentAcrossShadow(cur)) {
    const s = styleOf(cur);
    if (stacks(cur, s, styleOf)) return false; // 它自己的底再实也垫在里面的底下
    const g = groundOf(s);
    if (g.picture || groundAt(g, null)[3] >= 128) return true;
  }
  return false;
}

/**
 * 控件自己什么也没画，底色、描边画在铺满它的 ::before / ::after 上：画着的那一层的样式，照它认这个框。
 * 还没画出来的（鼠标移上去才铺开、才变实的那一层）、只占一条的（下划线）、垫到外面那层底后面去的不算；没有这样一层返回 null
 */
export function coatOf(el: Element, style: Style, styleOf: (e: Element) => Style): Style | null {
  if (style.position === 'static' || !el.matches(COATED) || hasVisualBox(style)) return null;
  const win = el.ownerDocument.defaultView;
  const { offsetWidth: width = 0, offsetHeight: height = 0 } = el as Partial<HTMLElement>;
  for (const which of ['::after', '::before']) {
    const s = win?.getComputedStyle(el, which);
    if (!s || s.content === 'none' || s.content === 'normal' || s.position !== 'absolute' || !isRendered(s) || !hasVisualBox(s) || Number.parseFloat(s.opacity) < COAT_OPACITY) continue;
    // 裁过、蒙过、转过的说不准画在哪儿（翻到侧面去的一点也看不见）：不认
    if (s.clipPath !== 'none' || maskOf(s) !== '' || s.transform.startsWith('matrix3d') || !unset(s.rotate)) continue;
    // 位置从控件的内边距算起；缩放、挪动按中心算
    const { w, h } = pseudoSize(s);
    const m = /^matrix\(([^)]*)\)$/.exec(s.transform)?.[1]?.split(',').map(Number) ?? [1, 0, 0, 1, 0, 0];
    // 上边歪着的一块：看得见的上沿不是控件的上边，照标签认（lean.ts labelTop）。只往旁边斜的（平行四边形的按钮）上边还是平的，
    // 斜得太多、上边整个错到旁边去的也照标签认
    if (Math.abs(m[1] ?? 0) > 1e-3 || Math.abs((m[2] ?? 0) * px(s.transformOrigin.split(' ')[1] ?? '')) > COAT_SKEW_PX) continue;
    const [kx, ky] = (unset(s.scale) ? '1' : s.scale).split(' ').map(Number);
    const [w1, h1] = [w * Math.abs(m[0] ?? 1) * (kx ?? 1), h * Math.abs(m[3] ?? 1) * (ky ?? kx ?? 1)];
    const [tx = '0', ty = '0'] = unset(s.translate) ? [] : s.translate.split(' ');
    const by = (v: string, size: number): number => (v.endsWith('%') ? (px(v) / 100) * size : px(v));
    const x = px(style.borderLeftWidth) + px(s.left) + px(s.marginLeft) + (m[4] ?? 0) + by(tx, w) + (w - w1) / 2;
    const y = px(style.borderTopWidth) + px(s.top) + px(s.marginTop) + (m[5] ?? 0) + by(ty, h) + (h - h1) / 2;
    const beyond = [-x, x + w1 - width, y + h1 - height];
    if (Math.abs(y) > COAT_WITHIN_PX || Math.min(...beyond) < -COAT_WITHIN_PX || Math.max(...beyond) > COAT_BEYOND_PX) continue;
    if (Number.parseInt(s.zIndex, 10) < 0 && buried(el, style, styleOf)) continue;
    return s;
  }
  return null;
}

/** 蒙版一层：沿着 `dir` 方向，走到百分之几（或几像素）透出多少 */
interface MaskLayer {
  readonly dir: 'top' | 'bottom' | 'left' | 'right';
  readonly stops: ReadonlyArray<{ readonly at: number; readonly px: boolean; readonly alpha: number }>;
}

/** 旧一点的 Safari 只认带前缀的，不带前缀的读出来是空的 */
export function maskOf(style: Style): string {
  const m = style.getPropertyValue('mask-image') || style.getPropertyValue('-webkit-mask-image');
  return m === '' || /^none(?:,\s*none)*$/.test(m) ? '' : m;
}

const MASK_DIRS: Readonly<Record<string, MaskLayer['dir']>> = { 'to top': 'top', '0deg': 'top', 'to right': 'right', '90deg': 'right', 'to bottom': 'bottom', '180deg': 'bottom', 'to left': 'left', '270deg': 'left' };

/** 横着竖着淡出的蒙版读得出哪儿透、哪儿不透；放射的、斜的、图片的读不出，返回 null */
export function maskLayers(mask: string): MaskLayer[] | null {
  const out: MaskLayer[] = [];
  for (const layer of splitTop(mask)) {
    const body = /^linear-gradient\((.*)\)$/s.exec(layer)?.[1];
    if (body === undefined) return null;
    const parts = splitTop(body);
    const head = parts[0] ?? '';
    const turned = /^(?:to |-?[\d.]+(?:deg|rad|turn))/.test(head);
    const dir = turned ? MASK_DIRS[head] : 'bottom';
    if (!dir) return null;
    const stops: Array<{ at: number | null; px: boolean; alpha: number }> = [];
    for (const part of turned ? parts.slice(1) : parts) {
      const c = parseColor(part.match(COLOR)?.[0] ?? '');
      const rest = [...part.replace(COLOR, '').matchAll(/(-?[\d.]+)(%|px)/g)];
      if (!c || /calc\(/.test(part)) return null;
      if (rest.length === 0) stops.push({ at: null, px: false, alpha: c[3] / 255 });
      for (const [, v, unit] of rest) stops.push({ at: Number(v) / (unit === '%' ? 100 : 1), px: unit === 'px', alpha: c[3] / 255 });
    }
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last || stops.length < 2) return null;
    first.at ??= 0;
    if (last.at === null) [last.at, last.px] = [1, false];
    // 中间没写位置的色标平均分在前后两个之间；单位混着写就不猜了
    for (let i = 1; i < stops.length - 1; i++) {
      const s = stops[i];
      if (!s || s.at !== null) continue;
      const a = stops[i - 1];
      const j = stops.findIndex((q, k) => k > i && q.at !== null);
      const b = stops[j];
      if (!a || a.at === null || !b || b.at === null || a.px !== b.px) return null;
      [s.at, s.px] = [a.at + (b.at - a.at) / (j - i + 1), a.px];
    }
    out.push({ dir, stops: stops.map((q) => ({ at: q.at ?? 0, px: q.px, alpha: q.alpha })) });
  }
  return out;
}

/** 蒙版在这一点透出多少；几层叠着的取最不透的那层 */
function maskAlpha(layers: readonly MaskLayer[], r: DOMRect, x: number, y: number): number {
  let out = 1;
  for (const { dir, stops } of layers) {
    const size = dir === 'top' || dir === 'bottom' ? r.height : r.width;
    const d = dir === 'top' ? r.bottom - y : dir === 'bottom' ? y - r.top : dir === 'left' ? r.right - x : x - r.left;
    let a = stops[0]?.alpha ?? 1;
    let from = -Infinity;
    for (const q of stops) {
      const at = Math.max(from, q.px ? q.at : q.at * size);
      if (d < at) {
        if (from > -Infinity) a += (q.alpha - a) * ((d - from) / (at - from));
        break;
      }
      [a, from] = [q.alpha, at];
    }
    out = Math.min(out, a);
  }
  return out;
}

/** 图片右下左上都画满：照片格式、裁切铺满的、被切了圆角的；四周可能透明的插图、图标不算 */
export function fullyPainted(el: Element, style: Style): boolean {
  const tag = el.tagName.toUpperCase();
  if (tag === 'VIDEO') return true;
  // 矢量图当背景的多半是四周透明的光斑、波浪
  if (tag !== 'IMG') return style.backgroundSize.includes('cover') && !/\.svg\b|^url\("?data:image\/svg/i.test(style.backgroundImage);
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

/** 图片、视频按比例缩进框里（object-fit: contain 等）时真正画到的范围。视频自己铺了底、还停在封面上的（封面多大读不到）按整个框 */
function paintedBox(el: Element, style: Style, r: Omit<DOMRect, 'x' | 'y' | 'toJSON'>): { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number } {
  const tag = el.tagName.toUpperCase();
  const img = el as Partial<Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>>;
  const video = tag === 'VIDEO' && (parseColor(style.backgroundColor)?.[3] ?? 0) < 128 ? (el as HTMLVideoElement) : null;
  const shown = video && (video.currentTime > 0 || !video.hasAttribute('poster')) ? video : null;
  const nw = shown?.videoWidth ?? img.naturalWidth ?? 0;
  const nh = shown?.videoHeight ?? img.naturalHeight ?? 0;
  if ((tag !== 'IMG' && tag !== 'VIDEO') || nw === 0 || nh === 0 || !['contain', 'scale-down', 'none'].includes(style.objectFit)) return { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
  let k = Math.min(r.width / nw, r.height / nh);
  if (style.objectFit !== 'contain') k = Math.min(1, k);
  const w = nw * k;
  const h = nh * k;
  return { x0: r.left + (r.width - w) / 2, x1: r.left + (r.width + w) / 2, y0: r.top + (r.height - h) / 2, y1: r.top + (r.height + h) / 2 };
}

/** 另一个页面，里面有什么从外面读不到 */
export const EMBEDS: ReadonlySet<string> = new Set(['IFRAME', 'OBJECT', 'EMBED']);

/** 这一点上最靠前的元素，宠物自己的那一层不算（菜单开着、宠物站在 iframe 前面时，它在最上面） */
export function topmostAt(doc: Document, x: number, y: number): Element | null {
  const el = doc.elementFromPoint(x, y);
  return el?.localName === STAGE_HOST_TAG ? doc.elementsFromPoint(x, y).find((e) => e.localName !== STAGE_HOST_TAG) ?? null : el;
}

/** 浏览器自己画的控件：进度条、刻度条、带控制条的音频，样式里看不出框，但一直看得见 */
export function selfDrawn(el: Element): boolean {
  return /^(?:PROGRESS|METER)$/.test(el.tagName) || (el.tagName === 'AUDIO' && (el as HTMLAudioElement).controls);
}

/** 视频这会儿画着东西：有封面、有控制条，或者已经载到能显示的一帧；都没有的是透明的一块空白 */
function videoShows(el: HTMLVideoElement): boolean {
  return el.hasAttribute('poster') || el.controls || el.readyState >= 2;
}

/** 没画框的图、视频，这会儿看不出上沿：四周透明的插图、还没载好的 */
function blank(el: Element, style: Style): boolean {
  const tag = el.tagName.toUpperCase();
  return (tag === 'IMG' && !fullyPainted(el, style)) || (tag === 'VIDEO' && !videoShows(el as HTMLVideoElement));
}

const SIDES = ['Top', 'Bottom', 'Left', 'Right'] as const;

/** 沿着一条边从左到右取的点；`own` 是隔一段取一个的那些，其余是为了两头、为了横穿过去的别的块加问的 */
interface Row {
  readonly xs: readonly number[];
  readonly own: readonly boolean[];
}

function rowOf(x0: number, x1: number, crossing: readonly number[]): Row {
  const n = Math.min(MAX_PROBES, Math.max(MIN_PROBES, Math.round((x1 - x0) / PROBE_EVERY_PX)));
  const cell = (x1 - x0) / n;
  const all = Array.from({ length: n }, (_, i) => ({ x: x0 + cell * (i + 0.5), own: true }));
  if (cell / 2 > END_UNSEEN_PX) all.push({ x: x0 + END_AT_PX, own: false }, { x: x1 - END_AT_PX, own: false });
  for (const x of crossing) {
    if (all.length >= n + 2 + MAX_CROSSING) break;
    if (x > x0 && x < x1 && all.every((p) => Math.abs(p.x - x) > CUT_WITHIN_PX * 2)) all.push({ x, own: false });
  }
  all.sort((p, q) => p.x - q.x);
  return { xs: all.map((p) => p.x), own: all.map((p) => p.own) };
}

/** 一点一点的结果连成一段段：两头一直算到画出来的边 `from`、`to`（圆角由台面几何另外缩进），中间断在量到的分界上 */
function runsOf(seen: readonly Answer[], cuts: ProbeProgress['cuts'], from: number, to: number): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const [i, hit] of seen.entries()) {
    if (hit !== true) continue;
    const b = i === seen.length - 1 ? to : (cuts.get(i)?.yes ?? to);
    const last = runs[runs.length - 1];
    if (last && seen[i - 1] === true) last[1] = b;
    else runs.push([i === 0 ? from : (cuts.get(i - 1)?.yes ?? from), b]);
  }
  return runs;
}

/**
 * 让别的东西盖住的几截：挨着看得见的那一头就到那儿为止（和 runsOf 的一段接得上，中间不留缝），两样东西挨着的从中间分开；
 * 同一样东西盖着的连成一截
 */
function lidsOf(seen: readonly Answer[], xs: readonly number[], cuts: ProbeProgress['cuts'], from: number, to: number): Lid[] {
  const lids: Lid[] = [];
  const between = (i: number): number => cuts.get(i)?.yes ?? ((xs[i] ?? from) + (xs[i + 1] ?? to)) / 2;
  for (const [i, by] of seen.slice(0, xs.length).entries()) {
    if (typeof by === 'boolean') continue;
    const [x0, x1] = [i === 0 ? from : between(i - 1), i === xs.length - 1 ? to : between(i)];
    const last = lids[lids.length - 1];
    if (last && typeof seen[i - 1] === 'object' && sameBox(last.by, by)) lids[lids.length - 1] = { ...last, x1 };
    else lids.push({ x0, x1, by });
  }
  return lids;
}

function sameBox(a: Rect2D, b: Rect2D): boolean {
  return Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;
}

function sameAnswer(a: Answer, b: Answer): boolean {
  return typeof a === 'object' && typeof b === 'object' ? sameBox(a, b) : a === b;
}

const NO_EDGES: VisibleEdges = Object.freeze({ top: [], lids: [], left: false, right: false });

/** 元素自己画的底和四边 */
interface Look {
  readonly ground: Ground;
  readonly picture: boolean;
  /** 虚化（filter: blur，连同祖先的）几像素：边糊开了 */
  readonly blur: number;
  /** 毛玻璃（backdrop-filter: blur）：底下的边糊成一片 */
  readonly frosted: boolean;
  readonly radius: number;
  readonly borders: ReadonlyArray<{ readonly side: Side; readonly width: number; readonly color: RGBA }>;
}

/** 一条歪着的上沿：在 x 处它的上边在哪儿 */
interface Lean {
  readonly el: Element;
  readonly left: number;
  readonly right: number;
  readonly height: number;
  readonly yAt: (x: number) => number;
  /** 画在伪元素上、又不接鼠标的：伸出字框外面的那一截浏览器报不出来 */
  readonly ghost: boolean;
}

interface ProbePoint {
  readonly side: Side;
  readonly out: { readonly x: number; readonly y: number };
  readonly inside: { readonly x: number; readonly y: number };
  readonly line: { readonly x: number; readonly y: number };
}

/** `e` 就是 `el`，或者在它里面（穿过 shadow） */
function within(e: Element, el: Element): boolean {
  for (let cur: Element | null = e; cur; cur = parentAcrossShadow(cur)) if (cur === el) return true;
  return false;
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
  readonly #blurs = new Map<Element, number>();
  readonly #masks = new Map<Element, ReadonlyArray<{ readonly el: Element; readonly layers: readonly MaskLayer[] | null }>>();
  readonly #looks = new Map<Element, Look | null>();
  readonly #letters = new Map<Element, RGBA[]>();
  readonly #faces = new Map<Element, Style>();
  readonly #inert = new Map<Element, boolean>();
  #modals: readonly Element[] | null = null;
  /** 正在核对的那条歪着的上沿：在 x 处它的上边在哪儿 */
  #lean: Lean | null = null;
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
   * `clip`：祖先裁剪后看得见的范围；`boxed`：扫描时粗算它自己画了框；`sides`：要不要也看两侧；
   * `crossing`：别的块横穿这条边的地方（视口坐标），窄窄一块盖在两个取点中间也要问到。
   * 上沿不在画面里时返回 null（这会儿答不出）；每问完一点看一眼 `late`，时间用完返回 'more'，下回带着同一个 `progress` 接着来
   */
  probe(
    el: Element,
    clip: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
    vp: { readonly width: number; readonly height: number },
    boxed: boolean,
    sides: boolean,
    crossing: readonly number[],
    progress: ProbeProgress,
    late: () => boolean,
  ): VisibleEdges | 'more' | null {
    const r = this.#rect(el);
    const style = this.#face(el);
    const painted = paintedBox(el, style, r);
    if (r.top - OUTSIDE_GAP_PX < 0 || r.top + INSIDE_GAP_PX >= vp.height) return null;
    // 图片按比例缩在框里，真正的上沿比框低：框的上沿是空的
    if (painted.y0 - r.top > 3) return NO_EDGES;
    const inset = cornerInset(borderRadius(style, r.width, r.height));
    const x0 = Math.max(painted.x0 + inset, clip.x, 0);
    const x1 = Math.min(painted.x1 - inset, clip.x + clip.width, vp.width);
    if (x1 - x0 < 4) return null;
    const row = rowOf(x0, x1, crossing);
    const n = row.xs.length;
    const border = borderOf(style, 'Top')?.width ?? 0;
    const inside = Math.min(r.top + border + INSIDE_GAP_PX, r.top + Math.max(0.5, r.height - 0.5), vp.height - 1);
    const left = sides ? this.#sidePoints(style, r, 'Left', clip, vp) : [];
    const right = sides ? this.#sidePoints(style, r, 'Right', clip, vp) : [];
    const at = (x: number): ProbePoint => ({ side: 'Top', out: { x, y: r.top - OUTSIDE_GAP_PX }, inside: { x, y: inside }, line: { x, y: r.top + 0.5 } });
    const test = (p: ProbePoint): Answer => this.#answer(el, style, p);
    const seen = this.#ask(test, [...row.xs.map(at), ...left, ...right], [x0 - r.left, x1 - r.left, r.width, r.height, ...row.xs.map((x) => x - r.left)], progress, late);
    if (seen === 'more' || !this.#cut(test, row.xs, seen, at, r.left, progress, late)) return 'more';
    const runs = runsOf(seen.slice(0, n), progress.cuts, painted.x0 - r.left, painted.x1 - r.left);
    const lids = lidsOf(seen, row.xs.map((x) => x - r.left), progress.cuts, painted.x0 - r.left, painted.x1 - r.left);
    // 自己没画框、靠里面的东西显出边来的（表格、插图）：大半条都有才算，零星碰上一根线条的不算。让菜单盖住的那些点不算在内：
    // 不为菜单盖了一半，露着的另一半也不认了
    const bare = row.own.map((own, i) => own && typeof seen[i] === 'boolean');
    const hits = bare.filter((own, i) => own && seen[i] === true).length;
    if (!boxed && hits < bare.filter(Boolean).length * 0.6) runs.length = 0;
    // 自己没画框的两侧要从上到下都看得见：只有一截是里面那张卡片的边，别的地方是空的，爬上去就是爬一堵看不见的墙
    const wall = (from: number, count: number): boolean => seen.slice(from, from + count).filter((v) => v === true).length >= (boxed ? 2 : Math.max(2, count));
    return { top: runs, lids, left: wall(n, left.length), right: wall(n + left.length, right.length) };
  }

  /** 只核对下沿：大图、整段底色的下边缘和下面那一段分得开吗。`top` 里是看得见的那几段下沿 */
  foot(el: Element, clip: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, vp: { readonly width: number; readonly height: number }, crossing: readonly number[], progress: ProbeProgress, late: () => boolean): VisibleEdges | 'more' | null {
    const r = this.#rect(el);
    const style = this.#face(el);
    const painted = paintedBox(el, style, r);
    if (r.bottom - INSIDE_GAP_PX < 0 || r.bottom + OUTSIDE_GAP_PX >= vp.height) return null;
    // 被外层裁掉了，或者图片按比例缩在框里、真正的下沿比框高
    if (r.bottom > clip.y + clip.height + 0.5 || r.bottom - painted.y1 > 3) return NO_EDGES;
    // 接着问上一片没问完的点时不再看一遍
    if (progress.seen.length === 0 && this.#fadesOut(el, style)) return NO_EDGES;
    const inset = cornerInset(borderRadius(style, r.width, r.height));
    const x0 = Math.max(painted.x0 + inset, clip.x, 0);
    const x1 = Math.min(painted.x1 - inset, clip.x + clip.width, vp.width);
    if (x1 - x0 < 4) return null;
    const { xs } = rowOf(x0, x1, crossing);
    const border = borderOf(style, 'Bottom')?.width ?? 0;
    const at = (x: number): ProbePoint => ({ side: 'Bottom', out: { x, y: r.bottom + OUTSIDE_GAP_PX }, inside: { x, y: r.bottom - border - INSIDE_GAP_PX }, line: { x, y: r.bottom - 0.5 } });
    const test = (p: ProbePoint): Answer => this.#answer(el, style, p);
    const seen = this.#ask(test, xs.map(at), [x0 - r.left, x1 - r.left, r.width, r.height, ...xs.map((x) => x - r.left)], progress, late);
    if (seen === 'more' || !this.#cut(test, xs, seen, at, r.left, progress, late)) return 'more';
    const [from, to] = [painted.x0 - r.left, painted.x1 - r.left];
    return { top: runsOf(seen, progress.cuts, from, to), lids: lidsOf(seen, xs.map((x) => x - r.left), progress.cuts, from, to), left: false, right: false };
  }

  /**
   * 只有访客放才站的上沿（PageSnapshot.ledges）哪几段看得见，`foot` 是页头那样的条的下沿。比台面松：
   * 颜色浅一点也认（VISIBLE_LEDGE），满幅的照片、视频不问和外面是不是一个颜色。
   * 两种只问露没露在最上面：嵌进来的页面里、浏览器自己画的进度条里画了什么读不到；钉在窗口上的（`pinned`：页头、角上的提示）
   * 底下滚过什么颜色一直在变，扫描时已经看过它画了框，不能因为正好经过一块同色的就当它没了。
   * `line`：上沿不在元素框的上边（歪着放的、底色画在伪元素上的标签），沿着那条线取点
   */
  ledge(
    el: Element,
    clip: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
    vp: { readonly width: number; readonly height: number },
    how: { readonly foot: boolean; readonly boxed: boolean; readonly pinned: boolean; readonly line: TopLine | null },
    crossing: readonly number[],
    progress: ProbeProgress,
    late: () => boolean,
  ): Pick<VisibleEdges, 'top' | 'lids'> | 'more' | null {
    if (how.line) return this.#leaning(el, clip, vp, how.line, how, crossing, progress, late);
    const r = this.#rect(el);
    const style = this.#face(el);
    const [y, away] = how.foot ? [r.bottom, 1] : [r.top, -1];
    const [near, far] = [y + away * OUTSIDE_GAP_PX, y - away * INSIDE_GAP_PX];
    if (Math.min(near, far) < 0 || Math.max(near, far) >= vp.height) return null;
    if (!how.boxed && blank(el, style)) return NO_EDGES;
    const painted = paintedBox(el, style, r);
    if (how.foot ? r.bottom > clip.y + clip.height + 0.5 : painted.y0 - r.top > 3) return NO_EDGES;
    const inset = arcInset(borderRadius(style, r.width, r.height));
    const x0 = Math.max(painted.x0 + inset, clip.x, 0);
    const x1 = Math.min(painted.x1 - inset, clip.x + clip.width, vp.width);
    if (x1 - x0 < 4) return NO_EDGES;
    const { xs } = rowOf(x0, x1, crossing);
    const border = borderOf(style, how.foot ? 'Bottom' : 'Top')?.width ?? 0;
    const depth = Math.min(border + INSIDE_GAP_PX, Math.max(0.5, r.height - 0.5));
    const at = (x: number): ProbePoint => ({ side: how.foot ? 'Bottom' : 'Top', out: { x, y: near }, inside: { x, y: y - away * depth }, line: { x, y: y - away * 0.5 } });
    const trusted = this.#trusted(el, how.pinned);
    const test = (p: ProbePoint): Answer => (trusted ? this.#onTop(el, p.inside.x, p.inside.y) : this.#answer(el, style, p, true));
    const seen = this.#ask(test, xs.map(at), [x0 - r.left, x1 - r.left, r.width, r.height, ...xs.map((x) => x - r.left)], progress, late);
    if (seen === 'more' || !this.#cut(test, xs, seen, at, r.left, progress, late)) return 'more';
    const [from, to] = [painted.x0 - r.left, painted.x1 - r.left];
    return { top: runsOf(seen, progress.cuts, from, to), lids: lidsOf(seen, xs.map((x) => x - r.left), progress.cuts, from, to) };
  }

  /** 只问它露没露在最上面，不问颜色的（见 `ledge`） */
  #trusted(el: Element, pinned: boolean): boolean {
    return EMBEDS.has(el.tagName.toUpperCase()) || selfDrawn(el) || (pinned && this.#look(el)?.picture !== true);
  }

  /** 沿着歪着的上沿一点一点问：每一点把它当成一个上边正好在那儿的正的框（#lean），其余和 `ledge` 一样 */
  #leaning(
    el: Element,
    clip: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
    vp: { readonly width: number; readonly height: number },
    line: TopLine,
    how: { readonly boxed: boolean; readonly pinned: boolean },
    crossing: readonly number[],
    progress: ProbeProgress,
    late: () => boolean,
  ): Pick<VisibleEdges, 'top' | 'lids'> | 'more' | null {
    const r = this.#rect(el);
    const on = placed(line, r);
    const yAt = (x: number): number => on.y0 + ((x - on.x0) / (on.x1 - on.x0)) * (on.y1 - on.y0);
    const style = line.layer === null ? this.#face(el) : this.#win.getComputedStyle(el, line.layer);
    let [x0, x1] = [on.x0 - r.left, on.x1 - r.left];
    if (!how.boxed) {
      if (blank(el, style)) return NO_EDGES;
      // 图片按比例缩在框里：没歪的时候空着哪儿，歪着也是
      const { offsetWidth: width, offsetHeight: height } = el as HTMLElement;
      const painted = paintedBox(el, style, { left: 0, right: width, top: 0, bottom: height, width, height });
      if (painted.y0 > 3) return NO_EDGES;
      [x0, x1] = [x0 + ((x1 - x0) * painted.x0) / width, x0 + ((x1 - x0) * painted.x1) / width];
    }
    const border = borderOf(style, 'Top')?.width ?? 0;
    const [left, right] = [Math.max(r.left + x0, clip.x, 0), Math.min(r.left + x1, clip.x + clip.width, vp.width)];
    if (right - left < 4) return NO_EDGES;
    // 一头伸到窗口上下边外面去的，和左右一样只问露着的那一截
    const shown = between(on, LEAN_GAP_PX, vp.height - LEAN_GAP_PX - border);
    const [from, to] = [Math.max(left, shown[0]), Math.min(right, shown[1])];
    if (to - from < 4) return null;
    const { xs } = rowOf(from, to, crossing);
    const at = (x: number): ProbePoint => ({ side: 'Top', out: { x, y: yAt(x) - LEAN_GAP_PX }, inside: { x, y: yAt(x) + border + LEAN_GAP_PX }, line: { x, y: yAt(x) + 0.5 } });
    // 问它的时候照伪元素那一层的样式、那条线算；问完换回来，别的元素还要照它平常的样子看
    const known = [this.#faces.get(el), this.#looks.get(el)] as const;
    this.#faces.set(el, style);
    this.#looks.delete(el);
    this.#lean = { el, left: r.left + x0, right: r.left + x1, height: r.height, yAt, ghost: line.layer !== null && style.pointerEvents === 'none' };
    try {
      const trusted = this.#trusted(el, how.pinned);
      const test = (p: ProbePoint): Answer => (trusted ? this.#onTop(el, p.inside.x, p.inside.y) : this.#answer(el, style, p, true));
      const seen = this.#ask(test, xs.map(at), [x0, x1, r.width, r.height, ...xs.map((x) => x - r.left)], progress, late);
      if (seen === 'more' || !this.#cut(test, xs, seen, at, r.left, progress, late)) return 'more';
      return { top: runsOf(seen, progress.cuts, x0, x1), lids: lidsOf(seen, xs.map((x) => x - r.left), progress.cuts, x0, x1) };
    } finally {
      this.#lean = null;
      if (known[0]) this.#faces.set(el, known[0]);
      else this.#faces.delete(el);
      if (known[1] !== undefined) this.#looks.set(el, known[1]);
      else this.#looks.delete(el);
    }
  }

  /** 这一点上露在最外面的是它吗：盖在上面的只有透明的、淡淡的（整张卡片的链接、播放器的浮层）就算 */
  #onTop(el: Element, x: number, y: number): Answer {
    const over = this.#overAt(this.#stack(x, y, el), el, x, y);
    return over === null ? this.#alpha(el, x, y) >= FAINT : over !== undefined && this.#lid(over, el, x, y);
  }

  /** 这一点上盖着它的是谁：null 是它（或它里面的东西）自己露在外面，undefined 是这一点上根本没有它 */
  #overAt(stack: readonly Element[], el: Element, x: number, y: number): Element | null | undefined {
    for (const e of stack) {
      if (within(e, el)) return null;
      if (this.#solid(e, x, y)) return e;
    }
    return undefined;
  }

  /**
   * 它在这一点画着看不透的东西；透明的（铺满整块的链接、opacity: 0 的输入框）、淡淡的不算。
   * 点在它框外的也不算：浏览器把 <dialog> 四周的暗幕也报成它自己
   */
  #solid(el: Element, x: number, y: number): boolean {
    const look = this.#look(el);
    const r = this.#rect(el);
    if (!look || x < r.left || x > r.right || y < r.top || y > r.bottom) return false;
    if (look.frosted) return this.#fade(el) >= 0.5;
    const own = look.picture ? 255 : groundAt(look.ground, { x: x - r.left, y: y - r.top, width: r.width, height: r.height })[3];
    return own * this.#alpha(el, x, y) >= (this.#spans(el) ? CURTAIN_OPACITY * 255 : 128);
  }

  #spans(el: Element): boolean {
    const r = this.#rect(el);
    return r.width >= this.#win.innerWidth * SPANS_WINDOW && r.height >= this.#win.innerHeight * SPANS_WINDOW;
  }

  /**
   * 盖着 el 的那样东西整个有多大：点到的多半是菜单里的一项，往外找到盖着这一点的最外一层画着底的（装着 el 的不算，
   * 弹窗停在板子上，不算外面铺满窗口的暗幕）。相对 el 的左上角
   */
  #lid(over: Element, el: Element, x: number, y: number): Rect2D {
    let r = this.#rect(over);
    for (let up = parentAcrossShadow(over); up && !within(el, up); up = parentAcrossShadow(up)) if (this.#solid(up, x, y)) r = this.#rect(up);
    const own = this.#rect(el);
    return { x: r.left - own.left, y: r.top - own.top, width: r.width, height: r.height };
  }

  /**
   * 看得见的一截到哪儿为止：相邻两点答案不一样，就在中间对半问下去。只按取点的疏密算会差出大半个身子，
   * 宠物会沿着大版块的下沿走进盖住它的卡片里。量过的留着，下回只看一眼分界两边还对不对；时间用完返回 false
   */
  #cut(test: (p: ProbePoint) => Answer, xs: readonly number[], seen: readonly Answer[], at: (x: number) => ProbePoint, left: number, progress: ProbeProgress, late: () => boolean): boolean {
    const ask = (x: number): boolean => test(at(x + left)) === true;
    for (let i = 0; i < xs.length - 1; i++) {
      if ((seen[i] === true) === (seen[i + 1] === true)) {
        progress.cuts.delete(i);
        continue;
      }
      const [a, b] = [(xs[i] ?? 0) - left, (xs[i + 1] ?? 0) - left];
      const fresh = seen[i] === true ? { yes: a, no: b } : { yes: b, no: a };
      let cut = progress.cuts.get(i);
      if (!progress.checked.has(i)) {
        if (!cut || !ask(cut.yes) || ask(cut.no)) progress.cuts.set(i, (cut = fresh));
        progress.checked.add(i);
        if (late()) return false;
      }
      if (!cut) continue;
      while (Math.abs(cut.yes - cut.no) > CUT_WITHIN_PX) {
        const mid = (cut.yes + cut.no) / 2;
        if (ask(mid)) cut.yes = mid;
        else cut.no = mid;
        if (late()) return false;
      }
    }
    progress.checked.clear();
    return true;
  }

  /**
   * 下边缘渐渐淡进页面里的头图（蒙版，或者用 ::before / ::after 盖一层渐变）：那儿看不出一道边。
   * 伪元素不在“某一点叠着哪些元素”里，浏览器不报，单独问一句
   */
  #fadesOut(el: Element, style: Style): boolean {
    const masked = (s: Style): boolean => maskOf(s) !== '';
    if (masked(style)) return true;
    return ['::before', '::after'].some((pseudo) => {
      const s = this.#win.getComputedStyle(el, pseudo);
      if (s.content === 'none' || s.content === 'normal' || (s.position !== 'absolute' && s.position !== 'fixed')) return false;
      return s.backgroundImage.includes('gradient(') || masked(s);
    });
  }

  /** 一点一点问过去，时间用完就停；`at` 只看相对元素自己的位置，整页滚动时接得上 */
  #ask(test: (p: ProbePoint) => Answer, points: ReadonlyArray<ProbePoint>, at: readonly number[], progress: ProbeProgress, late: () => boolean): readonly Answer[] | 'more' {
    const key = [...at, points.length].map(Math.round).join();
    if (progress.key !== key) {
      progress.key = key;
      progress.seen.length = 0;
      progress.cuts.clear();
      progress.checked.clear();
    }
    const seen = progress.seen;
    // 点都问完了、停在量分界那一步的，接着去量
    if (seen.length === points.length) return seen;
    while (seen.length < points.length) {
      const i = seen.length;
      const known = progress.last?.key === key ? progress.last.seen[i] : undefined;
      if (known !== undefined && i % SAMPLE_EVERY !== progress.turn) {
        seen.push(known);
        continue;
      }
      const now = test(points[i] as ProbePoint);
      if (known !== undefined && !sameAnswer(now, known)) {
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

  /** 这一点上看得见边吗；看不见的说得出是不是让别的东西盖住了 */
  #answer(el: Element, style: Style, p: ProbePoint, loose = false): Answer {
    const { x, y } = p.inside;
    const inStack = this.#stack(x, y, el);
    // 这一点上根本没有它：圆角外、被裁掉了
    if (!inStack.includes(el)) return false;
    const over = this.#overAt(inStack, el, x, y) ?? null;
    // 铺满窗口的一层实心的、把后面糊开的毛玻璃盖着边的两侧：透出来的那一点颜色分不分得开都算盖住了
    const shut = over !== null && (this.#spans(over) || (this.#look(over)?.frosted === true && this.#solid(over, p.out.x, p.out.y)));
    return (!shut && this.#differs(el, style, p, inStack, over !== null, loose)) || (over !== null && this.#lid(over, el, x, y));
  }

  /**
   * 紧挨着边的外面、边线上、里面三处颜色分得开吗。`stacked`：里面那一点从上到下叠着的；`covered`：它在那儿让别的东西盖住了；
   * `loose`：访客放上去才站的上沿，浅一点也认，满幅的照片不问颜色
   */
  #differs(el: Element, style: Style, { side, out, inside, line }: ProbePoint, stacked: readonly Element[], covered: boolean, loose: boolean): boolean {
    const least = loose ? VISIBLE_LEDGE : VISIBLE_DISTANCE;
    const own = loose ? VISIBLE_LEDGE : visibleFrom(el);
    // 弹窗的暗幕把整页压暗了，边还在那儿：照没有它的样子比。正在淡入、还没变实的菜单也是：
    // 这会儿说一声“看不见”，等它变实了就认不出那儿原来是有边的
    const veils = stacked.slice(0, stacked.findIndex((e) => within(e, el))).filter((e) => (this.#spans(e) || this.#fade(e) < this.#fade(el)) && !within(el, e) && !this.#solid(e, inside.x, inside.y));
    const bared = (els: readonly Element[]): readonly Element[] => (veils.length === 0 ? els : els.filter((e) => !veils.includes(e)));
    const inStack = bared(stacked);
    const outStack = bared(this.#stack(out.x, out.y, parentAcrossShadow(el)));
    // 外面那一点按紧贴着边的半个像素算颜色（上面那块 1px 的下边线就在那儿）；浏览器按整像素答，问的时候要退够一格
    const k = side === 'Top' ? { x: 0, y: 0.5 } : side === 'Bottom' ? { x: 0, y: -0.5 } : { x: side === 'Left' ? 0.5 : -0.5, y: 0 };
    const a = this.#paint(outStack, out.x + k.x, out.y + k.y);
    const b = this.#paint(inStack, inside.x, inside.y);
    const l = this.#paint(inStack, line.x, line.y);
    const shadow = this.#shadow(el, style, side);
    const o = this.#alpha(el, inside.x, inside.y);
    // 自己的投影落在外面；外面那点要是被别的东西盖着，投影也看不见。透明的盖着不算
    const under = outStack.find((e) => within(el, e) || this.#solid(e, out.x, out.y));
    const bare = under === undefined || within(el, under);
    const outside = bare ? over(faded(shadow.outer, o), a.color) : a.color;
    if (bare && a.picture === null && colorDistance(over(faded(shadow.ring, o), a.color), a.color) >= own) return true;
    // 图片、内嵌页面画在自己的内阴影上面，内阴影看不见；整个框被别的东西（提示条、弹窗）盖着的也看不见
    const edge = over(faded(covered || b.picture === el ? NOTHING : shadow.inner, o), l.color);
    if (b.picture !== null && b.picture !== a.picture) {
      // 图片四周可能是透明的，照片的底可能和外面一个颜色：看它有没有描边、投影
      if ((l.picture === null && colorDistance(edge, outside) >= least) || colorDistance(outside, a.color) >= least) return true;
      if (!fullyPainted(b.picture, this.#face(b.picture))) return false;
      if (loose || a.picture !== null || !plain(a.color)) return true;
      // 照片就算和外面一个颜色，上面压着的那层半透明色块也分得开
      return colorDistance(this.#paint(inStack, inside.x, inside.y, a.color).color, a.color) >= VISIBLE_OVER_PICTURE || this.#lettered(b.picture, a.color);
    }
    if (b.picture === null && a.picture !== null) {
      // 白底照片底下紧接着一块白的说明栏：同样要看描边、投影
      const photo = a.picture.tagName.toUpperCase() === 'IMG' || a.picture.tagName.toUpperCase() === 'VIDEO';
      return !photo || !plain(b.color) || colorDistance(outside, a.color) >= least || colorDistance(edge, b.color) >= least;
    }
    const need = b.picture !== null ? VISIBLE_OVER_PICTURE : this.#look(el)?.ground.glow === true ? VISIBLE_GLOW : own;
    return colorDistance(b.color, outside) >= need || colorDistance(edge, outside) >= need || colorDistance(edge, b.color) >= need;
  }

  /** 背景照片上写着字，字的颜色和 `color` 差不多：照片就不是那个颜色。字自己垫着底色的不算 */
  #lettered(picture: Element, color: RGBA): boolean {
    let known = this.#letters.get(picture);
    if (!known) {
      known = [];
      for (const el of [...picture.querySelectorAll(WORDS_ON_PICTURE)].slice(0, WORDS_LOOKED_AT)) {
        let bare = true;
        for (let cur: Element | null = el; cur && cur !== picture; cur = cur.parentElement) bare &&= groundAt(groundOf(this.#styleOf(cur)), null)[3] < 128;
        const c = bare ? parseColor(this.#styleOf(el).color) : null;
        if (c) known.push([c[0], c[1], c[2], 255]);
      }
      this.#letters.set(picture, known);
    }
    return known.some((c) => colorDistance(c, color) < SAME_TONE);
  }

  /** 某一点从上到下叠着的元素（进 open shadow，舞台自己不算）；el 这会儿点不中时浏览器不报它，补在它该在的位置：紧贴在装着它的那一层上面 */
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
      const lean = this.#lean?.ghost === true ? this.#lean : null;
      for (let cur: Element | null = el; cur && !out.includes(cur) && (cur === lean?.el || this.#unhit(cur)); cur = cur.parentElement) {
        const r = cur === lean?.el ? this.#leanBox(lean, x) : this.#rect(cur);
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) chain.push(cur);
      }
      const at = out.findIndex((e) => within(el, e));
      if (chain.length > 0) out.splice(at < 0 ? 0 : at, 0, ...chain);
    }
    return out;
  }

  /** 看得见却点不中：不收指针事件的，菜单、弹窗打开时网页（或者浏览器）锁住的那一片 */
  #unhit(el: Element): boolean {
    if (this.#styleOf(el).pointerEvents === 'none') return true;
    let inert = this.#inert.get(el);
    if (inert === undefined) {
      this.#modals ??= nativeModals(this.#win.document);
      inert = this.#modals.length > 0 && !this.#modals.some((d) => within(el, d));
      for (let cur: Element | null = el; cur && !inert; cur = parentAcrossShadow(cur)) inert = cur.hasAttribute('inert');
      this.#inert.set(el, inert);
    }
    return inert;
  }

  /** 这一点上一层层画下来是什么颜色；看不出内容的图片当成 `guess` */
  #paint(els: ReadonlyArray<Element>, x: number, y: number, guess: RGBA = PICTURE_GREY): Paint {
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
      const r = this.#lean?.el === e ? this.#leanBox(this.#lean, x) : this.#rect(e);
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const look = this.#look(e);
      if (!look) continue;
      const o = this.#alpha(e, x, y);
      if (o <= 0.02) continue;
      const spot = { x: x - r.left, y: y - r.top, width: r.width, height: r.height };
      put(groundAt(look.ground, spot), o);
      if (look.picture && o >= FAINT) {
        picture = e;
        color = guess;
        put(groundAt(look.ground, spot, look.ground.veil), o);
      }
      for (const { side, width, color: line } of look.borders) {
        const depth = side === 'Top' ? y - r.top : side === 'Bottom' ? r.bottom - y : side === 'Left' ? x - r.left : r.right - x;
        if (depth >= 0 && depth <= 12 && depth < width) put(line, o);
      }
    }
    return { color, picture };
  }

  #leanBox({ left, right, height, yAt }: Lean, x: number): Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'> {
    const top = yAt(x);
    return { left, right, top, bottom: top + height, width: right - left, height };
  }

  #shadow(el: Element, style: Style, side: Side): ReturnType<typeof shadowAt> {
    if (this.#shadows.el !== el) this.#shadows = { el };
    return (this.#shadows[side] ??= shadowAt(style, side));
  }

  /** 它的框是照谁的样式画的：平常就是它自己；底色画在伪元素上的控件是那一层 */
  #face(el: Element): Style {
    let face = this.#faces.get(el);
    if (!face) {
      const style = this.#styleOf(el);
      this.#faces.set(el, (face = coatOf(el, style, this.#styleOf) ?? style));
    }
    return face;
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
    const blur = this.#blur(el);
    if (isShape(el)) {
      const c = shapeColor(style);
      return { ground: { layers: c ? [c] : [], picture: false, veil: [], glow: false }, picture: c === null, blur, frosted: false, radius: 0, borders: [] };
    }
    const face = this.#face(el);
    const ground = groundOf(face);
    const borders = SIDES.flatMap((side) => {
      const b = borderOf(face, side);
      return b ? [{ side, ...b }] : [];
    });
    // svg 自己是透明的，点得中里面的图形才算画了东西
    const r = this.#rect(el);
    return { ground, blur, frosted: frosted(style), radius: borderRadius(face, r.width, r.height), picture: ground.picture || tag === 'IMG' || tag === 'CANVAS' || tag === 'VIDEO' || tag === 'IFRAME', borders };
  }

  #rect(el: Element): DOMRect {
    let r = this.#rects.get(el);
    if (!r) this.#rects.set(el, (r = el.getBoundingClientRect()));
    return r;
  }

  /** 它在这一点有多实：不透明度、蒙版、虚化糊开的边一起算 */
  #alpha(el: Element, x: number, y: number): number {
    return this.#fade(el) * this.#unmasked(el, x, y) * this.#sharp(el, x, y);
  }

  /**
   * 虚化的色块（落地页上的光晕）从边上慢慢浓起来：紧挨着边的地方当成没有，往里过了虚化的宽度才算实。
   * 只糊一点点的（几像素）边还认得出，不管
   */
  #sharp(el: Element, x: number, y: number): number {
    const look = this.#look(el);
    if (!look || look.blur <= SOFT_BLUR_PX) return 1;
    const r = this.#rect(el);
    // 离圆角框的边多远（在里面为正）
    const qx = Math.abs(x - (r.left + r.right) / 2) - r.width / 2 + look.radius;
    const qy = Math.abs(y - (r.top + r.bottom) / 2) - r.height / 2 + look.radius;
    const depth = look.radius - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
    return Math.min(1, Math.max(0, (depth - 2) / (look.blur * 2)));
  }

  /** 自己和祖先的 filter: blur() 加起来几像素 */
  #blur(el: Element): number {
    const known = this.#blurs.get(el);
    if (known !== undefined) return known;
    const own = /\bblur\(([\d.]+)px\)/.exec(this.#styleOf(el).filter)?.[1];
    const px = Number(own ?? 0) + (el.parentElement ? this.#blur(el.parentElement) : 0);
    this.#blurs.set(el, px);
    return px;
  }

  /** 连同祖先一起算的不透明度 */
  #fade(el: Element): number {
    const known = this.#opacity.get(el);
    if (known !== undefined) return known;
    const style = this.#styleOf(el);
    const own = Number.parseFloat(style.opacity);
    const filter = /\bopacity\(([\d.]+)(%?)\)/.exec(style.filter);
    const o = (Number.isFinite(own) ? own : 1) * (filter ? Math.min(1, Number(filter[1]) / (filter[2] ? 100 : 1)) : 1) * (el.parentElement ? this.#fade(el.parentElement) : 1);
    this.#opacity.set(el, o);
    return o;
  }

  /** 它和祖先的蒙版在这一点透出多少；读不出来的蒙版当成全遮住：宁可少站一处，不站看不见的边 */
  #unmasked(el: Element, x: number, y: number): number {
    let o = 1;
    for (const m of this.#masksOf(el)) o *= m.layers ? maskAlpha(m.layers, this.#rect(m.el), x, y) : 0;
    return o;
  }

  #masksOf(el: Element): ReadonlyArray<{ readonly el: Element; readonly layers: readonly MaskLayer[] | null }> {
    const known = this.#masks.get(el);
    if (known) return known;
    const above = el.parentElement ? this.#masksOf(el.parentElement) : [];
    const style = this.#styleOf(el);
    const mask = maskOf(style);
    // 只铺满自己框的读得出；缩小了、挪了位置的当成读不出
    const whole = /^(?:auto|100%|cover)/.test(style.getPropertyValue('mask-size') || style.getPropertyValue('-webkit-mask-size') || 'auto');
    const all = mask === '' ? above : [...above, { el, layers: whole ? maskLayers(mask) : null }];
    this.#masks.set(el, all);
    return all;
  }
}

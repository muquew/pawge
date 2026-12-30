/**
 * 放大镜的玻璃：原物不动时，放大的字底下要先垫一层不透明的颜色，不然两份字叠在一起谁也认不出。
 * 一层层祖先的底色（含半透明的）叠出来的颜色说得准，就照样叠一遍；说不准的（图片、渐变、绝对定位垫在字后面的图），
 * 镜片自己带玻璃：深色的字配纸色，浅色的字配深色。
 */
import { composedParent } from './forbidden.js';

/** 从下往上的几层颜色，头一层不透明 */
export type Glass = readonly [string, ...string[]];

/** 镜片自己的玻璃：纸色、墨色 */
const PAPER = 'rgb(251, 248, 240)';
const DARK = 'rgb(34, 36, 42)';
/** 字和猜出来的底色反差不到这么多，说明字后面还垫着别的东西（字写出来总是给人看的） */
const READABLE = 1.6;

type Rgba = readonly [number, number, number, number];

const isClear = (c: Rgba | null): boolean => c !== null && c[3] <= 0.001;

/** 认颜色的小工具：rgb() 直接读；oklch()、color() 之类让浏览器在自己的元素上换算 */
function reader(host: HTMLElement, view: Window & typeof globalThis): { readonly read: (color: string) => Rgba | null; readonly canvas: (scheme: string) => string; readonly done: () => void } {
  let probe: HTMLElement | null = null;
  const known = new Map<string, Rgba | null>();
  const el = (): HTMLElement => {
    if (!probe) host.append((probe = host.ownerDocument.createElement('div')));
    return probe;
  };
  const parse = (color: string): Rgba | null => {
    const rgb = /^rgba?\(([^)]+)\)$/.exec(color)?.[1]?.split(/[\s,/]+/).filter(Boolean).map(Number);
    if (rgb) return [rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0, rgb[3] ?? 1];
    if (color === '' || color === 'transparent') return [0, 0, 0, 0];
    const p = el();
    p.style.setProperty('color', 'transparent');
    p.style.setProperty('color', `color-mix(in srgb, ${color}, ${color})`);
    const m = /^color\(srgb ([-\d.e]+) ([-\d.e]+) ([-\d.e]+)(?: \/ ([\d.e-]+))?\)$/.exec(view.getComputedStyle(p).color);
    if (!m) return null;
    const ch = (s: string | undefined): number => Math.min(1, Math.max(0, Number(s))) * 255;
    return [ch(m[1]), ch(m[2]), ch(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  };
  return {
    read: (color) => {
      let c = known.get(color);
      if (c === undefined) known.set(color, (c = parse(color)));
      return c;
    },
    /** 一路透明到根：浏览器自己的底色，跟网页声明的配色方案走（系统是深色、网页没说支持深色，照样是白的） */
    canvas: (scheme) => {
      const p = el();
      p.style.setProperty('color-scheme', scheme);
      p.style.setProperty('background-color', 'Canvas');
      return view.getComputedStyle(p).backgroundColor;
    },
    done: () => probe?.remove(),
  };
}

function over(top: Rgba, under: Rgba): Rgba {
  const a = top[3];
  return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1];
}

function luminance(c: Rgba): number {
  const ch = (v: number): number => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
}

/** 这些颜色的字在这个底上平均有多分明 */
function contrast(inks: readonly Rgba[], under: Rgba): number {
  const b = luminance(under) + 0.05;
  const each = inks.map((ink) => {
    const a = luminance(over(ink, under)) + 0.05;
    return Math.max(a, b) / Math.min(a, b);
  });
  return each.reduce((sum, v) => sum + v, 0) / Math.max(1, each.length);
}

/**
 * 这一块底下垫什么（它自己的底色由代理体画，不算在里面）。
 * @param colors 块里那些字的颜色
 * @param own 它自己的底色；'opaque' 是代理体画得出、盖得住的一整块（渐变），'unknown' 是画不出来的（图片）
 */
export function glassUnder(el: Element, colors: Iterable<string>, own: string, host: HTMLElement, view: Window & typeof globalThis): Glass {
  const { read, canvas, done } = reader(host, view);
  try {
    const inks = [...new Set(colors)].map(read).filter((c) => c !== null && c[3] > 0.1) as Rgba[];
    const plain = (): Glass => {
      const paper = read(PAPER);
      const dark = read(DARK);
      return [paper && dark && contrast(inks, dark) > contrast(inks, paper) ? DARK : PAPER];
    };
    if (own === 'unknown') return plain();
    const layers: string[] = [];
    let solid = false;
    for (let cur = composedParent(el); cur && !solid; cur = composedParent(cur)) {
      const cs = view.getComputedStyle(cur);
      if (cs.backgroundImage !== 'none' && cs.backgroundImage !== '') return plain();
      const c = read(cs.backgroundColor);
      if (c === null) return plain();
      if (isClear(c)) continue;
      layers.unshift(cs.backgroundColor);
      solid = c[3] >= 0.999;
    }
    if (!solid) layers.unshift(canvas(view.getComputedStyle(el.ownerDocument.documentElement).colorScheme || 'normal'));
    const mix = [...layers, ...(own === 'opaque' ? [] : [own])].map(read).reduce<Rgba | null>((under, c) => (under && c ? over(c, under) : null), [255, 255, 255, 1]);
    if (own !== 'opaque' && inks.length > 0 && (!mix || contrast(inks, mix) < READABLE) && (read(own)?.[3] ?? 0) < 0.999) return plain();
    return layers as unknown as Glass;
  } finally {
    done();
  }
}

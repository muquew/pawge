// 同源副本：与 packages/kit-render-2d/src/palette.ts 的正文逐字一致（工具包之间不互引，蓝图 1.3）。改动须两边同步，pnpm deps:check 会比对。
import type { CharacterSpec } from '@pawge/contracts';

export type Rgb = readonly [number, number, number];
export type PaletteToken = keyof CharacterSpec['palette'];

/** 解析 #rgb / #rrggbb / rgb(r, g, b) 颜色串（色板令牌只允许这三种写法） */
export function parseColor(css: string): Rgb {
  const s = css.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex?.[1]) {
    const raw = hex[1];
    const h = raw.length === 3 ? `${raw.charAt(0)}${raw.charAt(0)}${raw.charAt(1)}${raw.charAt(1)}${raw.charAt(2)}${raw.charAt(2)}` : raw;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
  if (rgb?.[1] && rgb[2] && rgb[3]) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  throw new Error(`无法解析的色板令牌：${css}`);
}

export function toCss(c: Rgb, alpha = 1): string {
  const r = Math.round(c[0]);
  const g = Math.round(c[1]);
  const b = Math.round(c[2]);
  return alpha >= 1 ? `rgb(${String(r)},${String(g)},${String(b)})` : `rgba(${String(r)},${String(g)},${String(b)},${String(alpha)})`;
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function luminance(c: Rgb): number {
  return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG 相对亮度（sRGB 线性化） */
export function relativeLuminance(c: Rgb): number {
  return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
}

/** WCAG 对比度（1 - 21） */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const DARK_BG: Rgb = [17, 17, 17];
/** 拟态目标和不变的颜色亮度差不到这么多（0–1）就算太接近，最多压暗多少（见 PaletteRemapper.apart） */
const APART_LUMINANCE = 0.25;
const APART_MIX = 0.75;
const WHITE: Rgb = [255, 255, 255];
/** 暗色主题描边提亮的下限比例与对比度目标（蓝图 2.4 第 3 条） */
export const DARK_OUTLINE_MIN_LIFT = 0.18;
export const OUTLINE_MIN_CONTRAST = 3;
/** 自适应提亮的目标留 1% 余量：画到画布上要量化成 8 位整数，恰好 3:1 的颜色取整后可能落到 2.99 */
const ADAPTIVE_MARGIN = 1.01;

/**
 * 暗色主题下的描边：至少向白色提亮 18%，若仍不足 3:1（对 #111111），
 * 再提到恰好达标为止。深色描边（如 #3C3633）因此在暗背景上仍清晰，浅色描边几乎不变。
 */
export function darkThemeOutline(c: Rgb): Rgb {
  let lo = DARK_OUTLINE_MIN_LIFT;
  if (contrastRatio(mix(c, WHITE, lo), DARK_BG) >= OUTLINE_MIN_CONTRAST) return mix(c, WHITE, lo);
  let hi = 1;
  for (let i = 0; i < 20; i++) {
    const m = (lo + hi) / 2;
    if (contrastRatio(mix(c, WHITE, m), DARK_BG) >= OUTLINE_MIN_CONTRAST * ADAPTIVE_MARGIN) hi = m;
    else lo = m;
  }
  return mix(c, WHITE, hi);
}

export interface PaletteOptions {
  /** 拟态变色的过渡时长（秒），默认 0.4 */
  readonly transitionSec?: number | undefined;
}

/**
 * 运行时调色板映射（蓝图 2.4 第 5 条、8.1 第 3 条）：后端只按 base / accent / outline / shade 令牌取色；
 * 整体拟态（paletteOverride）把每个令牌按自身明度映射到目标色的明暗变体，并在 transitionSec 内平滑过渡；
 * 暗色主题只调描边（至少提亮 18%，不足 3:1 时自适应提到达标），不改资产。
 */
/** 目标色的明暗变体：rel 是原色相对主色的明度差，正值向白、负值向黑 */
function ramp(target: Rgb, rel: number): Rgb {
  return rel >= 0 ? mix(target, [255, 255, 255], Math.min(0.8, rel * 1.2)) : mix(target, [0, 0, 0], Math.min(0.8, -rel * 1.2));
}

export class PaletteRemapper {
  readonly #base: Readonly<Record<PaletteToken, Rgb>>;
  readonly #sec: number;
  #current: Record<PaletteToken, Rgb>;
  #target: Rgb | null = null;
  /** 最近一次的拟态目标：还原途中原作配色要从它渐变回来 */
  #last: Rgb | null = null;
  /** 向目标色变过去的程度（1 = 整体拟态，小于 1 只是带上一层颜色） */
  #strength = 1;
  #weight = 0;
  #theme: 'light' | 'dark' = 'light';
  #css: Record<PaletteToken, string>;

  constructor(palette: CharacterSpec['palette'], opts: PaletteOptions = {}) {
    this.#base = { base: parseColor(palette.base), accent: parseColor(palette.accent), outline: parseColor(palette.outline), shade: parseColor(palette.shade) };
    this.#sec = opts.transitionSec ?? 0.4;
    this.#current = { ...this.#base };
    this.#css = this.#toCss();
  }

  /** 每帧调用：override 为 null 表示还原；strength 是向它变过去的程度（缺省 1） */
  step(dt: number, override: Rgb | null | undefined, theme: 'light' | 'dark', strength = 1): void {
    this.#target = override ?? null;
    if (this.#target) {
      this.#last = this.#target;
      this.#strength = Math.min(1, Math.max(0, strength));
    }
    this.#theme = theme;
    const k = this.#sec > 0 ? 1 - Math.exp(-dt / (this.#sec / 3)) : 1;
    for (const t of ['base', 'accent', 'outline', 'shade'] as const) this.#current[t] = mix(this.#current[t], this.#goal(t), k);
    this.#weight += ((this.#target ? 1 : 0) - this.#weight) * k;
    this.#css = this.#toCss();
  }

  /** 拟态的当前程度：0 是原色，1 是完全变成目标色；和令牌颜色同一条过渡曲线 */
  overrideWeight(): number {
    return this.#weight;
  }

  /**
   * 不走令牌的颜色（原作配色）在拟态下应有的颜色：按它相对主色的明度映射到目标色的明暗变体，规则与令牌相同。
   * goal 为真时取正在过渡去的终点（像素后端的扫色用它画“新颜色”那一侧）。
   */
  camo(c: Rgb, goal = false): Rgb {
    const target = goal ? this.#target : this.#last;
    if (!target) return c;
    const mapped = mix(c, ramp(target, luminance(c) - luminance(this.#base.base)), this.#strength);
    return goal ? mapped : mix(c, mapped, this.#weight);
  }

  /**
   * 拟态时不跟着变、要一直看得见的颜色（眼白）：目标色和它太接近时（白底卡片上的白眼睛）往暗里压一压，不然就融进身子里没了。
   * 比的是身子真变到的颜色：只带一层心情色时身子还是本色，眼白照旧。goal 的意思同 camo
   */
  apart(c: Rgb, goal = false): Rgb {
    const target = goal ? this.#target : this.#last;
    if (!target) return c;
    const body = luminance(mix(this.#base.base, target, this.#strength));
    const near = 1 - Math.abs(luminance(c) - body) / APART_LUMINANCE;
    if (near <= 0) return c;
    const mapped = mix(c, mix(target, [0, 0, 0], 0.55), near * APART_MIX * this.#strength);
    return goal ? mapped : mix(c, mapped, this.#weight);
  }

  /** 当前令牌颜色（CSS 串，已缓存，不在绘制时拼接） */
  css(token: PaletteToken): string {
    return this.#css[token];
  }

  rgb(token: PaletteToken): Rgb {
    return this.#current[token];
  }

  /** 该令牌不经拟态的原色（主题已计入）：不带心情色的颜色用它 */
  base(token: PaletteToken): Rgb {
    const src = this.#base[token];
    return this.#theme === 'dark' && token === 'outline' ? darkThemeOutline(src) : src;
  }

  /** 该令牌正在过渡去的颜色（拟态目标与主题都已计入）；像素后端的扫色效果用它画“新颜色”那一侧 */
  goal(token: PaletteToken): Rgb {
    return this.#goal(token);
  }

  /** 目标拟态色下该令牌应有的颜色：保持令牌之间的明暗关系 */
  #goal(token: PaletteToken): Rgb {
    const src = this.#base[token];
    let out: Rgb = src;
    if (this.#target) {
      // 相对主色更亮 / 更暗
      out = ramp(this.#target, luminance(src) - luminance(this.#base.base));
      if (token === 'outline') out = mix(this.#target, [0, 0, 0], 0.55);
      if (this.#strength < 1) out = mix(src, out, this.#strength);
    }
    if (this.#theme === 'dark' && token === 'outline') out = darkThemeOutline(out);
    return out;
  }

  #toCss(): Record<PaletteToken, string> {
    return { base: toCss(this.#current.base), accent: toCss(this.#current.accent), outline: toCss(this.#current.outline), shade: toCss(this.#current.shade) };
  }
}

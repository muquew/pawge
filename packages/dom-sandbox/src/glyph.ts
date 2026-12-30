/**
 * T2 文字租约（蓝图 5.3 文字代理、5.4 GlyphLease）：Custom Highlight 隐去单字，技能在 fxOver 层按原字体重画代理字块。
 * 无 Highlight API 时，仅在目标背景为纯色时于代理层放同色遮罩片（受滚动树裁剪）。
 */
import type { EntityId, GlyphLease, Rect2D } from '@pawge/contracts';
import { composedParent } from './forbidden.js';
import type { GlyphLocation } from './glyph-read.js';
import type { HiddenGlyphStyles } from './highlight.js';
import { LeaseBase, toRect2D, type LeaseHost } from './lease-base.js';

export interface Typography {
  readonly font: string;
  readonly color: string;
  readonly fontSizePx: number;
  readonly letterSpacing: string;
}

function scaled(length: string, zoom: number): string {
  const px = parseFloat(length);
  return zoom === 1 || Number.isNaN(px) ? length : `${String(px * zoom)}px`;
}

/** 元素连同外面各层一共被 zoom 缩放了多少：计算样式里的尺寸是缩放前的，量到的位置是缩放后的 */
export function zoomOf(el: Element, view: Window & typeof globalThis): number {
  const known = (el as { readonly currentCSSZoom?: number }).currentCSSZoom;
  if (known !== undefined) return known > 0 ? known : 1;
  let zoom = 1;
  for (let cur: Element | null = el; cur; cur = composedParent(cur)) {
    const own = parseFloat(view.getComputedStyle(cur).getPropertyValue('zoom'));
    if (own > 0) zoom *= own;
  }
  return zoom;
}

/** 一层自己的 transform / scale 把里面的东西缩放了多少（横竖不一样时取中间的） */
function ownScale(cs: CSSStyleDeclaration, view: Window & typeof globalThis): number {
  if (cs.display === 'inline' || cs.display === 'contents') return 1; // 对它们不起作用
  const [x = 1, y = x] = cs.scale === 'none' || !cs.scale ? [] : cs.scale.split(' ').map(Number);
  const m = cs.transform === 'none' || cs.transform === '' ? null : new view.DOMMatrixReadOnly(cs.transform);
  return Math.sqrt(Math.abs(x * y * (m ? m.a * m.d - m.b * m.c : 1))) || 1;
}

/** 元素连同外面各层一共被 transform 缩放了多少（缩小了嵌在页面里的幻灯片、预览）；known：一次量很多处时各层只看一遍 */
export function transformScaleOf(el: Element, view: Window & typeof globalThis, known: Map<Element, number> = new Map()): number {
  const had = known.get(el);
  if (had !== undefined) return had;
  const outer = composedParent(el);
  const scale = ownScale(view.getComputedStyle(el), view) * (outer ? transformScaleOf(outer, view, known) : 1);
  known.set(el, scale);
  return scale;
}

/** 计算样式里的一个像素在屏幕上有多大：zoom 和 transform 都算上 */
export const scaleOf = (el: Element, view: Window & typeof globalThis, known?: Map<Element, number>): number => zoomOf(el, view) * transformScaleOf(el, view, known);

/** canvas 的 font 简写里字宽只认这几个词，计算样式给的却是百分比；写进去它一个也不认，整句作废，退回 10px 的缺省字体 */
const STRETCH = [[50, 'ultra-condensed'], [62.5, 'extra-condensed'], [75, 'condensed'], [87.5, 'semi-condensed'], [100, ''], [112.5, 'semi-expanded'], [125, 'expanded'], [150, 'extra-expanded'], [200, 'ultra-expanded']] as const;

function stretchWord(stretch: string): string {
  const pct = parseFloat(stretch);
  if (Number.isNaN(pct)) return stretch === 'normal' ? '' : stretch;
  return STRETCH.reduce<(typeof STRETCH)[number]>((best, s) => (Math.abs(s[0] - pct) < Math.abs(best[0] - pct) ? s : best), STRETCH[0])[1];
}

/** 计算样式 → canvas font 简写（Firefox 的计算样式不提供 font 简写，统一自行拼装）；zoom：见 scaleOf */
export function typographyOf(style: CSSStyleDeclaration, zoom = 1): Typography {
  const caps = style.fontVariantCaps === 'small-caps' ? 'small-caps ' : '';
  const font = `${style.fontStyle} ${caps}${style.fontWeight} ${stretchWord(style.fontStretch)} ${scaled(style.fontSize, zoom)} ${style.fontFamily}`.replace(/\s+/g, ' ').trim();
  const fill = style.getPropertyValue('-webkit-text-fill-color');
  return { font, color: fill !== '' ? fill : style.color, fontSizePx: (parseFloat(style.fontSize) || 16) * zoom, letterSpacing: scaled(style.letterSpacing, zoom) };
}

/** 算出来的颜色有多不透明：rgb() 以外的写法（oklch()、color()）不带斜杠就是不透明的 */
function alphaOf(color: string): number {
  const rgb = /^rgba?\(([^)]+)\)$/.exec(color)?.[1];
  if (rgb !== undefined) return Number(rgb.split(/[\s,/]+/).filter(Boolean)[3] ?? 1);
  return color === '' || color === 'transparent' ? 0 : Number(/\/\s*([\d.]+)/.exec(color)?.[1] ?? 1);
}

/** 纯色背景：沿祖先找到第一个不透明背景色；途中遇到背景图则不是纯色 */
export function solidBackdropOf(el: Element, view: Window & typeof globalThis): string | null {
  for (let cur: Element | null = el; cur; cur = composedParent(cur)) {
    const cs = view.getComputedStyle(cur);
    if (cs.backgroundImage !== 'none' && cs.backgroundImage !== '') return null;
    const a = alphaOf(cs.backgroundColor);
    if (a >= 0.999) return cs.backgroundColor;
    if (a > 0.001) return null; // 半透明叠在别的颜色上，无法确定最终颜色
  }
  // 一路透明到根：浏览器画布默认白色（深色配色方案下无法确定）
  return view.matchMedia('(prefers-color-scheme: dark)').matches ? null : 'rgb(255, 255, 255)';
}

export class GlyphLeaseImpl extends LeaseBase implements GlyphLease {
  readonly tier = 'proxy' as const;
  readonly kind = 'glyph' as const;
  readonly char: string;
  readonly typography: Typography;
  readonly #range: Range;
  readonly #scope: Document | ShadowRoot;
  readonly #styles: HiddenGlyphStyles | null;
  #mask: HTMLElement | null = null;
  #hidden = false;
  readonly #scrollers: Element[] = [];

  constructor(init: {
    readonly id: string; readonly targetId: EntityId; readonly slotId: string; readonly sessionId: number; readonly el: Element; readonly host: LeaseHost; readonly maxDurationMs: number;
    readonly location: GlyphLocation;
    /** 有 Highlight API 时传入；否则 mask 为纯色背景色 */
    readonly styles: HiddenGlyphStyles | null;
    readonly maskColor: string | null;
  }) {
    super(init);
    const view = init.host.view;
    this.#range = init.location.range;
    this.char = init.location.char;
    this.typography = typographyOf(view.getComputedStyle(init.location.parent), scaleOf(init.location.parent, view));
    const root = init.location.parent.getRootNode();
    this.#scope = root instanceof view.ShadowRoot ? root : init.el.ownerDocument;
    this.#styles = init.styles;
    if (!init.styles && init.maskColor !== null) {
      const doc = init.host.proxyHost.ownerDocument;
      const mask = doc.createElement('div');
      mask.style.setProperty('position', 'absolute');
      mask.style.setProperty('pointer-events', 'none');
      mask.style.setProperty('background', init.maskColor);
      this.#mask = mask;
      for (let cur = composedParent(init.location.parent); cur; cur = composedParent(cur)) {
        const cs = view.getComputedStyle(cur);
        if (/(auto|scroll|hidden|clip)/.test(cs.overflowX + cs.overflowY)) this.#scrollers.push(cur);
      }
    }
    this.arm(init.maxDurationMs);
  }

  /**
   * 下一帧才藏原字：代理字最早也要到下一帧才画得出来，这一帧就藏，中间会空一帧（字闪一下没了）。
   * 那一帧里两个字叠在同一处，看不出来
   */
  #hide(): void {
    this.#hidden = true;
    if (this.#styles) this.#styles.hide(this.#range, this.#scope);
    else if (this.#mask) {
      this.#placeMask();
      this.host.proxyHost.append(this.#mask);
    }
  }

  #placeMask(): void {
    const mask = this.#mask;
    if (!mask) return;
    const r = this.#range.getBoundingClientRect();
    let left = r.left;
    let top = r.top;
    let right = r.right;
    let bottom = r.bottom;
    for (const s of this.#scrollers) {
      const c = s.getBoundingClientRect();
      left = Math.max(left, c.left);
      top = Math.max(top, c.top);
      right = Math.min(right, c.right);
      bottom = Math.min(bottom, c.bottom);
    }
    const visible = right > left && bottom > top;
    mask.style.setProperty('display', visible ? 'block' : 'none');
    mask.style.setProperty('left', `${String(left)}px`);
    mask.style.setProperty('top', `${String(top)}px`);
    mask.style.setProperty('width', `${String(Math.max(0, right - left))}px`);
    mask.style.setProperty('height', `${String(Math.max(0, bottom - top))}px`);
  }

  getCurrentOriginRect(): Rect2D | null {
    if (!this.active) return null;
    if (this.#range.collapsed) {
      this.revoke('host-mutation');
      return null;
    }
    return toRect2D(this.#range.getBoundingClientRect());
  }

  drawProxy(ctx: CanvasRenderingContext2D, cx: number, cy: number, rotationRad: number, scale: number): void {
    if (!this.active) return;
    const t = this.typography;
    ctx.save();
    ctx.font = t.font;
    ctx.fillStyle = t.color;
    const spacing = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
    if ('letterSpacing' in spacing && t.letterSpacing !== 'normal') spacing.letterSpacing = t.letterSpacing;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(this.char);
    const asc = m.fontBoundingBoxAscent;
    const desc = m.fontBoundingBoxDescent;
    ctx.translate(cx, cy);
    if (rotationRad !== 0) ctx.rotate(rotationRad);
    if (scale !== 1) ctx.scale(scale, scale);
    // 原文中 Range 的矩形是“上沿 = 基线 - 字体上升，下沿 = 基线 + 字体下降”，以此把基线放回原处
    ctx.fillText(this.char, -m.width / 2, (asc - desc) / 2);
    ctx.restore();
  }

  protected override check(): boolean {
    if (this.#range.collapsed) {
      this.revoke('host-mutation');
      return false;
    }
    if (!this.#hidden) {
      this.#hide();
      return true;
    }
    if (this.#styles && !this.#styles.intact(this.#scope)) {
      this.revoke('host-override');
      return false;
    }
    this.#placeMask();
    return true;
  }

  get scope(): Document | ShadowRoot {
    return this.#scope;
  }

  protected teardown(): void {
    if (this.#styles && this.#hidden) this.#styles.unhide(this.#range, this.#scope);
    this.#mask?.remove();
    this.#mask = null;
  }
}

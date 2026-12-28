/**
 * T2 整块租约（蓝图 5.3 整块代理、5.4 RegionLease）：原元素在同一租约内以 WAAPI opacity:0 隐形留位（零回流），
 * 代理体二选一：画布复绘（paint，零 DOM）或样式内联克隆（clone，放入舞台 Shadow 的代理层）。
 */
import type { EntityId, Rect2D, RegionClip, RegionLease } from '@pawge/contracts';
import { CLONE_MAX_NODES, PAINT_MAX_DESCENDANTS, REGION_MAX_AREA } from './constants.js';
import { readTextRuns } from './glyph-read.js';
import { typographyOf, zoomOf, type Typography } from './glyph.js';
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
    const bg = view.getComputedStyle(el).backgroundImage;
    if (bg === 'none' || /^linear-gradient\(/.test(bg)) return 'paint';
  }
  return 'clone';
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
  readonly runs: ReadonlyArray<{ readonly text: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly typo: Typography; readonly decoration: string }>;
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

function buildPaintBox(el: Element, view: Window & typeof globalThis): PaintBox {
  const cs = view.getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const zoom = zoomOf(el, view);
  const n = (v: string): number => (parseFloat(v) || 0) * zoom;
  const runs = readTextRuns(el).map((run) => {
    const pcs = view.getComputedStyle(run.parent);
    return { text: run.text, x: run.rect.left - rect.left, y: run.rect.top - rect.top, w: run.rect.width, h: run.rect.height, typo: typographyOf(pcs, zoomOf(run.parent, view)), decoration: pcs.textDecorationLine };
  });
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
    runs,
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

export function paintBox(ctx: CanvasRenderingContext2D, box: PaintBox): void {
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
  for (const run of box.runs) {
    ctx.save();
    ctx.font = run.typo.font;
    ctx.fillStyle = run.typo.color;
    const spacing = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
    if ('letterSpacing' in spacing && run.typo.letterSpacing !== 'normal') spacing.letterSpacing = run.typo.letterSpacing;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(run.text);
    const baseline = run.y + run.h / 2 + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2;
    ctx.fillText(run.text, run.x, baseline);
    if (run.decoration.includes('underline')) ctx.fillRect(run.x, baseline + 2, m.width, Math.max(1, run.typo.fontSizePx / 14));
    ctx.restore();
  }
}

// —— 样式内联克隆 ——

const STRIP_ATTRS = /^(id|name|style|on.*|href|xlink:href|src|srcset|sizes|action|formaction|autofocus|tabindex|contenteditable|draggable|popover|popovertarget|slot|is|nonce|integrity|ping|download|target|accesskey|form|for)$/i;

function sanitizeAttrs(el: Element): void {
  for (const a of [...el.attributes]) {
    if (a.name === 'src' && el.tagName === 'IMG') continue;
    if (STRIP_ATTRS.test(a.name)) el.removeAttribute(a.name);
  }
}

/** 把 <use href="#id"> 换成被引用内容的副本（Shadow 中无法跨树解析 #id） */
function inlineUse(src: Element, copy: Element): void {
  const href = src.getAttribute('href') ?? src.getAttribute('xlink:href') ?? '';
  const ref = href.startsWith('#') ? src.ownerDocument.getElementById(href.slice(1)) : null;
  const doc = copy.ownerDocument;
  const ns = 'http://www.w3.org/2000/svg';
  if (!ref) {
    copy.remove();
    return;
  }
  const holder = doc.createElementNS(ns, ref.tagName.toLowerCase() === 'symbol' ? 'svg' : 'g');
  for (const name of ['x', 'y', 'width', 'height']) {
    const v = src.getAttribute(name);
    if (v !== null) holder.setAttribute(name, v);
  }
  const vb = ref.getAttribute('viewBox');
  if (vb !== null && holder.tagName.toLowerCase() === 'svg') holder.setAttribute('viewBox', vb);
  const body = ref.tagName.toLowerCase() === 'symbol' ? [...ref.childNodes].map((c) => c.cloneNode(true)) : [ref.cloneNode(true)];
  for (const b of body) {
    if (b instanceof Element) {
      sanitizeAttrs(b);
      for (const d of b.querySelectorAll('*')) sanitizeAttrs(d);
    }
    holder.append(b);
  }
  copy.replaceWith(holder);
}

function buildClone(el: Element, rect: DOMRectReadOnly, view: Window & typeof globalThis, proxyHost: HTMLElement): HTMLElement {
  const doc = proxyHost.ownerDocument;
  const copy = el.cloneNode(true) as Element;
  // 原元素与克隆体逐节点对齐（先对齐，再删减，删减不影响已取得的样式）
  const srcAll = [el, ...el.querySelectorAll('*')];
  const dstAll = [copy, ...copy.querySelectorAll('*')];
  const pairs: Array<readonly [Element, Element]> = [];
  for (let i = 0; i < srcAll.length; i++) {
    const s = srcAll[i];
    const d = dstAll[i];
    if (s && d) pairs.push([s, d]);
  }
  for (const [s, d] of pairs) {
    const cs = view.getComputedStyle(s);
    const decl = (d as HTMLElement | SVGElement).style as CSSStyleDeclaration | undefined;
    sanitizeAttrs(d);
    if (decl) for (const p of CLONE_PROPS) decl.setProperty(p, cs.getPropertyValue(p));
    if (s.tagName === 'IMG') {
      const img = s as HTMLImageElement;
      d.setAttribute('src', img.currentSrc || img.getAttribute('src') || '');
      d.setAttribute('loading', 'eager');
      d.setAttribute('alt', '');
    }
  }
  for (const [s, d] of pairs) {
    if (STRIP_TAGS.has(d.tagName.toUpperCase())) d.remove();
    else if (d.tagName.toLowerCase() === 'use') inlineUse(s, d);
  }
  const root = copy as HTMLElement;
  root.style.setProperty('position', 'static');
  root.style.setProperty('margin', '0');
  root.style.setProperty('transform', 'none');
  root.style.setProperty('box-sizing', 'border-box');
  // 抄来的样式是缩放前的尺寸，放进没有缩放的舞台里要自己缩放到看见的那么大
  const zoom = zoomOf(el, view);
  if (zoom !== 1) root.style.setProperty('zoom', String(zoom));
  root.style.setProperty('width', `${String(rect.width / zoom)}px`);
  root.style.setProperty('height', `${String(rect.height / zoom)}px`);
  const wrap = doc.createElement('div');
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
  proxyHost.append(wrap);
  return wrap;
}

export class RegionLeaseImpl extends LeaseBase implements RegionLease {
  readonly tier = 'proxy' as const;
  readonly kind = 'region' as const;
  readonly strategy: RegionStrategy;
  readonly #keepOrigin: boolean;
  #hide: Animation | null = null;
  readonly #cancelFlag = { self: false };
  readonly #box: PaintBox | null;
  #clone: HTMLElement | null;
  readonly #size: { readonly w: number; readonly h: number };

  constructor(init: {
    readonly id: string;
    readonly targetId: EntityId;
    readonly slotId: string;
    readonly sessionId: number;
    readonly el: Element;
    readonly host: LeaseHost;
    readonly maxDurationMs: number;
    readonly strategy: RegionStrategy;
    readonly keepOrigin?: boolean | undefined;
  }) {
    super(init);
    const view = init.host.view;
    this.strategy = init.strategy;
    this.#keepOrigin = init.keepOrigin === true;
    const rect = init.el.getBoundingClientRect();
    this.#size = { w: rect.width, h: rect.height };
    this.#box = init.strategy === 'paint' ? buildPaintBox(init.el, view) : null;
    this.#clone = init.strategy === 'clone' ? buildClone(init.el, rect, view, init.host.proxyHost) : null;
    if (init.keepOrigin === true) {
      // 原物照常显示：代理只是镜片里那一块放大的像，给 clip 之前什么都不露
      this.#clone?.style.setProperty('clip-path', 'circle(0px at 0px 0px)');
      this.arm(init.maxDurationMs);
      return;
    }
    // 克隆体此刻就盖在原物上，可以马上藏；画在画布上的代理下一帧才有，藏早了中间空一帧，原物会闪一下
    if (this.#clone) this.#hideOrigin();
    this.arm(init.maxDurationMs);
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
    if (!this.#hide && !this.#keepOrigin) this.#hideOrigin();
    return true;
  }

  getCurrentOriginRect(): Rect2D | null {
    return this.active ? toRect2D(this.el.getBoundingClientRect()) : null;
  }

  moveProxy(cx: number, cy: number, rotationRad: number, scale: number, ctx?: CanvasRenderingContext2D, clip?: RegionClip): void {
    if (!this.active) return;
    const { w, h } = this.#size;
    if (this.#clone) {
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
      }
      ctx.translate(cx, cy);
      if (rotationRad !== 0) ctx.rotate(rotationRad);
      if (scale !== 1) ctx.scale(scale, scale);
      ctx.translate(-w / 2, -h / 2);
      paintBox(ctx, this.#box);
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

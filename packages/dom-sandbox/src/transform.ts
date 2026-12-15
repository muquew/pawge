/**
 * 合成样式到 WAAPI 关键帧的换算（蓝图 5.2 T1）。
 *
 * 变换系属性（translate / rotate / scale / transform / transformOrigin）统一折算成一条 `transform` 函数列表，
 * 以 `composite: 'add'` 追加在宿主自身变换之后：宿主的 transform、独立变换属性与它自己的 transition 都原样保留，
 * 也不必改写宿主的 transform-origin（技能要的原点用一对平移包住自己的变换实现）。
 * 亮度系属性（opacity / filter / clip-path）以 `replace` 施加。
 */
import type { CompositeStyle } from '@pawge/contracts';

export interface OriginContext {
  /** 元素未变换时的盒尺寸（CSS 像素） */
  readonly width: number;
  readonly height: number;
  /** 宿主计算样式里的 transform-origin（px） */
  readonly hostOriginX: number;
  readonly hostOriginY: number;
}

export const IDENTITY_TRANSFORM = 'none';

/** 解析 transform-origin 的一条轴（支持 px、%、关键字） */
function originAxis(token: string | undefined, size: number, axis: 'x' | 'y'): number {
  if (token === undefined) return size / 2;
  const t = token.trim();
  if (t === 'left' || t === 'top') return 0;
  if (t === 'right' || t === 'bottom') return size;
  if (t === 'center') return size / 2;
  if (t.endsWith('%')) return (parseFloat(t) / 100) * size;
  const v = parseFloat(t);
  if (Number.isFinite(v)) return v;
  return axis === 'x' ? size / 2 : size / 2;
}

export function parseOrigin(value: string, width: number, height: number): { readonly x: number; readonly y: number } {
  const parts = value.trim().split(/\s+/);
  let xTok = parts[0];
  let yTok = parts[1];
  // “top left”这类先写纵轴关键字的写法
  if (xTok === 'top' || xTok === 'bottom' || ((yTok === 'left' || yTok === 'right') && xTok !== undefined)) [xTok, yTok] = [yTok, xTok];
  return { x: originAxis(xTok, width, 'x'), y: originAxis(yTok, height, 'y') };
}

function translateFn(v: string): string {
  const p = v.trim().split(/\s+/);
  if (p.length >= 3) return `translate3d(${p[0] ?? '0px'}, ${p[1] ?? '0px'}, ${p[2] ?? '0px'})`;
  return `translate(${p[0] ?? '0px'}, ${p[1] ?? '0px'})`;
}

function rotateFn(v: string): string {
  const p = v.trim().split(/\s+/);
  if (p.length === 1) return `rotate(${p[0] ?? '0deg'})`;
  if (p.length === 2) {
    const axis = p[0];
    const angle = p[1] ?? '0deg';
    if (axis === 'x') return `rotateX(${angle})`;
    if (axis === 'y') return `rotateY(${angle})`;
    return `rotate(${angle})`;
  }
  return `rotate3d(${p[0] ?? '0'}, ${p[1] ?? '0'}, ${p[2] ?? '1'}, ${p[3] ?? '0deg'})`;
}

function scaleFn(v: string): string {
  const p = v.trim().split(/\s+/);
  if (p.length >= 3) return `scale3d(${p[0] ?? '1'}, ${p[1] ?? '1'}, ${p[2] ?? '1'})`;
  return `scale(${p[0] ?? '1'}, ${p[1] ?? p[0] ?? '1'})`;
}

/** 合成样式里是否带变换系属性 */
export function hasTransform(style: CompositeStyle): boolean {
  return style.transform !== undefined || style.translate !== undefined || style.rotate !== undefined || style.scale !== undefined;
}

/** 变换系属性折算为一条 transform 函数列表；无变换时返回 'none' */
export function composeTransform(style: CompositeStyle, origin: OriginContext | null): string {
  const fns: string[] = [];
  if (style.translate !== undefined && style.translate !== 'none') fns.push(translateFn(style.translate));
  if (style.rotate !== undefined && style.rotate !== 'none') fns.push(rotateFn(style.rotate));
  if (style.scale !== undefined && style.scale !== 'none') fns.push(scaleFn(style.scale));
  if (style.transform !== undefined && style.transform !== 'none' && style.transform.trim() !== '') fns.push(style.transform.trim());
  if (fns.length === 0) return IDENTITY_TRANSFORM;
  if (style.transformOrigin !== undefined && origin) {
    const o = parseOrigin(style.transformOrigin, origin.width, origin.height);
    const dx = o.x - origin.hostOriginX;
    const dy = o.y - origin.hostOriginY;
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) return `translate(${px(dx)}, ${px(dy)}) ${fns.join(' ')} translate(${px(-dx)}, ${px(-dy)})`;
  }
  return fns.join(' ');
}

function px(v: number): string {
  return `${String(Math.round(v * 1000) / 1000)}px`;
}

/** 亮度系属性的关键帧片段 */
export function paintFrame(style: CompositeStyle): Record<string, string> {
  const out: Record<string, string> = {};
  if (style.opacity !== undefined) out['opacity'] = String(style.opacity);
  if (style.filter !== undefined) out['filter'] = style.filter;
  if (style.clipPath !== undefined) out['clipPath'] = style.clipPath;
  return out;
}

export function hasPaint(style: CompositeStyle): boolean {
  return style.opacity !== undefined || style.filter !== undefined || style.clipPath !== undefined;
}

/** 解析矩阵；含百分比等无法离线计算的单位时返回 null */
export function matrixOf(view: Window & typeof globalThis, transform: string): DOMMatrixReadOnly | null {
  if (transform === 'none' || transform === '') return typeof view.DOMMatrixReadOnly === 'function' ? new view.DOMMatrixReadOnly() : null;
  try {
    return new view.DOMMatrixReadOnly(transform);
  } catch {
    return null;
  }
}

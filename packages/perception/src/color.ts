export type RGBA = readonly [number, number, number, number];

/**
 * 解析计算样式中的颜色，返回 [R, G, B, A]，A 取 0-255；无法解析时为 null。
 * 新的写法（oklch、oklab、lab、lch、color(display-p3 …)）浏览器原样留在计算样式里，不认得就会把有底色的卡片当成没有外框
 */
export function parseColor(value: string): RGBA | null {
  const v = value.trim().toLowerCase();
  if (v === 'transparent' || v === '') return [0, 0, 0, 0];
  let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v);
  if (m) return [num(m[1]), num(m[2]), num(m[3]), alpha(m[4])];
  m = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(v);
  if (m) return [unit(m[1]), unit(m[2]), unit(m[3]), alpha(m[4])];
  m = /^(oklch|oklab|lab|lch|color)\(\s*([^)]*)\)$/.exec(v);
  if (!m) return null;
  const [body = '', a] = (m[2] ?? '').split('/');
  const parts = body.trim().split(/\s+/);
  const linear = toLinear(m[1] ?? '', parts);
  return linear ? [encode(linear[0]), encode(linear[1]), encode(linear[2]), alpha(a?.trim())] : null;
}

type Triple = readonly [number, number, number];

/** 换成线性 sRGB（0-1，可能出界，编码时夹住） */
function toLinear(space: string, parts: ReadonlyArray<string>): Triple | null {
  if (space === 'color') {
    const [name, ...rest] = parts;
    const [r, g, b] = rest.map((s) => part(s, 1));
    if (r === undefined || g === undefined || b === undefined) return null;
    if (name === 'srgb-linear') return [r, g, b];
    if (name === 'srgb' || name === 'a98-rgb' || name === 'rec2020') return [decode(r), decode(g), decode(b)];
    if (name !== 'display-p3') return null;
    const p: Triple = [decode(r), decode(g), decode(b)];
    return [1.2249 * p[0] - 0.2247 * p[1], -0.042 * p[0] + 1.0419 * p[1], -0.0197 * p[0] - 0.0786 * p[1] + 1.0979 * p[2]];
  }
  const ok = space.startsWith('ok');
  const polar = space.endsWith('lch');
  const l = part(parts[0], ok ? 1 : 100);
  const p1 = part(parts[1], polar ? (ok ? 0.4 : 150) : ok ? 0.4 : 125);
  const p2 = part(parts[2], polar ? 360 : ok ? 0.4 : 125);
  const hue = (p2 * Math.PI) / 180;
  const a = polar ? p1 * Math.cos(hue) : p1;
  const b = polar ? p1 * Math.sin(hue) : p2;
  if (ok) {
    const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
  }
  // CIE Lab（D50）→ 线性 sRGB
  const fy = (l + 16) / 116;
  const inv = (t: number): number => (t > 6 / 29 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = 0.96422 * inv(fy + a / 500);
  const Y = inv(fy);
  const Z = 0.82521 * inv(fy - b / 200);
  return [3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z, -0.9787684 * X + 1.9161415 * Y + 0.033454 * Z, 0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z];
}

/** 一个分量：none 当 0，百分数按满刻度折算 */
function part(s: string | undefined, full: number): number {
  const v = Number.parseFloat(s ?? '0');
  if (!Number.isFinite(v)) return 0;
  return s?.endsWith('%') === true ? (v / 100) * full : v;
}

function decode(v: number): number {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function encode(v: number): number {
  const c = Math.min(1, Math.max(0, v));
  return Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
}

/** 两个不透明颜色看上去差多少（CIE76）：1 上下几乎分不出，3 是挨在一起看得出一道边的下限 */
export function colorDistance(p: RGBA, q: RGBA): number {
  const [l1, a1, b1] = lab(p);
  const [l2, a2, b2] = lab(q);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

function lab(c: RGBA): Triple {
  const r = decode(c[0] / 255);
  const g = decode(c[1] / 255);
  const b = decode(c[2] / 255);
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function num(s: string | undefined): number {
  return Math.round(Number.parseFloat(s ?? '0'));
}

function unit(s: string | undefined): number {
  return Math.round(Math.min(1, Math.max(0, Number.parseFloat(s ?? '0'))) * 255);
}

function alpha(s: string | undefined): number {
  if (s === undefined) return 255;
  const f = s === 'none' ? 0 : s.endsWith('%') ? Number.parseFloat(s) / 100 : Number.parseFloat(s);
  return Math.round(Math.min(1, Math.max(0, f)) * 255);
}

/** 相对亮度（0-1） */
export function luminance(c: RGBA): number {
  const ch = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
}

/** 把半透明前景叠到不透明背景上 */
export function over(fg: RGBA, bg: RGBA): RGBA {
  const a = fg[3] / 255;
  return [Math.round(fg[0] * a + bg[0] * (1 - a)), Math.round(fg[1] * a + bg[1] * (1 - a)), Math.round(fg[2] * a + bg[2] * (1 - a)), 255];
}

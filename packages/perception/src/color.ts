export type RGBA = readonly [number, number, number, number];

/** 解析计算样式中的颜色（rgb / rgba / color(srgb …) / transparent），返回 [R, G, B, A]，A 取 0-255；无法解析时为 null */
export function parseColor(value: string): RGBA | null {
  const v = value.trim().toLowerCase();
  if (v === 'transparent' || v === '') return [0, 0, 0, 0];
  let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v);
  if (m) return [num(m[1]), num(m[2]), num(m[3]), alpha(m[4])];
  m = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(v);
  if (m) return [unit(m[1]), unit(m[2]), unit(m[3]), alpha(m[4])];
  return null;
}

function num(s: string | undefined): number {
  return Math.round(Number.parseFloat(s ?? '0'));
}

function unit(s: string | undefined): number {
  return Math.round(Math.min(1, Math.max(0, Number.parseFloat(s ?? '0'))) * 255);
}

function alpha(s: string | undefined): number {
  if (s === undefined) return 255;
  const f = s.endsWith('%') ? Number.parseFloat(s) / 100 : Number.parseFloat(s);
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

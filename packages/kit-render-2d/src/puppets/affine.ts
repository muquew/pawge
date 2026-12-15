/**
 * 2D 仿射矩阵 [a, b, c, d, e, f]（与 CanvasRenderingContext2D.setTransform 同序）：
 * x' = a·x + c·y + e，y' = b·x + d·y + f。全部函数写入调用方给的 out，逐帧零分配。
 */
export type Affine = Float64Array;

export function affine(): Affine {
  const m = new Float64Array(6);
  m[0] = 1;
  m[3] = 1;
  return m;
}

export function setIdentity(out: Affine): Affine {
  out[0] = 1;
  out[1] = 0;
  out[2] = 0;
  out[3] = 1;
  out[4] = 0;
  out[5] = 0;
  return out;
}

/** 平移 · 旋转 · 缩放 */
export function setTRS(out: Affine, x: number, y: number, rot: number, sx: number, sy: number): Affine {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  out[0] = c * sx;
  out[1] = s * sx;
  out[2] = -s * sy;
  out[3] = c * sy;
  out[4] = x;
  out[5] = y;
  return out;
}

/** out = p · l（先应用 l 再应用 p）；out 可与 p 或 l 是同一数组 */
export function multiply(out: Affine, p: Affine, l: Affine): Affine {
  const a = (p[0] ?? 0) * (l[0] ?? 0) + (p[2] ?? 0) * (l[1] ?? 0);
  const b = (p[1] ?? 0) * (l[0] ?? 0) + (p[3] ?? 0) * (l[1] ?? 0);
  const c = (p[0] ?? 0) * (l[2] ?? 0) + (p[2] ?? 0) * (l[3] ?? 0);
  const d = (p[1] ?? 0) * (l[2] ?? 0) + (p[3] ?? 0) * (l[3] ?? 0);
  const e = (p[0] ?? 0) * (l[4] ?? 0) + (p[2] ?? 0) * (l[5] ?? 0) + (p[4] ?? 0);
  const f = (p[1] ?? 0) * (l[4] ?? 0) + (p[3] ?? 0) * (l[5] ?? 0) + (p[5] ?? 0);
  out[0] = a;
  out[1] = b;
  out[2] = c;
  out[3] = d;
  out[4] = e;
  out[5] = f;
  return out;
}

export function invert(out: Affine, m: Affine): Affine {
  const a = m[0] ?? 1;
  const b = m[1] ?? 0;
  const c = m[2] ?? 0;
  const d = m[3] ?? 1;
  const e = m[4] ?? 0;
  const f = m[5] ?? 0;
  const det = a * d - b * c;
  const k = Math.abs(det) < 1e-12 ? 0 : 1 / det;
  out[0] = d * k;
  out[1] = -b * k;
  out[2] = -c * k;
  out[3] = a * k;
  out[4] = (c * f - d * e) * k;
  out[5] = (b * e - a * f) * k;
  return out;
}

export function applyX(m: Affine, x: number, y: number): number {
  return (m[0] ?? 1) * x + (m[2] ?? 0) * y + (m[4] ?? 0);
}

export function applyY(m: Affine, x: number, y: number): number {
  return (m[1] ?? 0) * x + (m[3] ?? 1) * y + (m[5] ?? 0);
}

/** 矩阵的旋转角（忽略缩放与镜像符号） */
export function rotationOf(m: Affine): number {
  return Math.atan2(m[1] ?? 0, m[0] ?? 1);
}

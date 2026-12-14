/**
 * 2D affine helpers in SVG matrix order [a, b, c, d, e, f]:
 *   x' = a·x + c·y + e,  y' = b·x + d·y + f
 * Coordinates are SVG-like (y points down), so a positive rotation turns
 * clockwise on screen, matching SVG `rotate()`.
 */

export const RAD = Math.PI / 180;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Wrap an angle in degrees to (-180, 180]. */
export function wrapDeg(a) {
  a %= 360;
  if (a > 180) a -= 360;
  else if (a <= -180) a += 360;
  return a;
}

/** translate(x, y) · rotate(rot°) · scale(sx, sy) */
export function matLocal(x, y, rot, sx, sy) {
  const r = rot * RAD;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c * sx, s * sx, -s * sy, c * sy, x, y];
}

export function matMul(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function matInvert(m) {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-9;
  const ia = m[3] / det;
  const ib = -m[1] / det;
  const ic = -m[2] / det;
  const id = m[0] / det;
  return [ia, ib, ic, id, -(ia * m[4] + ic * m[5]), -(ib * m[4] + id * m[5])];
}

export function matApply(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** World-space direction (degrees) of a matrix's local +x axis. */
export function matAngle(m) {
  return Math.atan2(m[1], m[0]) / RAD;
}

export const MAT_IDENTITY = [1, 0, 0, 1, 0, 0];

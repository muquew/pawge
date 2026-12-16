/**
 * SVG 路径规范化（导入用）：把完整的 SVG 路径语法（M L H V C S Q T A Z 及相对写法）
 * 转成躯体运行时支持的绝对子集（M / L / C / Q / Z），同时施加一个 2D 仿射变换。
 * 弧线按标准端点参数化转成三次贝塞尔（每段不超过 90°）。
 */

/** 仿射矩阵 [a, b, c, d, e, f]：x' = a·x + c·y + e，y' = b·x + d·y + f（与 DOMMatrix 同序） */
export type Affine = readonly [number, number, number, number, number, number];

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

export function multiply(m: Affine, n: Affine): Affine {
  return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
}

export function invert(m: Affine): Affine {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-12) return IDENTITY;
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

export function apply(m: Affine, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

const TOKEN = /([MLHVCSQTAZmlhvcsqtaz])|(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/g;
const ARITY: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

function fmt(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
}

/** 把一段椭圆弧（端点参数化）转成若干段三次贝塞尔的控制点（不含起点） */
function arcToCubics(x1: number, y1: number, rxIn: number, ryIn: number, phiDeg: number, large: boolean, sweep: boolean, x2: number, y2: number): number[][] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return [[x1, y1, x2, y2, x2, y2]];
  const phi = (phiDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number): number => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const segs = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)));
  const step = dt / segs;
  const k = (4 / 3) * Math.tan(step / 4);
  const out: number[][] = [];
  const pt = (t: number): [number, number] => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const deriv = (t: number): [number, number] => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  for (let i = 0; i < segs; i++) {
    const a = t1 + i * step;
    const b = a + step;
    const [ax, ay] = pt(a);
    const [bx, by] = pt(b);
    const [dax, day] = deriv(a);
    const [dbx, dby] = deriv(b);
    out.push([ax + k * dax, ay + k * day, bx - k * dbx, by - k * dby, bx, by]);
  }
  return out;
}

/** 规范化并变换路径；返回运行时子集的路径字符串 */
export function normalizePath(d: string, m: Affine = IDENTITY): string {
  const tokens: Array<string | number> = [];
  for (const t of d.matchAll(TOKEN)) {
    if (t[1]) tokens.push(t[1]);
    else if (t[2]) tokens.push(Number(t[2]));
  }
  const out: string[] = [];
  const emit = (op: string, ...pts: number[]): void => {
    const xs: string[] = [];
    for (let i = 0; i < pts.length; i += 2) {
      const [x, y] = apply(m, pts[i] ?? 0, pts[i + 1] ?? 0);
      xs.push(fmt(x), fmt(y));
    }
    out.push([op, ...xs].join(' '));
  };
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  // 上一段的第二控制点（S / T 的反射用）
  let lastC: [number, number] | null = null;
  let lastQ: [number, number] | null = null;
  while (i < tokens.length) {
    const t = tokens[i];
    if (typeof t === 'string') {
      cmd = t;
      i++;
      if (cmd === 'Z' || cmd === 'z') {
        out.push('Z');
        cx = sx;
        cy = sy;
        lastC = null;
        lastQ = null;
        cmd = '';
      }
      continue;
    }
    if (cmd === '') break;
    const up = cmd.toUpperCase();
    const rel = cmd !== up;
    const n = ARITY[up] ?? 0;
    const a: number[] = [];
    for (let k = 0; k < n; k++) {
      const v = tokens[i + k];
      a.push(typeof v === 'number' ? v : 0);
    }
    i += n;
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;
    const v = (k: number): number => a[k] ?? 0;
    switch (up) {
      case 'M':
        cx = v(0) + ox;
        cy = v(1) + oy;
        sx = cx;
        sy = cy;
        emit('M', cx, cy);
        // 隐式的后续坐标按 L 处理
        cmd = rel ? 'l' : 'L';
        lastC = lastQ = null;
        break;
      case 'L':
        cx = v(0) + ox;
        cy = v(1) + oy;
        emit('L', cx, cy);
        lastC = lastQ = null;
        break;
      case 'H':
        cx = v(0) + (rel ? cx : 0);
        emit('L', cx, cy);
        lastC = lastQ = null;
        break;
      case 'V':
        cy = v(0) + (rel ? cy : 0);
        emit('L', cx, cy);
        lastC = lastQ = null;
        break;
      case 'C': {
        const p = [v(0) + ox, v(1) + oy, v(2) + ox, v(3) + oy, v(4) + ox, v(5) + oy];
        emit('C', ...p);
        lastC = [p[2] ?? 0, p[3] ?? 0];
        lastQ = null;
        cx = p[4] ?? 0;
        cy = p[5] ?? 0;
        break;
      }
      case 'S': {
        const r1: [number, number] = lastC ? [2 * cx - lastC[0], 2 * cy - lastC[1]] : [cx, cy];
        const p = [v(0) + ox, v(1) + oy, v(2) + ox, v(3) + oy];
        emit('C', r1[0], r1[1], ...p);
        lastC = [p[0] ?? 0, p[1] ?? 0];
        lastQ = null;
        cx = p[2] ?? 0;
        cy = p[3] ?? 0;
        break;
      }
      case 'Q': {
        const p = [v(0) + ox, v(1) + oy, v(2) + ox, v(3) + oy];
        emit('Q', ...p);
        lastQ = [p[0] ?? 0, p[1] ?? 0];
        lastC = null;
        cx = p[2] ?? 0;
        cy = p[3] ?? 0;
        break;
      }
      case 'T': {
        const q: [number, number] = lastQ ? [2 * cx - lastQ[0], 2 * cy - lastQ[1]] : [cx, cy];
        const ex = v(0) + ox;
        const ey = v(1) + oy;
        emit('Q', q[0], q[1], ex, ey);
        lastQ = q;
        lastC = null;
        cx = ex;
        cy = ey;
        break;
      }
      case 'A': {
        const ex = v(5) + ox;
        const ey = v(6) + oy;
        for (const c of arcToCubics(cx, cy, v(0), v(1), v(2), v(3) !== 0, v(4) !== 0, ex, ey)) emit('C', ...c);
        cx = ex;
        cy = ey;
        lastC = lastQ = null;
        break;
      }
    }
  }
  return out.join(' ');
}

/** 椭圆（可含旋转与非均匀变换）转成四段三次贝塞尔路径 */
export function ellipsePath(cx: number, cy: number, rx: number, ry: number, m: Affine = IDENTITY): string {
  const k = 0.5522847498;
  const d = [
    `M ${String(cx + rx)} ${String(cy)}`,
    `C ${String(cx + rx)} ${String(cy + ry * k)} ${String(cx + rx * k)} ${String(cy + ry)} ${String(cx)} ${String(cy + ry)}`,
    `C ${String(cx - rx * k)} ${String(cy + ry)} ${String(cx - rx)} ${String(cy + ry * k)} ${String(cx - rx)} ${String(cy)}`,
    `C ${String(cx - rx)} ${String(cy - ry * k)} ${String(cx - rx * k)} ${String(cy - ry)} ${String(cx)} ${String(cy - ry)}`,
    `C ${String(cx + rx * k)} ${String(cy - ry)} ${String(cx + rx)} ${String(cy - ry * k)} ${String(cx + rx)} ${String(cy)}`,
    'Z',
  ].join(' ');
  return normalizePath(d, m);
}

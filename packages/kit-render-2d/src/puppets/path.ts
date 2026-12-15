/**
 * SVG 路径子集解析（M / L / H / V / C / Q / Z 及其相对写法）。
 * 运行时从不把字符串交给 Path2D 或 innerHTML：解析成数值命令后逐条 moveTo / lineTo / bezierCurveTo 绘制，
 * 蒙皮路径因此可以逐控制点变形（蓝图 2.3 CSP 免疫分级第 1 条）。
 */
export type PathOp = 'M' | 'L' | 'C' | 'Q' | 'Z';

export interface PathCommand {
  readonly op: PathOp;
  /** 绝对坐标：M / L 两个数，Q 四个，C 六个，Z 无 */
  readonly pts: ReadonlyArray<number>;
}

const ARITY: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, Z: 0 };
const TOKEN = /([MLHVCQZmlhvcqz])|(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/g;

export function parsePath(d: string): PathCommand[] {
  const out: PathCommand[] = [];
  const tokens: Array<string | number> = [];
  for (const m of d.matchAll(TOKEN)) {
    if (m[1]) tokens.push(m[1]);
    else if (m[2]) tokens.push(Number(m[2]));
  }
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  while (i < tokens.length) {
    const t = tokens[i];
    if (typeof t === 'string') {
      cmd = t;
      i++;
      if (cmd === 'Z' || cmd === 'z') {
        out.push({ op: 'Z', pts: [] });
        cx = sx;
        cy = sy;
        cmd = '';
      }
      continue;
    }
    if (cmd === '') throw new Error(`路径数据格式错误：数字之前缺少命令（${d.slice(0, 40)}）`);
    const upper = cmd.toUpperCase();
    const rel = cmd !== upper;
    const n = ARITY[upper] ?? 0;
    const args: number[] = [];
    for (let k = 0; k < n; k++) {
      const v = tokens[i + k];
      if (typeof v !== 'number') throw new Error(`路径数据格式错误：${cmd} 需要 ${String(n)} 个数`);
      args.push(v);
    }
    i += n;
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;
    switch (upper) {
      case 'M':
        cx = (args[0] ?? 0) + ox;
        cy = (args[1] ?? 0) + oy;
        sx = cx;
        sy = cy;
        out.push({ op: 'M', pts: [cx, cy] });
        cmd = rel ? 'l' : 'L'; // 之后的坐标对按 lineTo 处理（SVG 规范）
        break;
      case 'L':
        cx = (args[0] ?? 0) + ox;
        cy = (args[1] ?? 0) + oy;
        out.push({ op: 'L', pts: [cx, cy] });
        break;
      case 'H':
        cx = (args[0] ?? 0) + ox;
        out.push({ op: 'L', pts: [cx, cy] });
        break;
      case 'V':
        cy = (args[0] ?? 0) + oy;
        out.push({ op: 'L', pts: [cx, cy] });
        break;
      case 'Q': {
        const pts = [(args[0] ?? 0) + ox, (args[1] ?? 0) + oy, (args[2] ?? 0) + ox, (args[3] ?? 0) + oy];
        cx = pts[2] ?? cx;
        cy = pts[3] ?? cy;
        out.push({ op: 'Q', pts });
        break;
      }
      case 'C': {
        const pts = [(args[0] ?? 0) + ox, (args[1] ?? 0) + oy, (args[2] ?? 0) + ox, (args[3] ?? 0) + oy, (args[4] ?? 0) + ox, (args[5] ?? 0) + oy];
        cx = pts[4] ?? cx;
        cy = pts[5] ?? cy;
        out.push({ op: 'C', pts });
        break;
      }
      default:
        throw new Error(`不支持的路径命令：${cmd}`);
    }
  }
  return out;
}

/** 把命令序列追加到当前路径；xs / ys 为已变换的控制点坐标（与 flattenPoints 同序），省略时用原坐标 */
export function tracePath(ctx: CanvasRenderingContext2D, cmds: ReadonlyArray<PathCommand>, xs?: Float64Array, ys?: Float64Array): void {
  let k = 0;
  const X = (j: number, raw: number): number => (xs ? (xs[k + j] ?? raw) : raw);
  const Y = (j: number, raw: number): number => (ys ? (ys[k + j] ?? raw) : raw);
  for (const c of cmds) {
    const p = c.pts;
    switch (c.op) {
      case 'M':
        ctx.moveTo(X(0, p[0] ?? 0), Y(0, p[1] ?? 0));
        k += 1;
        break;
      case 'L':
        ctx.lineTo(X(0, p[0] ?? 0), Y(0, p[1] ?? 0));
        k += 1;
        break;
      case 'Q':
        ctx.quadraticCurveTo(X(0, p[0] ?? 0), Y(0, p[1] ?? 0), X(1, p[2] ?? 0), Y(1, p[3] ?? 0));
        k += 2;
        break;
      case 'C':
        ctx.bezierCurveTo(X(0, p[0] ?? 0), Y(0, p[1] ?? 0), X(1, p[2] ?? 0), Y(1, p[3] ?? 0), X(2, p[4] ?? 0), Y(2, p[5] ?? 0));
        k += 3;
        break;
      case 'Z':
        ctx.closePath();
        break;
    }
  }
}

/** 全部控制点（按出现顺序），用于蒙皮与包围盒 */
export function flattenPoints(cmds: ReadonlyArray<PathCommand>): { readonly xs: Float64Array; readonly ys: Float64Array } {
  const n = cmds.reduce((s, c) => s + c.pts.length / 2, 0);
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  let k = 0;
  for (const c of cmds) {
    for (let j = 0; j < c.pts.length; j += 2) {
      xs[k] = c.pts[j] ?? 0;
      ys[k] = c.pts[j + 1] ?? 0;
      k++;
    }
  }
  return { xs, ys };
}

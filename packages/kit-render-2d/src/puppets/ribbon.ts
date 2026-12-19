import type { Rgb } from '../palette.js';

/**
 * 布带式物理链的绘制风格：带墨线描边的扁平布条，沿长度翻转时露出深色背面，末端燕尾剪口。
 * 未声明时物理链按旧样式画成渐细圆头线条。
 */
export interface ChainRibbonStyle {
  /** 描边宽度（角色像素，scale = 1）；0 表示不描边 */
  readonly outlineWidth: number;
  /** 背面颜色：主色向描边色混合的比例 [0, 1]（随色板拟态一起变化） */
  readonly underside: number;
  /** 全长上的基础翻面次数（半圈为 1） */
  readonly twist: number;
  /** 弯曲带来的额外翻面：每弧度弯曲累计的相位（弧度） */
  readonly bendTwist: number;
  /** 燕尾剪口深度，相对尖端宽度的比例；0 为平头 */
  readonly fork: number;
  /** 翻到侧面时布条最窄的可见宽度比例 (0, 1]；越接近 1 越像硬挺的缎带 */
  readonly minWidth: number;
  /** 缎面光泽 [0, 1]：正面沿一侧加一道亮带、另一侧压一道暗带，表现布面的弧度；缺省 0 */
  readonly sheen?: number | undefined;
}

export function isChainRibbonStyle(v: unknown): v is ChainRibbonStyle {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  const n = (k: string, lo: number, hi: number): boolean => typeof o[k] === 'number' && Number.isFinite(o[k]) && (o[k]) >= lo && (o[k]) <= hi;
  return n('outlineWidth', 0, 20) && n('underside', 0, 1) && n('twist', 0, 8) && n('bendTwist', 0, 8) && n('fork', 0, 2) && n('minWidth', 0.01, 1) && (o['sheen'] === undefined || n('sheen', 0, 1));
}

/** 每段细分数：把物理节点连成平滑的 Catmull-Rom 曲线 */
const SUB = 5;
const MAX_SAMPLES = 64 * SUB + 1;

/** 复用的采样缓冲（零分配） */
const PX = new Float32Array(MAX_SAMPLES);
const PY = new Float32Array(MAX_SAMPLES);
const LX = new Float32Array(MAX_SAMPLES);
const LY = new Float32Array(MAX_SAMPLES);
const RX = new Float32Array(MAX_SAMPLES);
const RY = new Float32Array(MAX_SAMPLES);
const FACE = new Float32Array(MAX_SAMPLES);

function mix(a: Rgb, b: Rgb, t: number): string {
  const r = Math.round(a[0] + (b[0] - a[0]) * t);
  const g = Math.round(a[1] + (b[1] - a[1]) * t);
  const bl = Math.round(a[2] + (b[2] - a[2]) * t);
  return `rgb(${String(r)}, ${String(g)}, ${String(bl)})`;
}

export interface RibbonColors {
  readonly front: Rgb;
  readonly outline: Rgb;
}

/**
 * 画一条布带。nodes 为世界坐标的物理节点，width 为 [根宽, 尖宽]（已乘缩放），s 为当前缩放。
 */
export function drawRibbon(
  ctx: CanvasRenderingContext2D,
  nodes: ReadonlyArray<{ readonly x: number; readonly y: number }>,
  width: readonly [number, number],
  style: ChainRibbonStyle,
  colors: RibbonColors,
  s: number,
): void {
  const segs = nodes.length - 1;
  if (segs < 1) return;
  // 1) 平滑脊线
  let n = 0;
  for (let i = 0; i < segs && n < MAX_SAMPLES - 1; i++) {
    const p0 = nodes[Math.max(0, i - 1)];
    const p1 = nodes[i];
    const p2 = nodes[i + 1];
    const p3 = nodes[Math.min(segs, i + 2)];
    if (!p0 || !p1 || !p2 || !p3) continue;
    for (let k = 0; k < SUB && n < MAX_SAMPLES - 1; k++) {
      const t = k / SUB;
      const t2 = t * t;
      const t3 = t2 * t;
      PX[n] = 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      PY[n] = 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      n++;
    }
  }
  const last = nodes[segs];
  if (!last) return;
  PX[n] = last.x;
  PY[n] = last.y;
  n++;
  if (n < 2) return;

  // 2) 两侧边线：法线 × 半宽 × 翻面系数（cos 过零即布条翻到背面，两条边线自然交叉成扭转）
  let bend = 0;
  let prevA = Math.atan2((PY[1] ?? 0) - (PY[0] ?? 0), (PX[1] ?? 0) - (PX[0] ?? 0));
  for (let i = 0; i < n; i++) {
    const a = i + 1 < n ? i : i - 1;
    const dx = (PX[a + 1] ?? 0) - (PX[a] ?? 0);
    const dy = (PY[a + 1] ?? 0) - (PY[a] ?? 0);
    const ang = Math.atan2(dy, dx);
    let d = ang - prevA;
    if (d > Math.PI) d -= 2 * Math.PI;
    else if (d < -Math.PI) d += 2 * Math.PI;
    bend += d;
    prevA = ang;
    const u = i / (n - 1);
    const phase = u * style.twist * Math.PI + bend * style.bendTwist;
    // 翻面只改变颜色与可见宽度，边线不交叉：布条始终是一条连续的扁带（设定图 02）
    const c = Math.cos(phase);
    // 根部被结压住，始终正面朝外
    const root = Math.min(1, u * 6);
    FACE[i] = c * root + (1 - root);
    const f = style.minWidth + (1 - style.minWidth) * Math.abs(c);
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    // 中段最宽：根部收紧、尖端略收（与设定图的布带轮廓一致）
    // 根部收紧，三成长度处展到全宽，之后保持等宽（尖端由燕尾收口）
    const w = (width[0] + (width[1] - width[0]) * Math.min(1, u / 0.3)) * 0.5 * f;
    LX[i] = (PX[i] ?? 0) + nx * w;
    LY[i] = (PY[i] ?? 0) + ny * w;
    RX[i] = (PX[i] ?? 0) - nx * w;
    RY[i] = (PY[i] ?? 0) - ny * w;
  }

  const frontCss = mix(colors.front, colors.front, 0); // 同色混合即转 CSS 串
  const backCss = mix(colors.front, colors.outline, style.underside);
  const foldCss = mix(colors.front, colors.outline, style.underside * 0.5);

  // 3) 按正反面分段填充（同面连续段合成一个多边形，避免接缝）
  let start = 0;
  for (let i = 1; i <= n; i++) {
    const end = i === n || (FACE[i] ?? 1) >= 0 !== (FACE[start] ?? 1) >= 0;
    if (!end) continue;
    const stop = Math.min(n - 1, i);
    ctx.fillStyle = (FACE[start] ?? 1) >= 0 ? frontCss : backCss;
    ctx.beginPath();
    ctx.moveTo(LX[start] ?? 0, LY[start] ?? 0);
    for (let j = start + 1; j <= stop; j++) ctx.lineTo(LX[j] ?? 0, LY[j] ?? 0);
    if (stop === n - 1) tip(ctx, n, width[1] * style.fork);
    for (let j = stop; j >= start; j--) ctx.lineTo(RX[j] ?? 0, RY[j] ?? 0);
    ctx.closePath();
    ctx.fill();
    start = i;
  }

  // 3b) 缎面：正面段上一侧亮带、一侧暗带（随翻面强弱，侧面时收窄）
  const sheen = style.sheen ?? 0;
  if (sheen > 0) {
    const lightCss = mix(colors.front, [255, 255, 255], 0.45 * sheen);
    const darkCss = mix(colors.front, colors.outline, 0.22 * sheen);
    band(ctx, n, 0.12, 0.62, lightCss, 0.85);
    band(ctx, n, -0.92, -0.35, darkCss, 0.7);
  }

  // 4) 折痕阴影：翻面处画一道柔和的暗线
  ctx.strokeStyle = foldCss;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(0.5, 0.9 * s);
  ctx.beginPath();
  for (let i = 1; i < n; i++) {
    if ((FACE[i] ?? 1) >= 0 === (FACE[i - 1] ?? 1) >= 0) continue;
    ctx.moveTo(LX[i] ?? 0, LY[i] ?? 0);
    ctx.lineTo(RX[i] ?? 0, RY[i] ?? 0);
  }
  ctx.stroke();

  // 5) 墨线轮廓
  if (style.outlineWidth > 0) {
    ctx.strokeStyle = mix(colors.outline, colors.outline, 0);
    ctx.lineWidth = Math.max(0.6, style.outlineWidth * s);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(LX[0] ?? 0, LY[0] ?? 0);
    for (let j = 1; j < n; j++) ctx.lineTo(LX[j] ?? 0, LY[j] ?? 0);
    tip(ctx, n, width[1] * style.fork);
    for (let j = n - 1; j >= 0; j--) ctx.lineTo(RX[j] ?? 0, RY[j] ?? 0);
    ctx.stroke();
  }
}

/**
 * 正面段上的一条纵向色带：a、b 为相对脊线的位置（-1 右边线 … 0 脊线 … 1 左边线），
 * 只画在正面朝外且根部之后的样本上，两端随翻面淡出。
 */
function band(ctx: CanvasRenderingContext2D, n: number, a: number, b: number, css: string, alpha: number): void {
  const at = (i: number, k: number, xs: boolean): number => {
    const p = xs ? (PX[i] ?? 0) : (PY[i] ?? 0);
    const e = k >= 0 ? (xs ? (LX[i] ?? 0) : (LY[i] ?? 0)) : xs ? (RX[i] ?? 0) : (RY[i] ?? 0);
    return p + (e - p) * Math.abs(k);
  };
  ctx.save();
  ctx.fillStyle = css;
  let i = 0;
  while (i < n) {
    while (i < n && (FACE[i] ?? 0) < 0.25) i++;
    const s0 = i;
    while (i < n && (FACE[i] ?? 0) >= 0.25) i++;
    const s1 = Math.min(n - 2, i - 1);
    if (s1 - s0 < 2) continue;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(at(s0, a, true), at(s0, a, false));
    for (let j = s0 + 1; j <= s1; j++) {
      // 中段最宽，两端收成尖，像一道光
      const t = (j - s0) / (s1 - s0);
      const k = Math.sin(t * Math.PI);
      const m = (a + b) / 2;
      const kk = m + (a - m) * k;
      ctx.lineTo(at(j, kk, true), at(j, kk, false));
    }
    for (let j = s1; j >= s0; j--) {
      const t = (j - s0) / (s1 - s0);
      const k = Math.sin(t * Math.PI);
      const m = (a + b) / 2;
      const kk = m + (b - m) * k;
      ctx.lineTo(at(j, kk, true), at(j, kk, false));
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** 燕尾：从左侧尖角折到剪口再到右侧尖角 */
function tip(ctx: CanvasRenderingContext2D, n: number, depth: number): void {
  if (depth <= 0) return;
  const i = n - 1;
  const dx = (PX[i] ?? 0) - (PX[i - 1] ?? 0);
  const dy = (PY[i] ?? 0) - (PY[i - 1] ?? 0);
  const len = Math.hypot(dx, dy) || 1;
  ctx.lineTo((PX[i] ?? 0) - (dx / len) * depth, (PY[i] ?? 0) - (dy / len) * depth);
  ctx.lineTo(RX[i] ?? 0, RY[i] ?? 0);
}

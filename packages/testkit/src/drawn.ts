import { IDENTITY, inverse, moved, times, type Matrix, type RecordedCall } from './recording-context.js';

/** 一块东西往这么多个方向各伸到多远：转一圈均分，0 是右，顺时针（y 朝下） */
export const WAYS = 16;
const DIRS = Array.from({ length: WAYS }, (_, k) => [Math.cos((2 * Math.PI * k) / WAYS), Math.sin((2 * Math.PI * k) / WAYS)] as const);

/**
 * 画出来的一块（视口坐标），只记它往四面八方各伸到了哪儿。
 * 不记轮廓上的点：宠物转身是转到正对着人时左右一翻，画面没变，点的先后却反了。
 * 像素画没有轮廓，整只算一块：伸到哪儿记的是重心，另外留着那些格子，好比对前后两帧是不是同一幅画
 */
export interface DrawnPart {
  /** 用什么笔画的、有几个点：同一块东西前后两帧是一样的 */
  readonly key: string;
  /** 每个方向（见 WAYS）上最远的那一点，到原点的距离在这个方向上的分量 */
  readonly reach: ReadonlyArray<number>;
  /** 给剪掉了一截：正躲到卡片的边后面去 */
  readonly cut?: boolean;
  /** 像素画的格子，四个一组：左、上、右、下 */
  readonly cells?: Float32Array;
}

/** 左、上、右、下 */
type Box = readonly [x0: number, y0: number, x1: number, y1: number];
type Point = readonly [x: number, y: number];

function boxOf(p: ReadonlyArray<Point>): Box {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of p) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

const shared = (a: Box, b: Box | null): Box => (b ? [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])] : a);
/** 这些点往四面八方各伸到了哪儿 */
export const reachOf = (p: ReadonlyArray<Point>): number[] => DIRS.map(([dx, dy]) => p.reduce((far, [x, y]) => Math.max(far, x * dx + y * dy), -Infinity));
/** 换个原点：脚在 (x, y)，量它相对脚伸到哪儿 */
export const reachFrom = (reach: ReadonlyArray<number>, x: number, y: number): number[] => reach.map((r, k) => r - x * (DIRS[k]?.[0] ?? 0) - y * (DIRS[k]?.[1] ?? 0));
/** 正中在哪儿 */
export const middleOf = (reach: ReadonlyArray<number>): Point => {
  const [r, d, l, u] = [0, 1, 2, 3].map((q) => reach[(q * WAYS) / 4] ?? 0);
  return [((r ?? 0) - (l ?? 0)) / 2, ((d ?? 0) - (u ?? 0)) / 2];
};
/** 最长的那一边有多长 */
export const lengthOf = (reach: ReadonlyArray<number>): number => Math.max(...reach.map((r, k) => r + (reach[(k + WAYS / 2) % WAYS] ?? 0)));

/** 曲线只记两头：中间的控制点不在线上 */
const END_AT: Readonly<Record<string, number>> = { moveTo: 0, lineTo: 0, quadraticCurveTo: 2, bezierCurveTo: 4 };
/** 比这更透的看不出是身子：地上的影子、淡没了的 */
const SEE_THROUGH = 0.3;

/** 颜色本身有多实：rgba()、#RRGGBBAA 里带着 */
function solid(paint: string): number {
  const rgba = /^rgba\(.*[,/]\s*([\d.]+)(%?)\s*\)$/.exec(paint);
  if (rgba) return Number(rgba[1]) / (rgba[2] === '%' ? 100 : 1);
  const hex = /^#[\da-f]{6}([\da-f]{2})$/i.exec(paint);
  return hex ? parseInt(hex[1] ?? 'ff', 16) / 255 : paint === 'transparent' ? 0 : 1;
}

/**
 * 把一帧的绘制记录（createRecordingContext2D）读成一块块东西：在屏幕上的哪儿、伸到多远。
 * 量宠物动得顺不顺要看真画出来的样子：骨架里的数再平滑，画的时候换了层、换了边，看着还是跳一下
 */
export function readDrawn(calls: ReadonlyArray<RecordedCall>): DrawnPart[] {
  const out: DrawnPart[] = [];
  interface State {
    readonly m: Matrix;
    /** 剪裁过以后看得见的那一块：躲进卡片里的脚照样在画，只是看不见 */
    readonly shown: Box | null;
    readonly alpha: number;
    readonly erasing: boolean;
    readonly fill: string;
    readonly stroke: string;
  }
  let now: State = { m: IDENTITY, shown: null, alpha: 1, erasing: false, fill: '', stroke: '' };
  const stack: State[] = [];
  // 槽位画布一上来设的那个，是视口坐标到画布像素：倒回去，读出来就是视口坐标
  let base: Matrix | null = null;
  let path: Point[] = [];
  /** 这条轮廓已经算过了：先填色再描边的是同一块 */
  let counted = false;
  const at = (x: number, y: number): Point => [now.m[0] * x + now.m[2] * y + now.m[4], now.m[1] * x + now.m[3] * y + now.m[5]];
  const cells: number[] = [];
  for (const { method, args } of calls) {
    const n = (i: number): number => Number(args[i] ?? 0);
    if (method === 'setTransform') {
      const to: Matrix = [n(0), n(1), n(2), n(3), n(4), n(5)];
      base ??= inverse(to);
      now = { ...now, m: times(base, to) };
      continue;
    }
    const then = moved(now.m, method, args);
    if (then) {
      now = { ...now, m: then };
      continue;
    }
    const end = END_AT[method];
    if (end !== undefined) {
      path.push(at(n(end), n(end + 1)));
      continue;
    }
    switch (method) {
      case 'save':
        stack.push(now);
        break;
      case 'restore':
        now = stack.pop() ?? now;
        break;
      case 'rect':
        path.push(at(n(0), n(1)), at(n(0) + n(2), n(1)), at(n(0) + n(2), n(1) + n(3)), at(n(0), n(1) + n(3)));
        break;
      case 'clip':
        if (path.length > 0) now = { ...now, shown: shared(boxOf(path), now.shown) };
        break;
      case 'set:globalCompositeOperation':
        now = { ...now, erasing: String(args[0]).startsWith('destination') };
        break;
      case 'set:globalAlpha':
        now = { ...now, alpha: n(0) };
        break;
      case 'set:fillStyle':
        now = { ...now, fill: String(args[0]) };
        break;
      case 'set:strokeStyle':
        now = { ...now, stroke: String(args[0]) };
        break;
      case 'beginPath':
        path = [];
        counted = false;
        break;
      case 'fill':
      case 'stroke': {
        const paint = now[method];
        if (now.erasing || counted || path.length < 3 || now.alpha * solid(paint) < SEE_THROUGH) break;
        counted = true;
        const all = boxOf(path);
        const box = shared(all, now.shown);
        if (box[0] >= box[2] || box[1] >= box[3]) break;
        const reach = reachOf(path.map(([x, y]) => [Math.min(box[2], Math.max(box[0], x)), Math.min(box[3], Math.max(box[1], y))] as const));
        // 填完色另起一笔描边的，也还是同一块
        if (!out.some((o) => o.reach.every((r, k) => Math.abs(r - (reach[k] ?? 0)) < 0.01))) out.push({ key: `${method} ${paint} ${String(path.length)}`, reach, cut: box.some((v, k) => v !== all[k]) });
        break;
      }
      case 'fillRect': {
        if (now.erasing || now.alpha * solid(now.fill) < SEE_THROUGH) break;
        const [x0, y0] = at(n(0), n(1));
        const [x1, y1] = at(n(0) + n(2), n(1) + n(3));
        cells.push(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1));
        break;
      }
    }
  }
  let [x, y, area] = [0, 0, 0];
  for (let i = 0; i < cells.length; i += 4) {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = cells.slice(i, i + 4);
    const a = (x1 - x0) * (y1 - y0);
    x += (a * (x0 + x1)) / 2;
    y += (a * (y0 + y1)) / 2;
    area += a;
  }
  if (area > 0) out.push({ key: 'pixels', reach: reachOf([[x / area, y / area]]), cells: Float32Array.from(cells) });
  return out;
}

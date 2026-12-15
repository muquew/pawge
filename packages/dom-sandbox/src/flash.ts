/**
 * 光敏安全（蓝图 5.5 第 7 条）：每秒亮度大幅翻转不超过 3 次；大面积（> 25% 视口）一律不许闪。
 * 亮度取 opacity 与 filter 中 brightness / invert / opacity 的乘积近似；超限的值被平滑而不是拒绝，
 * 使技能照常进行、只是表现更柔和。
 *
 * “大幅翻转”按极值计：亮度相对上一个极值变化达到 FLASH_DELTA 记一次，之后以新值为极值，
 * 同向继续变化时极值跟着推进。这样小步慢爬累计起来的大变化同样被计入，无法用分段绕过。
 */
import type { CompositeStyle } from '@pawge/contracts';
import { FLASH_DELTA, FLASH_LARGE_AREA_STEP, FLASH_MAX_PER_SEC } from './constants.js';

const WINDOW_MS = 1000;

function brightnessOfFilter(filter: string | undefined): number {
  if (filter === undefined) return 1;
  let f = 1;
  for (const m of filter.matchAll(/(brightness|invert|opacity)\(\s*([\d.]+)(%?)\s*\)/g)) {
    const v = Number(m[2]) / (m[3] === '%' ? 100 : 1);
    if (!Number.isFinite(v)) continue;
    if (m[1] === 'brightness') f *= v;
    else if (m[1] === 'opacity') f *= clamp01(v);
    else f *= Math.abs(1 - 2 * clamp01(v)); // invert(0.5) 近似全灰
  }
  return f;
}

/** 从合成样式估计相对亮度（1 = 原样）；样式里没有影响亮度的属性时返回 null */
export function luminanceOf(style: Pick<CompositeStyle, 'opacity' | 'filter'>): number | null {
  if (style.opacity === undefined && style.filter === undefined) return null;
  return (style.opacity !== undefined ? clamp01(style.opacity) : 1) * brightnessOfFilter(style.filter);
}

/** 把样式的亮度调到目标值：优先调 opacity；没有 opacity 时在 filter 末尾追加 brightness */
function withLuminance(style: CompositeStyle, from: number, to: number): CompositeStyle {
  if (Math.abs(from - to) < 1e-6) return style;
  const f = brightnessOfFilter(style.filter);
  if (style.opacity !== undefined && f > 0) return { ...style, opacity: clamp01(to / f) };
  if (from > 0) return { ...style, filter: `${style.filter ?? ''} brightness(${(to / from).toFixed(4)})`.trim() };
  // 原样式把亮度压到 0（如 brightness(0)）且没有 opacity：改用 opacity 表达目标亮度
  return { ...style, filter: 'none', opacity: clamp01(to) };
}

/** 统计一串亮度值里的大幅翻转次数 */
function transitions(values: ReadonlyArray<number>): number {
  let anchor: number | null = null;
  let dir = 0;
  let n = 0;
  for (const v of values) {
    if (anchor === null) {
      anchor = v;
      continue;
    }
    const d = v - anchor;
    if (dir !== 0 && Math.sign(d) === dir) {
      anchor = v; // 同向继续：推进极值
      continue;
    }
    if (Math.abs(d) >= FLASH_DELTA) {
      n++;
      dir = Math.sign(d);
      anchor = v;
    }
  }
  return n;
}

/**
 * 在不超过上限的前提下，取最接近 target 的值：先试 target 本身，超限时把它收拢到
 * 上一个值 ±(FLASH_DELTA - ε) 以内的二分搜索结果（不再构成新的翻转）。
 */
function admissible(history: ReadonlyArray<number>, prev: number, target: number): number {
  if (transitions([...history, target]) <= FLASH_MAX_PER_SEC) return target;
  let lo = prev;
  let hi = target;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (transitions([...history, mid]) <= FLASH_MAX_PER_SEC) lo = mid;
    else hi = mid;
  }
  return lo;
}

export class FlashGuard {
  readonly #largeArea: boolean;
  readonly #now: () => number;
  readonly #history: Array<{ t: number; v: number }> = [];

  constructor(largeArea: boolean, now: () => number) {
    this.#largeArea = largeArea;
    this.#now = now;
  }

  /** 实时 set() 前调用：返回安全的样式 */
  filter(style: CompositeStyle): CompositeStyle {
    const l = luminanceOf(style);
    if (l === null) return style;
    const now = this.#now();
    while (this.#history.length > 1 && now - (this.#history[1]?.t ?? now) > WINDOW_MS) this.#history.shift();
    const prev = this.#history[this.#history.length - 1]?.v ?? 1;
    let next: number;
    if (this.#largeArea) next = prev + Math.max(-FLASH_LARGE_AREA_STEP, Math.min(FLASH_LARGE_AREA_STEP, l - prev));
    else next = admissible(this.#history.length > 0 ? this.#history.map((h) => h.v) : [1], prev, l);
    this.#history.push({ t: now, v: next });
    return withLuminance(style, l, next);
  }
}

/**
 * 一次性关键帧动画（play）提交前的频率校验：把整段动画按时间展开，
 * 大幅翻转过密或大面积闪烁时，把相应关键帧的亮度朝前一帧收拢。
 */
export function smoothKeyframes<K extends CompositeStyle & { readonly offset?: number | undefined }>(frames: ReadonlyArray<K>, durationMs: number, largeArea: boolean): K[] {
  const out: K[] = [];
  const n = frames.length;
  const history: Array<{ t: number; v: number }> = [];
  let prevT = 0;
  for (let i = 0; i < n; i++) {
    const f = frames[i];
    if (!f) continue;
    const l = luminanceOf(f);
    if (l === null) {
      out.push(f);
      continue;
    }
    const t = (f.offset ?? (n === 1 ? 1 : i / (n - 1))) * durationMs;
    while (history.length > 1 && t - (history[1]?.t ?? t) > WINDOW_MS) history.shift();
    const prev = history[history.length - 1]?.v ?? 1;
    let next: number;
    if (largeArea) {
      // 大面积：每 100ms 最多变化一个步长
      const maxStep = Math.max(FLASH_LARGE_AREA_STEP, ((t - prevT) / 100) * FLASH_LARGE_AREA_STEP);
      next = prev + Math.max(-maxStep, Math.min(maxStep, l - prev));
    } else next = admissible(history.length > 0 ? history.map((h) => h.v) : [1], prev, l);
    history.push({ t, v: next });
    prevT = t;
    out.push(withLuminance(f, l, next) as K);
  }
  return out;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

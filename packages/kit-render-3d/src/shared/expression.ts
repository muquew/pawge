// 同源副本：与 packages/kit-render-2d/src/expression.ts 的正文逐字一致（工具包之间不互引，蓝图 1.3）。改动须两边同步，pnpm deps:check 会比对。
import type { PuppetFrameInput } from '@pawge/contracts';

export interface ExpressionState {
  /** 当前各表情权重（总和 1），交叉淡化期间有两个非零项 */
  readonly weights: ReadonlyMap<string, number>;
  /** 主导表情 */
  readonly dominant: string;
  /** 眼睑张开度 [0, 1]，眨眼时短暂到 0 */
  readonly eyeOpen: number;
}

export interface ExpressionOptions {
  /** 表情交叉淡化时长（秒），默认 0.15 */
  readonly blendSec?: number | undefined;
  readonly random?: (() => number) | undefined;
}

/** 眨眼间隔（秒）随 blinkMode：fast 1.6–2.6、normal 3–5、slow 5–8；单次眨眼 0.12s */
const BLINK_INTERVAL: Readonly<Record<PuppetFrameInput['blinkMode'], readonly [number, number]>> = { fast: [1.6, 2.6], normal: [3, 5], slow: [5, 8] };
export const BLINK_SEC = 0.12;
/** 这些表情本身闭着眼、眯着眼，或者眼睛画成了圈圈，不再叠加眨眼 */
const EYES_SHUT = new Set(['sleepy', 'joy', 'love', 'dizzy']);

/**
 * 表情混合与眨眼（蓝图 8.1 第 3 条）：表情切换时在 blendSec 内交叉淡化（后端按权重插值五官参数或混合两套部件），
 * 眨眼节奏由大脑的 blinkMode（内驱-物理耦合）决定。
 */
export class ExpressionBlender {
  readonly #blendSec: number;
  readonly #random: () => number;
  #from = 'neutral';
  #to = 'neutral';
  #u = 1;
  #blinkIn = 2;
  #blinkT = -1;
  readonly #weights = new Map<string, number>([['neutral', 1]]);

  constructor(opts: ExpressionOptions = {}) {
    this.#blendSec = opts.blendSec ?? 0.15;
    this.#random = opts.random ?? Math.random;
  }

  step(dt: number, expression: string, blinkMode: PuppetFrameInput['blinkMode']): ExpressionState {
    if (expression !== this.#to) {
      // 淡化中途再切换：从当前主导表情接着淡
      this.#from = this.#u >= 0.5 ? this.#to : this.#from;
      this.#to = expression;
      this.#u = this.#blendSec > 0 ? 0 : 1;
    }
    this.#u = Math.min(1, this.#u + (this.#blendSec > 0 ? dt / this.#blendSec : 1));
    this.#weights.clear();
    if (this.#u >= 1 || this.#from === this.#to) this.#weights.set(this.#to, 1);
    else {
      this.#weights.set(this.#from, 1 - this.#u);
      this.#weights.set(this.#to, this.#u);
    }

    let eyeOpen = 1;
    if (this.#blinkT >= 0) {
      this.#blinkT += dt;
      const p = this.#blinkT / BLINK_SEC;
      if (p >= 1) this.#blinkT = -1;
      else eyeOpen = Math.abs(1 - p * 2);
    } else {
      this.#blinkIn -= dt;
      if (this.#blinkIn <= 0) {
        const [lo, hi] = BLINK_INTERVAL[blinkMode];
        this.#blinkIn = lo + this.#random() * (hi - lo);
        if (!EYES_SHUT.has(this.#to)) this.#blinkT = 0;
      }
    }
    return { weights: this.#weights, dominant: this.#u >= 0.5 ? this.#to : this.#from, eyeOpen };
  }
}

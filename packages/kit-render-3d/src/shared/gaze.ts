// 同源副本：与 packages/kit-render-2d/src/gaze.ts 的正文逐字一致（工具包之间不互引，蓝图 1.3）。改动须两边同步，pnpm deps:check 会比对。
import type { PuppetCapabilities, PuppetFrameInput } from '@pawge/contracts';
import { clamp } from './geometry.js';

export interface GazeState {
  /** 眼珠偏移（归一化，[-1, 1]），由后端乘以自己的眼眶半径 */
  readonly eyeX: number;
  readonly eyeY: number;
  /** 2.5D 侧转量：-1 完全朝左、0 正面、1 完全朝右 */
  readonly turn: number;
  /** turn: 'flip' 后端用的水平镜像（-1 / 1），在转身过半时翻转 */
  readonly flip: -1 | 1;
  /** turn: 'views' 后端用的视角档位：0 正面、±1 侧前、±2 侧面 */
  readonly view: -2 | -1 | 0 | 1 | 2;
}

export interface GazeOptions {
  /** 眼珠跟随的临界阻尼时间常数（秒），默认 0.08 */
  readonly eyeTau?: number | undefined;
  /** 转身时间常数，默认 0.12 */
  readonly turnTau?: number | undefined;
  /** 转身起步也柔和：换成临界阻尼弹簧，值是它的频率（Hz）；不给就按 turnTau 直接趋近 */
  readonly turnSoftHz?: number | undefined;
  /** 无注视目标时的眼神游移间隔（秒） */
  readonly saccadeEverySec?: number | undefined;
  readonly random?: (() => number) | undefined;
}

/**
 * 视线与侧转求解（蓝图 8.1 第 3 条）：把 gazeTarget、facing、turnTarget 平滑为眼珠偏移与侧转量，
 * 并按后端声明的转身方式（flip / views / continuous）给出可直接使用的翻转或视角档位。
 * 没有注视目标时做小幅随机扫视，让静止的宠物也有“在看”的感觉。
 */
export class GazeAndTurnSolver {
  readonly #o: { readonly eyeTau: number; readonly turnTau: number; readonly turnSoftHz: number; readonly saccadeEverySec: number; readonly random: () => number };
  #eyeX = 0;
  #eyeY = 0;
  #turn = 0;
  #turnVel = 0;
  #saccade = { x: 0, y: 0, t: 0 };

  constructor(opts: GazeOptions = {}) {
    this.#o = { eyeTau: opts.eyeTau ?? 0.08, turnTau: opts.turnTau ?? 0.12, turnSoftHz: opts.turnSoftHz ?? 0, saccadeEverySec: opts.saccadeEverySec ?? 2.2, random: opts.random ?? Math.random };
  }

  reset(facing: -1 | 1): void {
    this.#eyeX = 0;
    this.#eyeY = 0;
    this.#turn = facing * 0.6;
    this.#turnVel = 0;
  }

  /** headY：头部中心的视口 y（用于计算视线俯仰）；reach：视线归一化的距离尺度（px） */
  step(dt: number, input: PuppetFrameInput, headY: number, reach: number, mode: PuppetCapabilities['turn']): GazeState {
    const o = this.#o;
    let tx: number;
    let ty: number;
    if (input.gazeTarget) {
      tx = clamp((input.gazeTarget.x - input.x) / reach, -1, 1);
      ty = clamp((input.gazeTarget.y - headY) / reach, -1, 1);
    } else {
      this.#saccade.t -= dt;
      if (this.#saccade.t <= 0) {
        this.#saccade = { x: (o.random() - 0.5) * 0.6, y: (o.random() - 0.5) * 0.3, t: o.saccadeEverySec * (0.6 + o.random() * 0.8) };
      }
      tx = input.facing * 0.35 + this.#saccade.x;
      ty = this.#saccade.y;
    }
    const ke = 1 - Math.exp(-dt / o.eyeTau);
    this.#eyeX += (tx - this.#eyeX) * ke;
    this.#eyeY += (ty - this.#eyeY) * ke;

    // 侧转：显式 turnTarget 优先；否则按朝向偏到 ±0.6（四分之三侧面），被注视目标拉回正面
    const desired = input.turnTarget ?? clamp(input.facing * 0.6 + (input.gazeTarget ? tx * 0.3 : 0), -1, 1);
    if (o.turnSoftHz > 0) {
      const w = 2 * Math.PI * o.turnSoftHz;
      const h = Math.min(dt, 1 / 30);
      this.#turnVel += (w * w * (desired - this.#turn) - 2 * w * this.#turnVel) * h;
      this.#turn += this.#turnVel * h;
    } else {
      const kt = 1 - Math.exp(-dt / o.turnTau);
      this.#turn += (desired - this.#turn) * kt;
    }
    return this.state(mode);
  }

  state(mode: PuppetCapabilities['turn']): GazeState {
    const turn = this.#turn;
    const flip: -1 | 1 = turn < 0 ? -1 : 1;
    let view: GazeState['view'] = 0;
    if (mode === 'views') view = turn <= -0.75 ? -2 : turn <= -0.25 ? -1 : turn >= 0.75 ? 2 : turn >= 0.25 ? 1 : 0;
    return { eyeX: this.#eyeX, eyeY: this.#eyeY, turn, flip, view };
  }
}

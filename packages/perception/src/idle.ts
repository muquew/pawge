import { SCAN_BUDGET_MS, SCAN_FRAME_BUDGET_MS, SCAN_WAIT_MS } from './constants.js';

/**
 * 空闲时间片调度（蓝图 4.1 第 2 条）：优先 requestIdleCallback；不支持时以“下一帧 rAF 之后的 setTimeout(0)”模拟。
 * task 收到截止时间（单调毫秒），返回 true 表示还有剩余工作、需要再排一片。
 */
export class IdleRunner {
  readonly #win: Window;
  readonly #now: () => number;
  readonly #task: (deadline: number) => boolean;
  readonly #frameBudget: () => number;
  readonly #wait: () => number;
  #handle: { kind: 'idle' | 'raf' | 'timeout'; id: number } | null = null;
  #disposed = false;
  #paused = false;

  /** frameBudget：没有 requestIdleCallback、或浏览器一直没空等到了超时的，这一片排多少毫秒；wait：最多等多久 */
  constructor(win: Window, now: () => number, task: (deadline: number) => boolean, frameBudget: () => number = () => SCAN_FRAME_BUDGET_MS, wait: () => number = () => SCAN_WAIT_MS) {
    this.#win = win;
    this.#now = now;
    this.#task = task;
    this.#frameBudget = frameBudget;
    this.#wait = wait;
  }

  get scheduled(): boolean {
    return this.#handle !== null;
  }

  schedule(): void {
    if (this.#handle !== null || this.#disposed || this.#paused) return;
    const w = this.#win;
    if (typeof w.requestIdleCallback === 'function') {
      this.#handle = {
        kind: 'idle',
        id: w.requestIdleCallback((d) => {
          this.#run(d.didTimeout ? this.#frameBudget() : Math.min(d.timeRemaining(), SCAN_BUDGET_MS));
        }, { timeout: this.#wait() }),
      };
      return;
    }
    this.#handle = {
      kind: 'raf',
      id: w.requestAnimationFrame(() => {
        this.#handle = {
          kind: 'timeout',
          id: w.setTimeout(() => {
            this.#run(this.#frameBudget());
          }, 0),
        };
      }),
    };
  }

  pause(): void {
    this.#paused = true;
    this.#cancel();
  }

  resume(): void {
    this.#paused = false;
  }

  dispose(): void {
    this.#disposed = true;
    this.#cancel();
  }

  #run(budgetMs: number): void {
    this.#handle = null;
    if (this.#disposed || this.#paused) return;
    // 至少给 2ms：空闲片末尾才轮到时 timeRemaining 很小
    const more = this.#task(this.#now() + Math.max(2, budgetMs));
    if (more) this.schedule();
  }

  #cancel(): void {
    const h = this.#handle;
    this.#handle = null;
    if (!h) return;
    const w = this.#win;
    if (h.kind === 'idle') w.cancelIdleCallback(h.id);
    else if (h.kind === 'raf') w.cancelAnimationFrame(h.id);
    else w.clearTimeout(h.id);
  }
}

import type { ContactMarker } from '@pawge/contracts';

export interface ClipTiming {
  readonly duration: number;
  readonly loop: boolean;
  readonly drive: 'time' | 'gait';
  readonly speed: number;
  readonly markers: ReadonlyArray<{ readonly at: number; readonly marker: ContactMarker }>;
}

/**
 * 片段时钟：按时间或步态相位推进片段时间，并在跨过接触标记时间点时发出标记（蓝图 2.4 第 4 条）。
 * 循环片段每一圈都会重新发出；跨圈时先发尾段再发首段，保证顺序。
 */
export class ClipClock {
  #timing: ClipTiming = { duration: 0, loop: true, drive: 'time', speed: 1, markers: [] };
  /** 上一次发出标记时的片段时间；进入片段时为 -ε，使 at = 0 的标记也能发出 */
  #last = -1e-6;
  #time = 0;

  get time(): number {
    return this.#time;
  }

  get timing(): ClipTiming {
    return this.#timing;
  }

  start(timing: ClipTiming, gaitPhase: number): void {
    this.#timing = timing;
    this.#time = timing.drive === 'gait' ? this.#gaitTime(gaitPhase) : 0;
    this.#last = this.#time - 1e-6;
  }

  /** 从片段中间接起（秒）：前面的标记不补发 */
  seek(time: number): void {
    this.#time = Math.min(Math.max(0, time), this.#timing.duration);
    this.#last = this.#time;
  }

  advance(dt: number, gaitPhase: number, emit: (m: ContactMarker) => void): number {
    const { duration, loop, drive, speed } = this.#timing;
    if (duration <= 0) {
      this.#fire(this.#last, 0, emit);
      this.#last = 0;
      this.#time = 0;
      return 0;
    }
    let next: number;
    let wrapped: boolean;
    if (drive === 'gait') {
      next = this.#gaitTime(gaitPhase);
      // 相位回绕（1 → 0）视为跨圈；相位倒退一小步（抖动）不发标记
      wrapped = next < this.#time - duration * 0.5;
      if (!wrapped && next < this.#time) {
        this.#time = next;
        this.#last = Math.min(this.#last, next);
        return next;
      }
    } else {
      const raw = this.#time + Math.max(0, dt) * speed;
      wrapped = loop && raw >= duration;
      next = loop ? raw % duration : Math.min(raw, duration);
    }
    if (wrapped) {
      this.#fire(this.#last, duration, emit);
      this.#last = -1e-6;
    }
    this.#fire(this.#last, next, emit);
    this.#last = next;
    this.#time = next;
    return next;
  }

  #gaitTime(phase: number): number {
    const p = phase - Math.floor(phase);
    return p * this.#timing.duration;
  }

  #fire(from: number, to: number, emit: (m: ContactMarker) => void): void {
    if (to <= from) return;
    for (const m of this.#timing.markers) if (m.at > from && m.at <= to) emit(m.marker);
  }
}

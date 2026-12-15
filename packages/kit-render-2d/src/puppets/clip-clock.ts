import type { ContactMarker } from '@pawge/contracts';

export interface ClipTiming {
  /** 片段时长（秒） */
  readonly duration: number;
  readonly loop: boolean;
  /**
   * 'time'：按 dt 推进；'gait'：片段时间 = gaitPhase × duration，
   * 步态类姿态（walk / run / climb）的落脚与运动层的步频严格同相（蓝图 2.4 第 4 条）。
   */
  readonly drive: 'time' | 'gait';
  /** 接触标记所在的片段时间（秒） */
  readonly markers: ReadonlyArray<{ readonly marker: ContactMarker; readonly at: number }>;
}

/**
 * 片段时钟：推进片段时间并在跨过标记时间点时发出标记。一帧跨越多个周期也不会漏发或重发同一标记超过周期数次；
 * 进入片段时 at = 0 的标记立即发出。四种后端共用，保证“技能只认标记，不认帧号”。
 */
export class ClipClock {
  #timing: ClipTiming | null = null;
  #t = 0;
  #done = false;

  get time(): number {
    return this.#t;
  }

  /** 非循环片段已播完（停在末尾） */
  get finished(): boolean {
    return this.#done;
  }

  /** 归一化进度 [0, 1] */
  get progress(): number {
    const d = this.#timing?.duration ?? 1;
    return d > 0 ? Math.min(1, this.#t / d) : 1;
  }

  start(timing: ClipTiming, emit: (m: ContactMarker) => void, gaitPhase = 0): void {
    this.#timing = timing;
    this.#done = false;
    this.#t = timing.drive === 'gait' ? wrap(gaitPhase) * timing.duration : 0;
    for (const m of timing.markers) if (m.at <= 0 || (timing.drive === 'gait' && Math.abs(m.at - this.#t) < 1e-9)) emit(m.marker);
  }

  step(dt: number, gaitPhase: number, emit: (m: ContactMarker) => void, speed = 1): void {
    const tm = this.#timing;
    if (!tm || this.#done || tm.duration <= 0) return;
    const before = this.#t;
    let advanced: number;
    if (tm.drive === 'gait') {
      const now = wrap(gaitPhase) * tm.duration;
      advanced = now >= before ? now - before : now + tm.duration - before;
      // 步相回退（停步再起步）不补发
      if (advanced > tm.duration * 0.75) advanced = 0;
    } else advanced = Math.max(0, dt * speed);
    if (advanced <= 0) return;
    const end = before + advanced;
    for (const m of tm.markers) {
      // 统计 (before, end] 内 m.at + k·duration 的出现次数
      if (tm.loop) {
        const first = Math.floor((before - m.at) / tm.duration) + 1;
        const last = Math.floor((end - m.at) / tm.duration);
        for (let k = first; k <= last && k - first < 4; k++) if (m.at + k * tm.duration > 0) emit(m.marker);
      } else if (m.at > before && m.at <= end && m.at > 0) emit(m.marker);
    }
    if (tm.loop) this.#t = end % tm.duration;
    else if (end >= tm.duration) {
      this.#t = tm.duration;
      this.#done = true;
    } else this.#t = end;
  }
}

function wrap(p: number): number {
  const v = p % 1;
  return v < 0 ? v + 1 : v;
}

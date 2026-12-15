import type { DiagnosticEntry, PawgeDiagnostics } from '@pawge/contracts';

/** 环形诊断缓冲（蓝图 7.4）：上限 50 条，零 console 污染 */
export const DIAGNOSTICS_CAPACITY = 50;

export type DiagnosticRecord = PawgeDiagnostics['recentEvents'][number];

export class DiagnosticsRing {
  readonly #buf: DiagnosticRecord[] = [];
  readonly #now: () => number;

  constructor(now: () => number) {
    this.#now = now;
  }

  push(entry: DiagnosticEntry): void {
    this.#buf.push({ ts: this.#now(), level: entry.level, code: entry.code, detail: entry.detail.slice(0, 300) });
    if (this.#buf.length > DIAGNOSTICS_CAPACITY) this.#buf.splice(0, this.#buf.length - DIAGNOSTICS_CAPACITY);
  }

  snapshot(): ReadonlyArray<DiagnosticRecord> {
    return this.#buf.slice();
  }
}

/** 实测帧率：对 onFrame 节拍间隔做指数平均 */
export class FpsMeter {
  #last = -1;
  #avgMs = 0;

  tick(nowMs: number): void {
    if (this.#last >= 0) {
      const dt = nowMs - this.#last;
      if (dt > 0 && dt < 1000) this.#avgMs = this.#avgMs === 0 ? dt : this.#avgMs * 0.9 + dt * 0.1;
    }
    this.#last = nowMs;
  }

  /** 页面隐藏或舞台停拍后重新开始计时，避免把空档算成一帧 */
  reset(): void {
    this.#last = -1;
  }

  get fps(): number {
    return this.#avgMs > 0 ? Math.round((1000 / this.#avgMs) * 10) / 10 : 0;
  }
}

/** 把任意抛出物转成一行诊断文本（不含堆栈，避免泄露宿主路径） */
export function describeError(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  if (typeof err === 'string') return err;
  try {
    const json = JSON.stringify(err) as string | undefined;
    return json ?? 'unknown error';
  } catch {
    return 'unknown error';
  }
}

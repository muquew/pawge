/**
 * 槽位级故障隔离熔断器（蓝图 7.3）。
 * 所有进入 PetModule 的调用都经它包裹：同步异常与异步拒绝都被捕获，绝不外泄到宿主的 window.onerror / unhandledrejection。
 */
export const FAULT: unique symbol = Symbol('pawge.fault');
export type Fault = typeof FAULT;

/** 滑动窗口与跳闸阈值 */
export const BREAKER_WINDOW_MS = 3000;
export const BREAKER_TRIP_COUNT = 3;

export interface BreakerHost {
  now(): number;
  /** 单次异常：记诊断并当帧回滚该槽位租约（count 为 false 时只记诊断，如加载期失败另走 7.1 事务） */
  onFault(slotId: string, op: string, err: unknown, counted: boolean): void;
  /** 窗口内累计达到阈值：卸载该槽位 */
  onTrip(slotId: string): void;
}

function isThenable(v: unknown): v is PromiseLike<unknown> {
  return (typeof v === 'object' || typeof v === 'function') && v !== null && typeof (v as { then?: unknown }).then === 'function';
}

export class SlotCircuitBreaker {
  readonly #host: BreakerHost;
  readonly #faults = new Map<string, number[]>();
  readonly #tripped = new Set<string>();

  constructor(host: BreakerHost) {
    this.#host = host;
  }

  /**
   * 同步包裹。异常时返回 FAULT；若返回值是 Promise（宠物把同步入口写成了 async），其拒绝同样被捕获计数。
   */
  call<T>(slotId: string, op: string, fn: () => T): T | Fault {
    try {
      const v = fn();
      if (isThenable(v)) {
        Promise.resolve(v).catch((err: unknown) => {
          this.fault(slotId, op, err, true);
        });
      }
      return v;
    } catch (err) {
      this.fault(slotId, op, err, true);
      return FAULT;
    }
  }

  /** 异步包裹：同步抛错与异步拒绝都化为 FAULT；counted 为 false 的失败不计入跳闸窗口 */
  async callAsync<T>(slotId: string, op: string, fn: () => T | Promise<T>, counted = true): Promise<Awaited<T> | Fault> {
    try {
      return await fn();
    } catch (err) {
      this.fault(slotId, op, err, counted);
      return FAULT;
    }
  }

  fault(slotId: string, op: string, err: unknown, counted: boolean): void {
    if (this.#tripped.has(slotId)) return;
    this.#host.onFault(slotId, op, err, counted);
    if (!counted) return;
    const now = this.#host.now();
    const list = (this.#faults.get(slotId) ?? []).filter((t) => now - t < BREAKER_WINDOW_MS);
    list.push(now);
    this.#faults.set(slotId, list);
    if (list.length >= BREAKER_TRIP_COUNT) {
      this.#tripped.add(slotId);
      this.#faults.delete(slotId);
      this.#host.onTrip(slotId);
    }
  }

  isTripped(slotId: string): boolean {
    return this.#tripped.has(slotId);
  }

  /** 槽位重新装入宠物（重新召唤、热切换）后清零 */
  reset(slotId: string): void {
    this.#faults.delete(slotId);
    this.#tripped.delete(slotId);
  }

  faultCount(slotId: string): number {
    const now = this.#host.now();
    return (this.#faults.get(slotId) ?? []).filter((t) => now - t < BREAKER_WINDOW_MS).length;
  }
}

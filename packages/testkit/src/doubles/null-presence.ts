import type { PresenceAdapter, RoamingHandoffBundle } from '@pawge/contracts';

/**
 * 空漫游替身（蓝图 10 阶段 0）：本页始终是主权页，从不发生移交。
 * 测试可调用 simulateTransferOut / simulateTransferIn 主动触发回调，setPrimary 模拟主权得失。
 */
export class NullPresence implements PresenceAdapter {
  #primary: boolean;
  /** requestPrimary 被调用的次数 */
  requests = 0;
  readonly #change = new Set<(primary: boolean) => void>();
  readonly #out = new Set<(edge: 'left' | 'right') => Promise<RoamingHandoffBundle | null>>();
  readonly #in = new Set<(bundle: RoamingHandoffBundle) => void>();
  disposed = false;

  constructor(primary = true) {
    this.#primary = primary;
  }

  get isPrimaryActive(): boolean {
    return this.#primary;
  }

  onPrimaryChange(cb: (primary: boolean) => void): () => void {
    this.#change.add(cb);
    return () => this.#change.delete(cb);
  }

  /** 与真实后端一致：已是主权页时拒绝；否则只记数，由测试决定何时 setPrimary(true) */
  requestPrimary(): boolean {
    if (this.#primary || this.disposed) return false;
    this.requests++;
    return true;
  }

  setPrimary(primary: boolean): void {
    if (primary === this.#primary) return;
    this.#primary = primary;
    for (const cb of [...this.#change]) cb(primary);
  }

  onTransferOut(cb: (edge: 'left' | 'right') => Promise<RoamingHandoffBundle | null>): () => void {
    this.#out.add(cb);
    return () => this.#out.delete(cb);
  }

  onTransferIn(cb: (bundle: RoamingHandoffBundle) => void): () => void {
    this.#in.add(cb);
    return () => this.#in.delete(cb);
  }

  async simulateTransferOut(edge: 'left' | 'right'): Promise<ReadonlyArray<RoamingHandoffBundle | null>> {
    return Promise.all([...this.#out].map((cb) => cb(edge)));
  }

  simulateTransferIn(bundle: RoamingHandoffBundle): void {
    for (const cb of this.#in) cb(bundle);
  }

  get listenerCount(): number {
    return this.#out.size + this.#in.size + this.#change.size;
  }

  dispose(): void {
    this.disposed = true;
    this.#out.clear();
    this.#in.clear();
    this.#change.clear();
  }
}

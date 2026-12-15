import type { PresenceAdapter, RoamingHandoffBundle } from '@pawge/contracts';

/**
 * 空漫游替身（蓝图 10 阶段 0）：本页始终是主权页，从不发生移交。
 * 测试可调用 simulateTransferOut / simulateTransferIn 主动触发回调。
 */
export class NullPresence implements PresenceAdapter {
  readonly isPrimaryActive: boolean = true;
  readonly #out = new Set<(edge: 'left' | 'right') => Promise<RoamingHandoffBundle | null>>();
  readonly #in = new Set<(bundle: RoamingHandoffBundle) => void>();
  disposed = false;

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
    return this.#out.size + this.#in.size;
  }

  dispose(): void {
    this.disposed = true;
    this.#out.clear();
    this.#in.clear();
  }
}

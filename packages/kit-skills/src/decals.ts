/**
 * 随页印记驻留池（蓝图 2.2 WorldDecalSpec、8.5）：上限 16 个，FIFO 挤出最旧的；
 * 施法期间不透明，协程结束后按 ttlSec 线性渐隐，到期移除；unmount 即刻清空。
 */
import type { WorldDecalSpec } from '@pawge/contracts';

export const DECAL_POOL_LIMIT = 16;

interface DecalEntry {
  readonly spec: WorldDecalSpec;
  ageSec: number;
  /** 所属协程结束后的已过时长；null 表示协程仍在进行 */
  fadeSec: number | null;
}

export class DecalPool {
  readonly #entries: DecalEntry[] = [];

  get size(): number {
    return this.#entries.length;
  }

  add(spec: WorldDecalSpec): () => void {
    const entry: DecalEntry = { spec, ageSec: 0, fadeSec: null };
    this.#entries.push(entry);
    while (this.#entries.length > DECAL_POOL_LIMIT) this.#entries.shift();
    return () => {
      const i = this.#entries.indexOf(entry);
      if (i >= 0) this.#entries.splice(i, 1);
    };
  }

  /** 协程结束：它投下的印记开始按 ttlSec 渐隐 */
  release(specs: ReadonlyArray<WorldDecalSpec>): void {
    for (const e of this.#entries) if (e.fadeSec === null && specs.includes(e.spec)) e.fadeSec = 0;
  }

  step(dt: number): void {
    for (let i = this.#entries.length - 1; i >= 0; i--) {
      const e = this.#entries[i];
      if (!e) continue;
      e.ageSec += dt;
      if (e.fadeSec !== null) {
        e.fadeSec += dt;
        if (e.fadeSec >= Math.max(0, e.spec.ttlSec)) this.#entries.splice(i, 1);
      }
    }
  }

  view(): ReadonlyArray<{ readonly spec: WorldDecalSpec; readonly ageSec: number; readonly alpha: number }> {
    return this.#entries.map((e) => ({
      spec: e.spec,
      ageSec: e.ageSec,
      alpha: e.fadeSec === null ? 1 : e.spec.ttlSec <= 0 ? 0 : Math.max(0, 1 - e.fadeSec / e.spec.ttlSec),
    }));
  }

  clear(): void {
    this.#entries.length = 0;
  }
}

/**
 * 扩展存储后端（蓝图 6.1、6.2 第 2 条）：宠物记忆存在扩展自己的 storage.local 里，跨全部网站共享同一份内驱与记忆，
 * 网页无法读取。键与网页后端一致（`pawge:v1:<petId>:...`），与扩展设置（`settings`）分开。
 *
 * storage.local 没有事务：同一上下文内的比较写入经队列串行，读后写之间不会插入别的写入；
 * 跨标签页由漫游主权保证同一时刻只有主权页写宠物状态（第 6.1 节第 3 条），极端竞态由上层“重读合并重试”兜底。
 */
import type { StorageBackend, StorageEnvelope } from '@pawge/contracts';
import type { ExtStorageArea } from './ext-api.js';

function isEnvelope(v: unknown): v is StorageEnvelope {
  if (typeof v !== 'object' || v === null) return false;
  const e = v as Record<string, unknown>;
  return typeof e['petId'] === 'string' && typeof e['schemaVersion'] === 'number' && typeof e['updatedAt'] === 'number' && typeof e['revision'] === 'number' && 'payload' in e;
}

export class ExtensionStorageBackend implements StorageBackend {
  readonly kind = 'extension' as const;
  readonly #area: ExtStorageArea;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(area: ExtStorageArea) {
    this.#area = area;
  }

  #serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async #read(key: string): Promise<StorageEnvelope | null> {
    const got = await this.#area.get(key);
    const v = got[key];
    // storage.local 以结构化克隆存取，读出的天然是副本
    return isEnvelope(v) ? v : null;
  }

  get(key: string): Promise<StorageEnvelope | null> {
    return this.#serial(() => this.#read(key));
  }

  put(key: string, envelope: StorageEnvelope, expectedRevision: number | null): Promise<boolean> {
    return this.#serial(async () => {
      const got = await this.#area.get(key);
      const exists = key in got;
      const cur = isEnvelope(got[key]) ? (got[key]) : null;
      const ok = expectedRevision === null ? !exists : cur?.revision === expectedRevision;
      if (ok) await this.#area.set({ [key]: structuredClone(envelope) });
      return ok;
    });
  }

  delete(key: string): Promise<void> {
    return this.#serial(() => this.#area.remove(key));
  }

  keys(prefix: string): Promise<ReadonlyArray<string>> {
    return this.#serial(async () => {
      const all = await this.#area.get(null);
      return Object.keys(all).filter((k) => k.startsWith(prefix)).sort();
    });
  }
}

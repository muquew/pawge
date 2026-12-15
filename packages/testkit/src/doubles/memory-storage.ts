import type { ScopedStorage, StorageBackend, StorageEnvelope } from '@pawge/contracts';

/** 内存存储后端替身（蓝图 10 阶段 0），满足 StorageBackend 的比较写入语义 */
export class MemoryStorageBackend implements StorageBackend {
  readonly kind = 'memory' as const;
  readonly #data = new Map<string, StorageEnvelope>();

  get(key: string): Promise<StorageEnvelope | null> {
    const v = this.#data.get(key);
    return Promise.resolve(v === undefined ? null : structuredClone(v));
  }

  put(key: string, envelope: StorageEnvelope, expectedRevision: number | null): Promise<boolean> {
    const current = this.#data.get(key);
    const ok = expectedRevision === null ? current === undefined : current?.revision === expectedRevision;
    if (ok) this.#data.set(key, structuredClone(envelope));
    return Promise.resolve(ok);
  }

  delete(key: string): Promise<void> {
    this.#data.delete(key);
    return Promise.resolve();
  }

  keys(prefix: string): Promise<ReadonlyArray<string>> {
    return Promise.resolve([...this.#data.keys()].filter((k) => k.startsWith(prefix)).sort());
  }

  /** 测试辅助：当前条目数 */
  get size(): number {
    return this.#data.size;
  }
}

// 方法签名逐字来自 ScopedStorage 契约（类型参数由调用方指定）
/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters */
/** 最简作用域存储替身：只在内存中保存状态与条目，不做迁移（迁移由 @pawge/storage 实现并测试） */
export class MemoryScopedStorage implements ScopedStorage {
  #state: unknown = null;
  readonly #items = new Map<string, unknown>();
  writes = 0;

  readState<T>(): Promise<T | null> {
    return Promise.resolve(structuredClone(this.#state) as T | null);
  }
  writeState<T>(payload: T): Promise<void> {
    this.writes++;
    this.#state = structuredClone(payload);
    return Promise.resolve();
  }
  getItem<T>(key: string): Promise<T | null> {
    return Promise.resolve((this.#items.has(key) ? structuredClone(this.#items.get(key)) : null) as T | null);
  }
  setItem<T>(key: string, value: T): Promise<void> {
    this.#items.set(key, structuredClone(value));
    return Promise.resolve();
  }
  clear(): Promise<void> {
    this.#state = null;
    this.#items.clear();
    return Promise.resolve();
  }
  exportBundle(): Promise<string> {
    return Promise.resolve(JSON.stringify({ state: this.#state, items: Object.fromEntries(this.#items) }));
  }
  importBundle(json: string): Promise<boolean> {
    try {
      const parsed = JSON.parse(json) as { state?: unknown; items?: Record<string, unknown> };
      this.#state = parsed.state ?? null;
      this.#items.clear();
      for (const [k, v] of Object.entries(parsed.items ?? {})) this.#items.set(k, v);
      return Promise.resolve(true);
    } catch {
      return Promise.resolve(false);
    }
  }
}

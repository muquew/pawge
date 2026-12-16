/**
 * 三种内置物理后端（蓝图 6.1 第 2 条）：IndexedDB（真比较写入，事务内读后写）、localStorage（同步读后写）、内存。
 * 所有后端读出的都是副本，写入的也是副本；命名空间由 withNamespace 包装成物理键前缀。
 */
import type { StorageBackend, StorageEnvelope } from '@pawge/contracts';

export type BackendPreference = 'auto' | 'indexeddb' | 'localstorage' | 'memory';

/** 内存后端：页面关闭后遗忘一切，宠物照常生活 */
export class MemoryBackend implements StorageBackend {
  readonly kind = 'memory' as const;
  readonly #data = new Map<string, StorageEnvelope>();

  get(key: string): Promise<StorageEnvelope | null> {
    const v = this.#data.get(key);
    return Promise.resolve(v === undefined ? null : structuredClone(v));
  }

  put(key: string, envelope: StorageEnvelope, expectedRevision: number | null): Promise<boolean> {
    const cur = this.#data.get(key);
    const ok = expectedRevision === null ? cur === undefined : cur?.revision === expectedRevision;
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
}

function isEnvelope(v: unknown): v is StorageEnvelope {
  if (typeof v !== 'object' || v === null) return false;
  const e = v as Record<string, unknown>;
  return typeof e['petId'] === 'string' && typeof e['schemaVersion'] === 'number' && typeof e['updatedAt'] === 'number' && typeof e['revision'] === 'number' && 'payload' in e;
}

/**
 * localStorage 后端：值为信封 JSON。读后写在同一个同步任务里完成，同一标签页内天然原子；
 * 跨标签页的极端竞态由上层“重读合并重试”兜底（roaming 模式下本就只有主权页写）。
 */
export class LocalStorageBackend implements StorageBackend {
  readonly kind = 'localstorage' as const;
  readonly #ls: Storage;

  constructor(ls: Storage) {
    this.#ls = ls;
  }

  #read(key: string): StorageEnvelope | null {
    const raw = this.#ls.getItem(key);
    if (raw === null) return null;
    try {
      const v: unknown = JSON.parse(raw);
      return isEnvelope(v) ? v : null;
    } catch {
      return null;
    }
  }

  get(key: string): Promise<StorageEnvelope | null> {
    try {
      return Promise.resolve(this.#read(key));
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }

  put(key: string, envelope: StorageEnvelope, expectedRevision: number | null): Promise<boolean> {
    try {
      const exists = this.#ls.getItem(key) !== null;
      const cur = this.#read(key);
      const ok = expectedRevision === null ? !exists : cur?.revision === expectedRevision;
      if (ok) this.#ls.setItem(key, JSON.stringify(envelope));
      return Promise.resolve(ok);
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }

  delete(key: string): Promise<void> {
    try {
      this.#ls.removeItem(key);
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }

  keys(prefix: string): Promise<ReadonlyArray<string>> {
    try {
      const out: string[] = [];
      for (let i = 0; i < this.#ls.length; i++) {
        const k = this.#ls.key(i);
        if (k?.startsWith(prefix)) out.push(k);
      }
      return Promise.resolve(out.sort());
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }
}

const DB_NAME = 'pawge';
const STORE = 'envelopes';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => {
      resolve(r.result);
    };
    r.onerror = () => {
      reject(r.error ?? new Error('IndexedDB request failed'));
    };
  });
}

/**
 * IndexedDB 后端：比较写入在单个 readwrite 事务里读后写，事务按存储区串行，跨标签页也原子。
 * 打开失败（隐私模式、存储被禁用）时自动降级到 fallback 后端，并经 onFallback 报告一次。
 */
export class IndexedDbBackend implements StorageBackend {
  readonly #factory: IDBFactory;
  readonly #fallback: () => StorageBackend;
  readonly #onFallback: ((kind: StorageBackend['kind'], error: unknown) => void) | undefined;
  #db: Promise<IDBDatabase | StorageBackend> | null = null;
  #kind: StorageBackend['kind'] = 'indexeddb';

  constructor(factory: IDBFactory, fallback: () => StorageBackend, onFallback?: (kind: StorageBackend['kind'], error: unknown) => void) {
    this.#factory = factory;
    this.#fallback = fallback;
    this.#onFallback = onFallback;
  }

  /** 打开失败降级后变为降级后端的 kind */
  get kind(): StorageBackend['kind'] {
    return this.#kind;
  }

  #open(): Promise<IDBDatabase | StorageBackend> {
    this.#db ??= (async () => {
      try {
        const open = this.#factory.open(DB_NAME, 1);
        open.onupgradeneeded = () => {
          if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE);
        };
        const db = await req(open);
        db.onversionchange = () => {
          db.close();
          this.#db = null;
        };
        return db;
      } catch (e) {
        const fb = this.#fallback();
        this.#kind = fb.kind;
        this.#onFallback?.(fb.kind, e);
        return fb;
      }
    })();
    return this.#db;
  }

  async #tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => Promise<T>, viaFallback: (b: StorageBackend) => Promise<T>): Promise<T> {
    const db = await this.#open();
    if (!(db instanceof IDBDatabase)) return viaFallback(db);
    const tx = db.transaction(STORE, mode);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => {
        resolve();
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error('IndexedDB transaction failed'));
      };
    });
    const result = await fn(tx.objectStore(STORE));
    await done;
    return result;
  }

  get(key: string): Promise<StorageEnvelope | null> {
    return this.#tx(
      'readonly',
      async (s) => {
        const v: unknown = await req(s.get(key));
        return isEnvelope(v) ? v : null;
      },
      (b) => b.get(key),
    );
  }

  put(key: string, envelope: StorageEnvelope, expectedRevision: number | null): Promise<boolean> {
    return this.#tx(
      'readwrite',
      async (s) => {
        const cur: unknown = await req(s.get(key));
        const ok = expectedRevision === null ? cur === undefined : isEnvelope(cur) && cur.revision === expectedRevision;
        if (ok) await req(s.put(structuredClone(envelope), key));
        return ok;
      },
      (b) => b.put(key, envelope, expectedRevision),
    );
  }

  delete(key: string): Promise<void> {
    return this.#tx(
      'readwrite',
      async (s) => {
        await req(s.delete(key));
      },
      (b) => b.delete(key),
    );
  }

  keys(prefix: string): Promise<ReadonlyArray<string>> {
    return this.#tx(
      'readonly',
      async (s) => {
        const all = await req(s.getAllKeys(IDBKeyRange.bound(prefix, `${prefix}￿`)));
        return all.filter((k): k is string => typeof k === 'string').sort();
      },
      (b) => b.keys(prefix),
    );
  }

  /** 关闭数据库连接（测试与卸载用） */
  async close(): Promise<void> {
    const db = await this.#db;
    if (db instanceof IDBDatabase) db.close();
    this.#db = null;
  }
}

const NAMESPACE_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

/** 命名空间包装：物理键为 `<namespace>/<key>`，对上层透明（蓝图 6.1 第 1 条 storageNamespace） */
export function withNamespace(backend: StorageBackend, namespace: string | null): StorageBackend {
  if (namespace === null || namespace === '') return backend;
  if (!NAMESPACE_PATTERN.test(namespace)) throw new TypeError(`storageNamespace 只能包含字母、数字、点、下划线与连字符，长度 1 - 64：${namespace}`);
  const p = `${namespace}/`;
  return {
    get kind() {
      return backend.kind;
    },
    get: (key) => backend.get(p + key),
    put: (key, env, rev) => backend.put(p + key, env, rev),
    delete: (key) => backend.delete(p + key),
    keys: async (prefix) => (await backend.keys(p + prefix)).map((k) => k.slice(p.length)),
  };
}

export interface BackendEnvironment {
  /** 缺省取全局对象；传 null 表示不可用（测试与特殊宿主） */
  readonly indexedDB?: IDBFactory | null | undefined;
  readonly localStorage?: Storage | null | undefined;
  /** IndexedDB 异步打开失败而降级时调用（同步可判定的降级由内核按 kind 发 ERR_STORAGE_FALLBACK） */
  readonly onFallback?: ((kind: StorageBackend['kind'], error: unknown) => void) | undefined;
}

/** 读取 localStorage 可能直接抛 SecurityError（第三方 iframe、禁用 Cookie），这里同步探测 */
function usableLocalStorage(env: BackendEnvironment): Storage | null {
  try {
    if (env.localStorage === null) return null;
    const ls = env.localStorage ?? (typeof localStorage === 'undefined' ? undefined : localStorage);
    if (!ls) return null;
    const probe = '__pawge_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return null;
  }
}

function usableIndexedDb(env: BackendEnvironment): IDBFactory | null {
  try {
    if (env.indexedDB === null) return null;
    const f = env.indexedDB ?? (typeof indexedDB === 'undefined' ? undefined : indexedDB);
    return f ?? null;
  } catch {
    return null;
  }
}

/**
 * 按偏好创建后端（PawgeRuntimeModules.createStorageBackend）：'auto' 依次尝试 IndexedDB → localStorage → 内存；
 * 指定的后端不可用时同样沿这条链降级，返回后端的 kind 与偏好不符时由内核发 ERR_STORAGE_FALLBACK。
 */
export function createStorageBackend(preference: BackendPreference, namespace: string | null, env: BackendEnvironment = {}): StorageBackend {
  const ls = (): StorageBackend => {
    const s = usableLocalStorage(env);
    return s ? new LocalStorageBackend(s) : new MemoryBackend();
  };
  let backend: StorageBackend;
  switch (preference) {
    case 'memory':
      backend = new MemoryBackend();
      break;
    case 'localstorage':
      backend = ls();
      break;
    case 'indexeddb':
    case 'auto': {
      const idb = usableIndexedDb(env);
      backend = idb ? new IndexedDbBackend(idb, ls, env.onFallback) : ls();
      break;
    }
  }
  return withNamespace(backend, namespace);
}

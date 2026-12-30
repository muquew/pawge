/** 信封版本化存储（蓝图 6.1）。 */
export interface StorageEnvelope<T = unknown> {
  readonly petId: string;
  readonly schemaVersion: number;
  readonly updatedAt: number;
  readonly revision: number;
  readonly payload: T; // 仅限脱敏数值、枚举与聚合计数，严禁含 URL、域名或页面文本
}

export interface ScopedStorage {
  readState<T>(): Promise<T | null>; // 版本低于 pet.meta.schemaVersion 时自动经 pet.migrateMemory 升级落盘
  writeState<T>(payload: T): Promise<void>;
  /** 可选：盘上的记忆在本页上回读写以后变过吗（别的标签页养过它，清零、导入过）。没有这一项就当没变 */
  changedElsewhere?(): Promise<boolean>;
  getItem<T>(key: string): Promise<T | null>;
  setItem<T>(key: string, value: T): Promise<void>;
  clear(): Promise<void>;
  exportBundle(): Promise<string>;
  importBundle(json: string): Promise<boolean>;
}

/** 物理存储后端：storage 包内置 IndexedDB / localStorage / 内存三种，扩展注入 chrome.storage.local 后端 */
export interface StorageBackend {
  readonly kind: 'indexeddb' | 'localstorage' | 'memory' | 'extension';
  get(key: string): Promise<StorageEnvelope | null>;
  /** 带修订号的比较写入：expectedRevision 为 null 表示“仅当键不存在时写入”；与现存修订号不匹配时返回 false，调用方重读合并后再写 */
  put(key: string, envelope: StorageEnvelope, expectedRevision: number | null): Promise<boolean>;
  delete(key: string): Promise<void>;
  keys(prefix: string): Promise<ReadonlyArray<string>>;
}

/**
 * 作用域记忆（ScopedStorage，蓝图 6.1）：信封、比较写入与合并重试、迁移、重置防回写、导出与不可信导入。
 */
import type { ScopedStorage, StorageBackend, StorageEnvelope } from '@pawge/contracts';
import { byteLength, IMPORT_MAX_BYTES, MAX_STRING, payloadProblem } from './sanitize.js';

export const KEY_PREFIX = 'pawge:v1:';
const PET_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** 合并时按“计数取较大”处理的字段名 */
const COUNTER_KEY = /(?:count|counts|total|visits|times)$/i;
const MAX_RETRIES = 6;

export const BUNDLE_FORMAT = 'pawge-memory';

/** exportBundle 的格式（第 1 版） */
export interface MemoryBundleV1 {
  readonly format: typeof BUNDLE_FORMAT;
  readonly version: 1;
  readonly petId: string;
  readonly schemaVersion: number;
  readonly exportedAt: number;
  readonly state: unknown;
  readonly items: Readonly<Record<string, unknown>>;
}

export type StorageDiagnostic =
  | 'storage.write.skipped.notPrimary'
  | 'storage.write.skipped.reset'
  | 'storage.write.skipped.newerSchema'
  | 'storage.read.newerSchema'
  | 'storage.migrate.failed'
  | 'storage.import.rejected';

export interface StorageOptions {
  readonly now?: (() => number) | undefined;
  /**
   * 是否允许写入宠物状态（writeState）。roaming 模式下组装根传入 () => presence.isPrimaryActive：
   * 只有主权页写记忆，其余标签页只读（第 6.1 第 3 条）。条目（访客偏好、引导状态）不受限制。
   */
  readonly canWriteState?: (() => boolean) | undefined;
  readonly onDiagnostic?: ((code: StorageDiagnostic, detail: string) => void) | undefined;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * 冲突合并（第 6.1 第 3 条）：对象逐键递归、并集保留对方独有的键；
 * 名字像计数的数值字段取较大，其余取本方（本方是正在写入的较新值）。
 */
export function mergePayload(ours: unknown, theirs: unknown, key = ''): unknown {
  if (isPlainObject(ours) && isPlainObject(theirs)) {
    const out: Record<string, unknown> = { ...theirs };
    for (const [k, v] of Object.entries(ours)) out[k] = k in theirs ? mergePayload(v, theirs[k], k) : v;
    return out;
  }
  if (typeof ours === 'number' && typeof theirs === 'number' && COUNTER_KEY.test(key)) return Math.max(ours, theirs);
  return ours;
}

/** JSON 往返：去掉 undefined 字段，得到可比较、可落盘的纯数据 */
function plain<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export class EnvelopeScopedStorage implements ScopedStorage {
  readonly petId: string;
  readonly schemaVersion: number;
  readonly #backend: StorageBackend;
  readonly #migrate: ((raw: unknown, from: number) => unknown) | null;
  readonly #opts: StorageOptions;
  readonly #stateKey: string;
  readonly #itemPrefix: string;
  /** 上一次读到或写入的状态修订号；null 表示从未读过 */
  #known: number | null = null;
  /** 观察到别处的重置之后，必须重新 readState 才能再写（防止旧内存把重置前的记忆写回去） */
  #resetBlocked = false;
  /** 盘上是更高版本的记忆（来自更新的 SDK）：只读不写，绝不降级覆盖 */
  #newerOnDisk = false;

  constructor(backend: StorageBackend, petId: string, schemaVersion: number, migrate: ((raw: unknown, from: number) => unknown) | null, opts: StorageOptions = {}) {
    if (!PET_ID.test(petId)) throw new TypeError(`非法 petId：${petId}`);
    if (!Number.isInteger(schemaVersion) || schemaVersion < 1) throw new TypeError(`schemaVersion 必须是正整数：${String(schemaVersion)}`);
    this.petId = petId;
    this.schemaVersion = schemaVersion;
    this.#backend = backend;
    this.#migrate = migrate;
    this.#opts = opts;
    this.#stateKey = `${KEY_PREFIX}${petId}:state`;
    this.#itemPrefix = `${KEY_PREFIX}${petId}:item:`;
  }

  #now(): number {
    return this.#opts.now?.() ?? Date.now();
  }

  #diag(code: StorageDiagnostic, detail: string): void {
    this.#opts.onDiagnostic?.(code, detail);
  }

  #envelope(payload: unknown, revision: number, schemaVersion = this.schemaVersion): StorageEnvelope {
    return { petId: this.petId, schemaVersion, updatedAt: this.#now(), revision, payload };
  }

  async readState<T>(): Promise<T | null> {
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const env = await this.#backend.get(this.#stateKey);
      this.#known = env?.revision ?? 0;
      this.#resetBlocked = false;
      this.#newerOnDisk = false;
      if (!env || env.payload === null || env.petId !== this.petId) return null;
      if (env.schemaVersion > this.schemaVersion) {
        this.#newerOnDisk = true;
        this.#diag('storage.read.newerSchema', `${this.petId}: 盘上 v${String(env.schemaVersion)} 高于当前 v${String(this.schemaVersion)}，只读不写`);
        return null;
      }
      if (env.schemaVersion === this.schemaVersion || !this.#migrate) return env.payload as T;
      let upgraded: unknown;
      try {
        upgraded = plain(this.#migrate(structuredClone(env.payload), env.schemaVersion));
      } catch (e) {
        this.#diag('storage.migrate.failed', `${this.petId}: ${e instanceof Error ? e.message : String(e)}`);
        this.#newerOnDisk = true; // 迁移失败：保留原记忆，不覆盖
        return null;
      }
      const problem = payloadProblem(upgraded);
      if (problem) {
        this.#diag('storage.migrate.failed', `${this.petId}: 迁移结果不合规（${problem}）`);
        this.#newerOnDisk = true;
        return null;
      }
      const ok = await this.#backend.put(this.#stateKey, this.#envelope(upgraded, env.revision + 1), env.revision);
      if (ok) {
        this.#known = env.revision + 1;
        return upgraded as T;
      }
      // 别的标签页刚写过（或刚迁移过）：重读
    }
    return null;
  }

  #blockedByReset(): boolean {
    if (this.#resetBlocked) this.#diag('storage.write.skipped.reset', this.petId);
    return this.#resetBlocked;
  }

  async writeState(payload: unknown): Promise<void> {
    const problem = payloadProblem(payload);
    if (problem) throw new TypeError(`记忆载荷不合规（${problem}）`);
    if (this.#newerOnDisk) {
      this.#diag('storage.write.skipped.newerSchema', this.petId);
      return;
    }
    if (this.#blockedByReset()) return;
    if (this.#opts.canWriteState && !this.#opts.canWriteState()) {
      this.#diag('storage.write.skipped.notPrimary', this.petId);
      return;
    }
    const data = plain(payload);
    // 上回读写以后没人动过的话，一趟就写得进去：离开网页时只来得及走一趟。写不进去再重读、合并
    const known = this.#known;
    if (known !== null && (await this.#backend.put(this.#stateKey, this.#envelope(data, known + 1), known === 0 ? null : known))) {
      this.#known = known + 1;
      return;
    }
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const cur = await this.#backend.get(this.#stateKey);
      // 读的这一会儿里，另一次写入可能已经发现记忆清空过
      if (this.#blockedByReset()) return;
      // 页面在写到一半时进了往返缓存，回来时主权已经让出、别处也写过（或导入过）：以别处的为准，不拿旧内存去合并。
      // 没有别人写过的照常写完：离开网页时的最后一次落盘就是在让出主权的同时进行的
      if (cur && cur.revision !== this.#known && this.#opts.canWriteState && !this.#opts.canWriteState()) {
        this.#diag('storage.write.skipped.notPrimary', this.petId);
        return;
      }
      if (cur) {
        if (cur.schemaVersion > this.schemaVersion) {
          this.#newerOnDisk = true;
          this.#diag('storage.write.skipped.newerSchema', this.petId);
          return;
        }
        // 重置墓碑：别处在我们最后一次读取之后清空了记忆
        if (cur.payload === null && (this.#known === null || cur.revision > this.#known)) {
          this.#known = cur.revision;
          this.#resetBlocked = true;
          this.#diag('storage.write.skipped.reset', this.petId);
          return;
        }
      }
      const concurrent = cur !== null && cur.payload !== null && cur.revision !== this.#known;
      const next = concurrent ? mergePayload(data, cur.payload) : data;
      const rev = (cur?.revision ?? 0) + 1;
      if (await this.#backend.put(this.#stateKey, this.#envelope(next, rev), cur?.revision ?? null)) {
        this.#known = rev;
        return;
      }
    }
    throw new Error(`记忆写入冲突，重试 ${String(MAX_RETRIES)} 次仍未成功（${this.petId}）`);
  }

  async changedElsewhere(): Promise<boolean> {
    const env = await this.#backend.get(this.#stateKey);
    // 更高版本的记忆本页读不懂：不算，照旧只读不写
    return (env?.schemaVersion ?? 0) <= this.schemaVersion && (env?.revision ?? 0) !== (this.#known ?? 0);
  }

  #itemKey(key: string): string {
    if (key.length === 0 || key.length > MAX_STRING) throw new TypeError(`条目键长度须为 1 - ${String(MAX_STRING)}：${key}`);
    return this.#itemPrefix + key;
  }

  async getItem<T>(key: string): Promise<T | null> {
    const env = await this.#backend.get(this.#itemKey(key));
    if (!env || env.petId !== this.petId) return null;
    return env.payload as T;
  }

  async setItem(key: string, value: unknown): Promise<void> {
    const problem = payloadProblem(value);
    if (problem) throw new TypeError(`条目 ${key} 不合规（${problem}）`);
    const k = this.#itemKey(key);
    const data = plain(value);
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const cur = await this.#backend.get(k);
      const rev = (cur?.revision ?? 0) + 1;
      if (await this.#backend.put(k, this.#envelope(data, rev), cur?.revision ?? null)) return;
    }
    throw new Error(`条目写入冲突（${this.petId}:${key}）`);
  }

  /** 清空记忆：删除全部条目，状态写入墓碑（payload = null），其他标签页的旧内存因此无法写回（重置防回写） */
  async clear(): Promise<void> {
    for (const k of await this.#backend.keys(this.#itemPrefix)) await this.#backend.delete(k);
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const cur = await this.#backend.get(this.#stateKey);
      const rev = (cur?.revision ?? 0) + 1;
      if (await this.#backend.put(this.#stateKey, this.#envelope(null, rev), cur?.revision ?? null)) {
        this.#known = rev;
        this.#resetBlocked = false;
        this.#newerOnDisk = false;
        return;
      }
    }
    throw new Error(`记忆清空冲突（${this.petId}）`);
  }

  async exportBundle(): Promise<string> {
    const env = await this.#backend.get(this.#stateKey);
    const items: Record<string, unknown> = {};
    for (const k of await this.#backend.keys(this.#itemPrefix)) {
      const e = await this.#backend.get(k);
      if (e && e.petId === this.petId) items[k.slice(this.#itemPrefix.length)] = e.payload;
    }
    const bundle: MemoryBundleV1 = {
      format: BUNDLE_FORMAT,
      version: 1,
      petId: this.petId,
      schemaVersion: env?.schemaVersion ?? this.schemaVersion,
      exportedAt: this.#now(),
      state: env?.payload ?? null,
      items,
    };
    return JSON.stringify(bundle);
  }

  async importBundle(json: string): Promise<boolean> {
    const parsed = this.#validateBundle(json);
    if (typeof parsed === 'string') {
      this.#diag('storage.import.rejected', `${this.petId}: ${parsed}`);
      return false;
    }
    let state: unknown = parsed.state;
    if (state !== null && parsed.schemaVersion < this.schemaVersion && this.#migrate) {
      try {
        state = plain(this.#migrate(structuredClone(state), parsed.schemaVersion));
      } catch (e) {
        this.#diag('storage.import.rejected', `${this.petId}: 迁移失败（${e instanceof Error ? e.message : String(e)}）`);
        return false;
      }
      const problem = payloadProblem(state);
      if (problem) {
        this.#diag('storage.import.rejected', `${this.petId}: 迁移结果不合规（${problem}）`);
        return false;
      }
    }
    // 先写条目、删多余条目，最后以新修订号写状态（状态是记忆的主体，最后落盘使“半导入”不会被当成完整记忆）
    const keep = new Set(Object.keys(parsed.items));
    for (const [k, v] of Object.entries(parsed.items)) await this.setItem(k, v);
    for (const k of await this.#backend.keys(this.#itemPrefix)) if (!keep.has(k.slice(this.#itemPrefix.length))) await this.#backend.delete(k);
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const cur = await this.#backend.get(this.#stateKey);
      const rev = (cur?.revision ?? 0) + 1;
      if (await this.#backend.put(this.#stateKey, this.#envelope(state, rev), cur?.revision ?? null)) {
        this.#known = rev;
        this.#resetBlocked = false;
        this.#newerOnDisk = false;
        return true;
      }
    }
    return false;
  }

  /** 导入包校验（第 6.1 第 4 条）：返回问题描述或解析结果 */
  #validateBundle(json: string): MemoryBundleV1 | string {
    if (typeof json !== 'string') return '不是字符串';
    if (byteLength(json) > IMPORT_MAX_BYTES) return `超过 ${String(IMPORT_MAX_BYTES / 1024)} KB`;
    let raw: unknown;
    try {
      raw = JSON.parse(json);
    } catch {
      return '不是合法 JSON';
    }
    const problem = payloadProblem(raw);
    if (problem) return problem;
    if (!isPlainObject(raw)) return '顶层必须是对象';
    const expected = ['exportedAt', 'format', 'items', 'petId', 'schemaVersion', 'state', 'version'];
    const keys = Object.keys(raw).sort();
    if (keys.join() !== expected.join()) return `字段必须恰好是 ${expected.join(', ')}`;
    if (raw['format'] !== BUNDLE_FORMAT || raw['version'] !== 1) return '格式或版本不符';
    if (raw['petId'] !== this.petId) return `petId 不符（${String(raw['petId'])}）`;
    const sv = raw['schemaVersion'];
    if (typeof sv !== 'number' || !Number.isInteger(sv) || sv < 1) return 'schemaVersion 非法';
    if (sv > this.schemaVersion) return `schemaVersion ${String(sv)} 高于当前 ${String(this.schemaVersion)}`;
    if (typeof raw['exportedAt'] !== 'number') return 'exportedAt 非法';
    const items = raw['items'];
    if (!isPlainObject(items)) return 'items 必须是对象';
    for (const k of Object.keys(items)) if (k.length === 0) return '条目键为空';
    return raw as unknown as MemoryBundleV1;
  }
}

/** PawgeRuntimeModules.createStorage 的实现 */
export function createStorage(backend: StorageBackend, opts: StorageOptions = {}): { scoped(petId: string, schemaVersion: number, migrate: ((raw: unknown, from: number) => unknown) | null): ScopedStorage } {
  return {
    scoped: (petId, schemaVersion, migrate) => new EnvelopeScopedStorage(backend, petId, schemaVersion, migrate, opts),
  };
}

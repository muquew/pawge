import type { StorageBackend } from '@pawge/contracts';
import { describeStorageBackendConformance } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createStorageBackend, IndexedDbBackend, LocalStorageBackend, MemoryBackend, withNamespace } from '../src/index.js';

/** 每个用例一个独立命名空间：IndexedDB / localStorage 在同一浏览器会话里跨用例保留 */
const ns = (): string => `t${Math.random().toString(36).slice(2, 10)}`;

describeStorageBackendConformance('MemoryBackend', { create: () => new MemoryBackend() });
describeStorageBackendConformance('LocalStorageBackend', { create: () => withNamespace(new LocalStorageBackend(localStorage), ns()) });
describeStorageBackendConformance('IndexedDbBackend', { create: () => withNamespace(new IndexedDbBackend(indexedDB, () => new MemoryBackend()), ns()) });

const env = (payload: unknown = 1) => ({ petId: 'demo', schemaVersion: 1, updatedAt: 1, revision: 1, payload });

describe('后端选择与降级（蓝图 6.1 第 2 条）', () => {
  it("'auto' 优先 IndexedDB；指定 localstorage / memory 时按指定创建", () => {
    expect(createStorageBackend('auto', null).kind).toBe('indexeddb');
    expect(createStorageBackend('indexeddb', null).kind).toBe('indexeddb');
    expect(createStorageBackend('localstorage', null).kind).toBe('localstorage');
    expect(createStorageBackend('memory', null).kind).toBe('memory');
  });

  it('IndexedDB 不存在时降到 localStorage；localStorage 访问抛错时降到内存', () => {
    const throwing = {
      setItem() {
        throw new DOMException('denied', 'SecurityError');
      },
    } as unknown as Storage;
    expect(createStorageBackend('auto', null, { indexedDB: null }).kind).toBe('localstorage');
    expect(createStorageBackend('indexeddb', null, { indexedDB: null, localStorage: throwing }).kind).toBe('memory');
    expect(createStorageBackend('localstorage', null, { localStorage: throwing }).kind).toBe('memory');
  });

  it('IndexedDB 打开失败时透明降级并报告一次', async () => {
    const reports: string[] = [];
    const broken = {
      open() {
        throw new DOMException('blocked', 'InvalidStateError');
      },
    } as unknown as IDBFactory;
    const b = new IndexedDbBackend(broken, () => new MemoryBackend(), (kind) => reports.push(kind));
    expect(await b.put('k', env(), null)).toBe(true);
    expect((await b.get('k'))?.payload).toBe(1);
    expect(b.kind).toBe('memory');
    expect(reports).toEqual(['memory']);
  });

  it('命名空间隔离：同一物理后端上互不可见，keys 返回逻辑键', async () => {
    const base: StorageBackend = new MemoryBackend();
    const a = withNamespace(base, 'site-a');
    const b = withNamespace(base, 'site-b');
    await a.put('pawge:v1:x:state', env(), null);
    expect(await b.get('pawge:v1:x:state')).toBeNull();
    expect(await a.keys('pawge:v1:')).toEqual(['pawge:v1:x:state']);
    expect(await base.keys('')).toEqual(['site-a/pawge:v1:x:state']);
    expect(() => withNamespace(base, 'bad ns!')).toThrow(TypeError);
  });

  it('localStorage 里的畸形值读作空，不抛错', async () => {
    const space = ns();
    localStorage.setItem(`${space}/k`, '{not json');
    const b = withNamespace(new LocalStorageBackend(localStorage), space);
    expect(await b.get('k')).toBeNull();
    localStorage.removeItem(`${space}/k`);
  });
});

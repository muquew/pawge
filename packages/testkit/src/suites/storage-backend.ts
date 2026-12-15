import type { StorageBackend, StorageEnvelope } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';

export interface StorageBackendConformanceOptions {
  readonly create: () => StorageBackend | Promise<StorageBackend>;
}

const env = (revision: number, payload: unknown = { energy: 50 }): StorageEnvelope => ({ petId: 'demo', schemaVersion: 1, updatedAt: 1000 + revision, revision, payload });

/** StorageBackend 一致性套件（蓝图 6.1） */
export function describeStorageBackendConformance(name: string, opts: StorageBackendConformanceOptions): void {
  describe(`StorageBackend 一致性：${name}`, () => {
    it('读空键返回 null', async () => {
      const b = await opts.create();
      expect(await b.get('pawge:v1:demo:state')).toBeNull();
    });

    it('expectedRevision = null 仅在键不存在时写入', async () => {
      const b = await opts.create();
      expect(await b.put('pawge:v1:demo:state', env(1), null)).toBe(true);
      expect(await b.put('pawge:v1:demo:state', env(2), null)).toBe(false);
      expect((await b.get('pawge:v1:demo:state'))?.revision).toBe(1);
    });

    it('修订号匹配才写入，不匹配返回 false 且原值不变', async () => {
      const b = await opts.create();
      await b.put('k', env(1), null);
      expect(await b.put('k', env(2), 1)).toBe(true);
      expect(await b.put('k', env(3), 1)).toBe(false);
      const got = await b.get('k');
      expect(got?.revision).toBe(2);
      expect(got?.payload).toEqual({ energy: 50 });
    });

    it('并发比较写入只有一个成功', async () => {
      const b = await opts.create();
      await b.put('c', env(1), null);
      const results = await Promise.all([b.put('c', env(2, { a: 1 }), 1), b.put('c', env(2, { a: 2 }), 1), b.put('c', env(2, { a: 3 }), 1)]);
      expect(results.filter(Boolean).length).toBe(1);
    });

    it('读出的是副本：修改返回值不影响存储', async () => {
      const b = await opts.create();
      await b.put('m', env(1, { list: [1, 2] }), null);
      const a = await b.get('m');
      (a?.payload as { list: number[] }).list.push(3);
      expect((await b.get('m'))?.payload).toEqual({ list: [1, 2] });
    });

    it('keys 按前缀过滤，delete 生效', async () => {
      const b = await opts.create();
      await b.put('pawge:v1:a:state', env(1), null);
      await b.put('pawge:v1:a:item', env(1), null);
      await b.put('pawge:v1:b:state', env(1), null);
      expect([...(await b.keys('pawge:v1:a:'))].sort()).toEqual(['pawge:v1:a:item', 'pawge:v1:a:state']);
      await b.delete('pawge:v1:a:item');
      expect(await b.keys('pawge:v1:a:')).toEqual(['pawge:v1:a:state']);
      await b.delete('不存在的键');
    });
  });
}

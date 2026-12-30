import type { StorageBackend } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { createStorage, IndexedDbBackend, MemoryBackend, mergePayload, withNamespace, type StorageDiagnostic } from '../src/index.js';

const backends: ReadonlyArray<readonly [string, () => StorageBackend]> = [
  ['memory', () => new MemoryBackend()],
  ['indexeddb', () => withNamespace(new IndexedDbBackend(indexedDB, () => new MemoryBackend()), `t${Math.random().toString(36).slice(2, 10)}`)],
];

interface Memory {
  energy: number;
  visitCount: number;
  name?: string;
}

for (const [label, make] of backends) {
  describe(`ScopedStorage（${label}）`, () => {
    it('读写往返；载荷只允许数值 / 布尔 / 短字符串，违规抛错', async () => {
      const s = createStorage(make()).scoped('demo', 1, null);
      expect(await s.readState()).toBeNull();
      // 缺省字段（undefined）落盘时被略去
      await s.writeState({ energy: 70, visitCount: 3, name: undefined });
      expect(await s.readState<Memory>()).toEqual({ energy: 70, visitCount: 3 });
      await expect(s.writeState({ url: 'https://example.com/some/very/long/path/that/should/never/be/stored/in/memory' })).rejects.toThrow(TypeError);
      await expect(s.writeState({ x: Number.NaN })).rejects.toThrow(TypeError);
      await expect(s.writeState({ f: () => 1 })).rejects.toThrow(TypeError);
      expect(await s.readState<Memory>()).toEqual({ energy: 70, visitCount: 3 });
    });

    it('迁移：低版本记忆经 migrateMemory 升级后以新版本落盘；迁移失败保留原记忆', async () => {
      const backend = make();
      await createStorage(backend).scoped('demo', 1, null).writeState({ e: 5 });
      const v2 = createStorage(backend).scoped('demo', 2, (raw, from) => ({ energy: (raw as { e: number }).e * 10, from }));
      expect(await v2.readState()).toEqual({ energy: 50, from: 1 });
      expect((await backend.get('pawge:v1:demo:state'))?.schemaVersion).toBe(2);

      const other = make();
      await createStorage(other).scoped('demo', 1, null).writeState({ e: 5 });
      const diags: StorageDiagnostic[] = [];
      const broken = createStorage(other, { onDiagnostic: (c) => diags.push(c) }).scoped('demo', 2, () => {
        throw new Error('boom');
      });
      expect(await broken.readState()).toBeNull();
      await broken.writeState({ energy: 1 });
      expect((await other.get('pawge:v1:demo:state'))?.payload).toEqual({ e: 5 });
      expect(diags).toContain('storage.migrate.failed');
    });

    it('盘上是更高版本：只读不写，绝不降级覆盖', async () => {
      const backend = make();
      await createStorage(backend).scoped('demo', 3, null).writeState({ energy: 9 });
      const old = createStorage(backend).scoped('demo', 2, null);
      expect(await old.readState()).toBeNull();
      await old.writeState({ energy: 1 });
      expect((await backend.get('pawge:v1:demo:state'))?.payload).toEqual({ energy: 9 });
    });

    it('并发写入冲突：重读合并（计数取较大、其余取较新）后重试，绝不互相覆盖', async () => {
      const backend = make();
      const a = createStorage(backend).scoped('demo', 1, null);
      const b = createStorage(backend).scoped('demo', 1, null);
      await a.writeState({ energy: 50, visitCount: 1, extra: { seen: 1 } });
      await a.readState();
      await b.readState();
      await a.writeState({ energy: 60, visitCount: 9, extra: { seen: 1 } });
      await b.writeState({ energy: 40, visitCount: 2, mood: 3 });
      expect(await a.readState()).toEqual({ energy: 40, visitCount: 9, extra: { seen: 1 }, mood: 3 });
      expect(mergePayload({ n: 1, playCount: 2 }, { n: 5, playCount: 7, other: true })).toEqual({ n: 1, playCount: 7, other: true });
    });

    it('同时发起的多次写入全部落盘为一个合并结果', async () => {
      const backend = make();
      const writers = Array.from({ length: 4 }, () => createStorage(backend).scoped('demo', 1, null));
      await Promise.all(writers.map((w, i) => w.writeState({ [`k${String(i)}`]: i, totalCount: i })));
      const got = await writers[0]?.readState<Record<string, number>>();
      expect(Object.keys(got ?? {}).sort()).toEqual(['k0', 'k1', 'k2', 'k3', 'totalCount']);
      expect(got?.['totalCount']).toBe(3);
    });

    it('重置防回写：一处清空后，别处的旧内存写不回来，重新读取后才能写', async () => {
      const backend = make();
      const a = createStorage(backend).scoped('demo', 1, null);
      const b = createStorage(backend).scoped('demo', 1, null);
      await a.writeState({ energy: 80 });
      await a.setItem('pref', { muted: true });
      await b.readState();
      await a.clear();
      expect(await a.readState()).toBeNull();
      expect(await a.getItem('pref')).toBeNull();
      await b.writeState({ energy: 80 }); // 旧内存
      expect(await a.readState()).toBeNull();
      await b.writeState({ energy: 81 });
      expect(await a.readState()).toBeNull();
      expect(await b.readState()).toBeNull();
      await b.writeState({ energy: 10 });
      expect(await a.readState()).toEqual({ energy: 10 });
      // 清空的一方自己可以继续写
      await a.clear();
      await a.writeState({ energy: 1 });
      expect(await b.readState()).toEqual({ energy: 1 });
    });

    it('写到一半被冻住、醒来时已经不是主权页：别处清空或导入过的，不拿旧内存去盖；没人动过的照常写完', async () => {
      const backend = make();
      const later: Array<() => void> = [];
      let frozen = false;
      const slow: StorageBackend = {
        kind: backend.kind,
        get: async (k) => {
          const env = await backend.get(k);
          if (frozen) await new Promise<void>((r) => later.push(r));
          return env;
        },
        put: async (k, e, r) => {
          if (frozen) await new Promise<void>((go) => later.push(go));
          return backend.put(k, e, r);
        },
        delete: (k) => backend.delete(k),
        keys: (p) => backend.keys(p),
      };
      let primary = true;
      const page = createStorage(slow, { canWriteState: () => primary }).scoped('demo', 1, null);
      const other = createStorage(backend).scoped('demo', 1, null);
      // 离开网页时一前一后落盘两次，都停在半路；meanwhile 在别处做，再醒过来
      const leave = async (meanwhile: () => Promise<unknown>): Promise<unknown> => {
        primary = true;
        frozen = false;
        await page.readState();
        frozen = true;
        const saves = [page.writeState({ energy: 1 }), page.writeState({ energy: 2 })];
        while (later.length < 2) await new Promise((r) => setTimeout(r, 1));
        await meanwhile();
        primary = false;
        frozen = false;
        for (const go of later.splice(0)) go();
        await Promise.all(saves);
        return (await backend.get('pawge:v1:demo:state'))?.payload;
      };
      await other.writeState({ energy: 50 });
      const bundle = (await other.exportBundle()).replace('"energy":50', '"energy":90');
      expect(await leave(() => other.clear())).toBeNull();
      expect(await leave(() => other.importBundle(bundle))).toEqual({ energy: 90 });
      expect(await leave(() => Promise.resolve())).toEqual({ energy: 2 });
    });

    it('没人动过时一趟就写得进去（离开网页时只来得及走一趟）；别处写过的照常重读、合并', async () => {
      const backend = make();
      const calls: string[] = [];
      const counted: StorageBackend = {
        kind: backend.kind,
        get: (k) => (calls.push('get'), backend.get(k)),
        put: (k, e, r) => (calls.push('put'), backend.put(k, e, r)),
        delete: (k) => backend.delete(k),
        keys: (p) => backend.keys(p),
      };
      const s = createStorage(counted).scoped('demo', 1, null);
      await s.readState();
      calls.length = 0;
      await s.writeState({ energy: 1, visitCount: 5 });
      await s.writeState({ energy: 2, visitCount: 6 });
      expect(calls).toEqual(['put', 'put']);
      const other = createStorage(backend).scoped('demo', 1, null);
      await other.readState();
      await other.writeState({ energy: 3, visitCount: 9 });
      await s.writeState({ energy: 4, visitCount: 7 });
      expect(await other.readState()).toEqual({ energy: 4, visitCount: 9 });
    });

    it('changedElsewhere：别处写过、清空过、导入过才算；自己写的、已经重读过的、读不懂的更高版本都不算', async () => {
      const backend = make();
      const here = createStorage(backend).scoped('demo', 1, null);
      const there = createStorage(backend).scoped('demo', 1, null);
      expect(await here.changedElsewhere?.()).toBe(false);
      await here.readState();
      await here.writeState({ energy: 1 });
      expect(await here.changedElsewhere?.()).toBe(false);
      await there.readState();
      await there.writeState({ energy: 2 });
      expect(await here.changedElsewhere?.()).toBe(true);
      expect(await here.readState()).toEqual({ energy: 2 });
      expect(await here.changedElsewhere?.()).toBe(false);
      const bundle = await there.exportBundle();
      await there.clear();
      expect(await here.changedElsewhere?.()).toBe(true);
      expect(await here.readState()).toBeNull();
      expect(await there.importBundle(bundle)).toBe(true);
      expect(await here.changedElsewhere?.()).toBe(true);
      await here.readState();
      const newer = createStorage(backend).scoped('demo', 2, (raw) => raw);
      await newer.readState();
      expect(await here.changedElsewhere?.()).toBe(false);
    });

    it('roaming 非主权页只读：canWriteState 为 false 时跳过写状态，条目照常', async () => {
      const backend = make();
      let primary = false;
      const s = createStorage(backend, { canWriteState: () => primary }).scoped('demo', 1, null);
      await s.writeState({ energy: 1 });
      expect(await s.readState()).toBeNull();
      await s.setItem('pref', { muted: true });
      expect(await s.getItem('pref')).toEqual({ muted: true });
      primary = true;
      await s.writeState({ energy: 2 });
      expect(await s.readState()).toEqual({ energy: 2 });
    });

    it('导出再导入恢复全部记忆；导入低版本包先迁移', async () => {
      const backend = make();
      const s = createStorage(backend).scoped('demo', 1, null);
      await s.writeState({ energy: 33, visitCount: 2 });
      await s.setItem('onboarding', { hinted: true });
      const bundle = await s.exportBundle();
      await s.clear();
      expect(await s.importBundle(bundle)).toBe(true);
      expect(await s.readState()).toEqual({ energy: 33, visitCount: 2 });
      expect(await s.getItem('onboarding')).toEqual({ hinted: true });

      const v2 = createStorage(make()).scoped('demo', 2, (raw) => ({ ...(raw as object), migrated: true }));
      expect(await v2.importBundle(bundle)).toBe(true);
      expect(await v2.readState()).toEqual({ energy: 33, visitCount: 2, migrated: true });
    });

    it('导入不可信输入：任何一条规则不合规都整包拒收、原记忆不变', async () => {
      const backend = make();
      const diags: string[] = [];
      const s = createStorage(backend, { onDiagnostic: (_c, d) => diags.push(d) }).scoped('demo', 2, null);
      await s.writeState({ energy: 77 });
      await s.setItem('keep', { a: 1 });
      const good = JSON.parse(await s.exportBundle()) as Record<string, unknown>;
      const deep: Record<string, unknown> = {};
      let cur = deep;
      for (let i = 0; i < 9; i++) {
        const next: Record<string, unknown> = {};
        cur['n'] = next;
        cur = next;
      }
      const bad: ReadonlyArray<readonly [string, string]> = [
        ['不是 JSON', '{oops'],
        ['超过 256 KB', JSON.stringify({ ...good, state: { pad: Array.from({ length: 40_000 }, () => 123456) } })],
        ['嵌套过深', JSON.stringify({ ...good, state: deep })],
        ['长字符串', JSON.stringify({ ...good, state: { note: 'x'.repeat(65) } })],
        ['petId 不符', JSON.stringify({ ...good, petId: 'other' })],
        ['版本更高', JSON.stringify({ ...good, schemaVersion: 3 })],
        ['多余字段', JSON.stringify({ ...good, url: 'a' })],
        ['缺字段', JSON.stringify({ ...good, items: undefined })],
        ['原型污染', `{"format":"pawge-memory","version":1,"petId":"demo","schemaVersion":2,"exportedAt":1,"state":{"__proto__":{"x":1}},"items":{}}`],
        ['对象数组', JSON.stringify({ ...good, state: [{ ok: 1 }, 'y'.repeat(80)] })],
      ];
      for (const [why, json] of bad) expect(await s.importBundle(json), why).toBe(false);
      expect(await s.readState()).toEqual({ energy: 77 });
      expect(await s.getItem('keep')).toEqual({ a: 1 });
      expect(diags.length).toBe(bad.length);
    });
  });
}

describe('ScopedStorage 参数校验', () => {
  it('petId 与 schemaVersion 非法时立即抛错', () => {
    const st = createStorage(new MemoryBackend());
    expect(() => st.scoped('Bad Id', 1, null)).toThrow(TypeError);
    expect(() => st.scoped('ok', 0, null)).toThrow(TypeError);
  });
});

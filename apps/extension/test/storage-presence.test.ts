import type { RoamingHandoffBundle } from '@pawge/contracts';
import { describePresenceConformance, describeStorageBackendConformance } from '@pawge/testkit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExtensionRuntimePresenceAdapter, REQUEST_INTERVAL_MS } from '../src/runtime/presence.js';
import { ExtensionStorageBackend } from '../src/shared/storage-backend.js';
import { fakeStorageArea } from './fakes.js';

describeStorageBackendConformance('扩展 storage.local 后端', { create: () => new ExtensionStorageBackend(fakeStorageArea()) });
describePresenceConformance('扩展跨站漫游后端（非主权）', { create: () => new ExtensionRuntimePresenceAdapter({ request: () => undefined }) });
describePresenceConformance('扩展跨站漫游后端（主权）', { create: () => new ExtensionRuntimePresenceAdapter({ request: () => undefined }, { primary: true }) });

afterEach(() => {
  vi.useRealTimers();
});

describe('扩展存储后端', () => {
  it('后端种类为 extension；与扩展设置分开存放，keys 只列出指定前缀', async () => {
    const area = fakeStorageArea();
    area.data.set('settings', { pets: [] });
    const b = new ExtensionStorageBackend(area);
    expect(b.kind).toBe('extension');
    await b.put('pawge:v1:bookmark:state', { petId: 'bookmark', schemaVersion: 1, updatedAt: 1, revision: 1, payload: { energy: 1 } }, null);
    expect(await b.keys('pawge:')).toEqual(['pawge:v1:bookmark:state']);
    expect(area.data.get('settings')).toEqual({ pets: [] });
  });
});

describe('扩展漫游适配器：执行后台的调度', () => {
  const bundle = { emittedAt: 5, slots: [{ petId: 'bookmark', enterEdge: 'right', yRatio: 3, vxSign: -1, expression: 'happy' }, { petId: 'bad', enterEdge: 'up' }] } as unknown as RoamingHandoffBundle;

  it('grant：获得主权并把逐字段重建过的交接包交给内核；已是主权页时再通知一次（宠物原路走回）', () => {
    const p = new ExtensionRuntimePresenceAdapter({ request: () => undefined });
    const changes: boolean[] = [];
    const ins: RoamingHandoffBundle[] = [];
    p.onPrimaryChange((x) => changes.push(x));
    p.onTransferIn((b) => ins.push(b));
    p.grant(bundle);
    expect(p.isPrimaryActive).toBe(true);
    expect(ins).toEqual([{ emittedAt: 5, slots: [{ petId: 'bookmark', enterEdge: 'right', yRatio: 0.95, vxSign: -1, liveDrives: undefined, expression: 'happy' }] }]);
    p.grant(null);
    expect(changes).toEqual([true, true]);
    p.revoke();
    p.revoke();
    expect(changes).toEqual([true, true, false]);
  });

  it('transferOut：交给内核走出边缘；内核迟迟不交回时 3s 超时返回 null；非主权页直接返回 null', async () => {
    vi.useFakeTimers();
    const p = new ExtensionRuntimePresenceAdapter({ request: () => undefined }, { primary: true });
    expect(await new ExtensionRuntimePresenceAdapter({ request: () => undefined }).transferOut('left')).toBeNull();
    p.onTransferOut((edge) => Promise.resolve({ emittedAt: 1, slots: [{ petId: 'bookmark', enterEdge: edge === 'left' ? 'right' : 'left', yRatio: 0.5, vxSign: 1 }] }));
    expect((await p.transferOut('left'))?.slots[0]?.enterEdge).toBe('right');
    const slow = new ExtensionRuntimePresenceAdapter({ request: () => undefined }, { primary: true });
    slow.onTransferOut(() => new Promise(() => undefined));
    const pending = slow.transferOut('right');
    await vi.advanceTimersByTimeAsync(3000);
    expect(await pending).toBeNull();
  });

  it('requestPrimary：经端口请求，至少间隔 3s；主权页与已销毁时返回 false', () => {
    let now = 0;
    let sent = 0;
    const p = new ExtensionRuntimePresenceAdapter({ request: () => { sent++; } }, { now: () => now });
    expect(p.requestPrimary()).toBe(true);
    expect(p.requestPrimary()).toBe(false);
    now += REQUEST_INTERVAL_MS;
    expect(p.requestPrimary()).toBe(true);
    expect(sent).toBe(2);
    p.grant(null);
    expect(p.requestPrimary()).toBe(false);
    p.dispose();
    expect(p.isPrimaryActive).toBe(false);
  });
});

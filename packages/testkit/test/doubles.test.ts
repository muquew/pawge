import { describe, expect, it } from 'vitest';
import {
  FakeDomSandbox,
  MemoryStorageBackend,
  NullPresence,
  createFakeRuntime,
  describePresenceConformance,
  describeRuntimeModulesConformance,
  describeStorageBackendConformance,
  entityId,
} from '../src/index.js';

describeStorageBackendConformance('MemoryStorageBackend', { create: () => new MemoryStorageBackend() });
describePresenceConformance('NullPresence', { create: () => new NullPresence() });
describeRuntimeModulesConformance('createFakeRuntime', { create: () => createFakeRuntime().modules });

describe('FakeDomSandbox 实现蓝图 5.4 的会话与配额', () => {
  const target = entityId('card-a');
  const signal = () => new AbortController().signal;

  it('全页同一时刻至多 1 个会话', () => {
    const sb = new FakeDomSandbox({ now: () => 0 });
    const a = sb.createSlotView('a').openSession({ origin: 'user', signal: signal() });
    const b = sb.createSlotView('b').openSession({ origin: 'user', signal: signal() });
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ ok: false, reason: 'busy' });
  });

  it('自主会话每 60s 至多 4 个，用户点播不计入', () => {
    let now = 0;
    const sb = new FakeDomSandbox({ now: () => now });
    const view = sb.createSlotView('a');
    for (let i = 0; i < 4; i++) {
      const r = view.openSession({ origin: 'auto', signal: signal() });
      expect(r.ok).toBe(true);
      if (r.ok) r.session.close();
      now += 1000;
    }
    expect(view.openSession({ origin: 'auto', signal: signal() })).toMatchObject({ ok: false, reason: 'quota' });
    const user = view.openSession({ origin: 'user', signal: signal() });
    expect(user.ok).toBe(true);
    if (user.ok) user.session.close();
    now += 60_000;
    expect(view.sessionAvailable('auto')).toBe(true);
  });

  it('会话内至多 4 个租约，同一实体互斥，中止信号关闭会话并回收租约', () => {
    const sb = new FakeDomSandbox({ now: () => 0 });
    const ac = new AbortController();
    const r = sb.createSlotView('a').openSession({ origin: 'user', signal: ac.signal });
    if (!r.ok) throw new Error('应能打开会话');
    expect(r.session.composite(target, { maxDurationMs: 1000 })).not.toBeNull();
    expect(r.session.composite(target, { maxDurationMs: 1000 }), '同一实体互斥').toBeNull();
    for (let i = 0; i < 3; i++) expect(r.session.composite(entityId(`x${String(i)}`), { maxDurationMs: 1000 })).not.toBeNull();
    expect(r.session.composite(entityId('x9'), { maxDurationMs: 1000 }), '超过 4 个').toBeNull();
    expect(sb.activeLeaseCount).toBe(4);
    ac.abort();
    expect(sb.activeLeaseCount).toBe(0);
    expect(sb.openSessionSlot).toBeNull();
  });

  it('restrictSlot 立即回收并以 safety 拒绝新会话；策略降级回收代理体租约', () => {
    const sb = new FakeDomSandbox({ now: () => 0 });
    const view = sb.createSlotView('a');
    const r = view.openSession({ origin: 'user', signal: signal() });
    if (!r.ok) throw new Error('应能打开会话');
    const lease = r.session.liftGlyph(target);
    const reasons: string[] = [];
    lease?.onRevoked((why) => reasons.push(why));
    sb.restrictSlot('a', true, 'modal');
    expect(reasons).toEqual(['modal']);
    expect(view.openSession({ origin: 'user', signal: signal() })).toMatchObject({ ok: false, reason: 'safety' });
    sb.restrictSlot('a', false, 'modal');
    const r2 = view.openSession({ origin: 'user', signal: signal() });
    if (!r2.ok) throw new Error('解除收紧后应能打开会话');
    r2.session.liftRegion(target, { maxDurationMs: 1000 });
    sb.setPolicy('composite-only');
    expect(sb.activeLeaseCount).toBe(0);
  });
});

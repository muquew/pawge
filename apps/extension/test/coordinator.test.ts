import type { RoamingHandoffBundle } from '@pawge/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PresenceCoordinator, RECONNECT_GRACE_MS, REQUEST_INTERVAL_MS, TRANSFER_TIMEOUT_MS } from '../src/background/coordinator.js';
import type { BackgroundMessage, Edge } from '../src/shared/protocol.js';

const bundle: RoamingHandoffBundle = { emittedAt: 1, slots: [{ petId: 'bookmark', enterEdge: 'left', yRatio: 0.5, vxSign: 1 }] };

function rig(edge: Edge = 'right') {
  const log: Array<[number, BackgroundMessage]> = [];
  const primaries: Array<number | null> = [];
  const c = new PresenceCoordinator({
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => {
      clearTimeout(h as ReturnType<typeof setTimeout>);
    },
    edgeFor: () => Promise.resolve(edge),
    onPrimary: (t) => primaries.push(t),
  });
  const join = (tabId: number, windowId = 1, opts: { visible?: boolean; focused?: boolean; claim?: boolean } = {}): void => {
    c.connect({ tabId, windowId, post: (m) => log.push([tabId, m]) });
    c.onMessage(tabId, { t: 'hello', visible: opts.visible ?? true, focused: opts.focused ?? true, claim: opts.claim ?? false });
  };
  const sent = (tabId: number, t: BackgroundMessage['t']): BackgroundMessage[] => log.filter(([id, m]) => id === tabId && m.t === t).map(([, m]) => m);
  const lastOut = (tabId: number): Extract<BackgroundMessage, { t: 'transfer-out' }> => {
    const m = sent(tabId, 'transfer-out').at(-1);
    if (m?.t !== 'transfer-out') throw new Error('no transfer-out');
    return m;
  };
  return { c, log, primaries, join, sent, lastOut };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(100_000);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('跨站漫游调度（蓝图 6.2 第 2 条）', () => {
  it('第一个可见页面报到即获得主权；不可见页面不抢', () => {
    const r = rig();
    r.join(1, 1, { visible: false, focused: false });
    expect(r.c.primaryTabId).toBeNull();
    r.join(2);
    expect(r.c.primaryTabId).toBe(2);
    expect(r.sent(2, 'grant')).toEqual([{ t: 'grant', bundle: null }]);
  });

  it('切换标签：持有者走出朝向接收方的边缘，交接包随主权交给接收方，持有者收到 revoke', async () => {
    const r = rig('left');
    r.join(1);
    r.join(2, 1, { visible: false, focused: false });
    r.c.tabActivated(2, 1);
    await vi.advanceTimersByTimeAsync(0);
    const out = r.lastOut(1);
    expect(out.edge).toBe('left');
    expect(r.c.transferring).toBe(true);
    r.c.onMessage(1, { t: 'out-done', id: out.id, bundle });
    expect(r.c.primaryTabId).toBe(2);
    expect(r.sent(1, 'revoke')).toHaveLength(1);
    expect(r.sent(2, 'grant').at(-1)).toEqual({ t: 'grant', bundle });
  });

  it('持有者迟迟不交回交接包：超时后主权照样移交，接收方的宠物重新出生', async () => {
    const r = rig();
    r.join(1);
    r.join(2, 1, { visible: false, focused: false });
    r.c.tabActivated(2, 1);
    await vi.advanceTimersByTimeAsync(TRANSFER_TIMEOUT_MS + 1);
    expect(r.c.primaryTabId).toBe(2);
    expect(r.sent(2, 'grant').at(-1)).toEqual({ t: 'grant', bundle: null });
  });

  it('移交进行中又切到第三个标签：只记最新目标，当前移交完成后再走一次', async () => {
    const r = rig();
    r.join(1);
    r.join(2, 1, { visible: false, focused: false });
    r.join(3, 1, { visible: false, focused: false });
    r.c.tabActivated(2, 1);
    await vi.advanceTimersByTimeAsync(0);
    r.c.tabActivated(3, 1);
    r.c.tabActivated(2, 1); // 同一个目标不排队
    r.c.tabActivated(3, 1);
    r.c.onMessage(1, { t: 'out-done', id: r.lastOut(1).id, bundle });
    expect(r.c.primaryTabId).toBe(2);
    await vi.advanceTimersByTimeAsync(0);
    const out2 = r.lastOut(2);
    r.c.onMessage(2, { t: 'out-done', id: out2.id, bundle: null });
    expect(r.c.primaryTabId).toBe(3);
  });

  it('多个可见窗口之间由焦点触发的移交至少间隔 3s，间隔到后若焦点仍在则补走一次', async () => {
    const r = rig();
    r.c.windowFocused(1);
    r.join(1, 1);
    r.join(2, 2, { focused: false });
    r.c.tabActivated(1, 1);
    r.c.tabActivated(2, 2); // 未获焦点的窗口里的激活不触发移交
    expect(r.c.transferring).toBe(false);
    r.c.windowFocused(2);
    await vi.advanceTimersByTimeAsync(0);
    r.c.onMessage(1, { t: 'out-done', id: r.lastOut(1).id, bundle: null });
    expect(r.c.primaryTabId).toBe(2);
    r.c.windowFocused(1);
    expect(r.c.transferring).toBe(false); // 被间隔拒绝
    expect(r.c.moveTo(1, 'request')).toBe(false);
    await vi.advanceTimersByTimeAsync(REQUEST_INTERVAL_MS);
    expect(r.c.transferring).toBe(true);
  });

  it('焦点离开浏览器（WINDOW_ID_NONE）主权留在原处', () => {
    const r = rig();
    r.join(1);
    r.c.windowFocused(null);
    expect(r.c.primaryTabId).toBe(1);
  });

  it('接收方中途关闭：主权留在持有者，走出去的宠物原路走回', async () => {
    const r = rig();
    r.join(1);
    r.join(2, 1, { visible: false, focused: false });
    r.c.tabActivated(2, 1);
    await vi.advanceTimersByTimeAsync(0);
    r.c.tabRemoved(2);
    expect(r.c.primaryTabId).toBe(1);
    expect(r.sent(1, 'grant').at(-1)).toEqual({ t: 'grant', bundle: null });
  });

  it('主权页关闭：立即交给焦点窗口的活跃标签页', () => {
    const r = rig();
    r.join(1);
    r.join(2, 1, { visible: true, focused: false });
    r.c.windowFocused(1);
    r.c.tabActivated(1, 1);
    // 1 关闭，浏览器激活 2
    r.c.tabRemoved(1);
    r.c.tabActivated(2, 1);
    expect(r.c.primaryTabId).toBe(2);
  });

  it('主权页整页跳转：端口断开后同一标签页在宽限内重新报到，原地续上，不交给别的窗口', async () => {
    const r = rig();
    r.join(1, 1);
    r.join(2, 2, { focused: false });
    r.c.disconnect(1);
    expect(r.c.primaryTabId).toBeNull();
    await vi.advanceTimersByTimeAsync(RECONNECT_GRACE_MS / 2);
    r.join(1, 1);
    expect(r.c.primaryTabId).toBe(1);
    await vi.advanceTimersByTimeAsync(RECONNECT_GRACE_MS);
    expect(r.c.primaryTabId).toBe(1);
  });

  it('整页跳转的宽限里人切去了别的标签页：宠物归那一页，跳转的那页回来不会再有一只', async () => {
    const r = rig();
    r.join(1, 1);
    r.join(2, 1, { visible: false, focused: false });
    r.c.disconnect(1);
    r.c.tabActivated(2, 1);
    expect(r.c.primaryTabId).toBe(2);
    const grants = r.sent(1, 'grant').length;
    r.join(1, 1, { visible: false, focused: false });
    await vi.advanceTimersByTimeAsync(RECONNECT_GRACE_MS + 1);
    expect(r.c.primaryTabId).toBe(2);
    expect(r.sent(1, 'grant')).toHaveLength(grants);
  });

  it('自称有宠物的页面回到最前面、但是宠物已经在别处：先让出，再把宠物叫过来', async () => {
    const r = rig();
    r.join(2, 1, { visible: false, focused: false });
    r.c.onMessage(2, { t: 'visibility', visible: true, focused: true });
    expect(r.c.primaryTabId).toBe(2);
    r.c.tabActivated(1, 1);
    r.join(1, 1, { claim: true });
    expect(r.sent(1, 'revoke')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(0);
    r.c.onMessage(2, { t: 'out-done', id: r.lastOut(2).id, bundle });
    expect(r.c.primaryTabId).toBe(1);
  });

  it('宽限过后仍未回来：交给最近活跃的可见标签页', async () => {
    const r = rig();
    r.join(1, 1);
    r.join(2, 2, { focused: false });
    r.c.disconnect(1);
    await vi.advanceTimersByTimeAsync(RECONNECT_GRACE_MS + 1);
    expect(r.c.primaryTabId).toBe(2);
  });

  it('后台重启：认领主权的页面直接续任，第二个认领者被 revoke', () => {
    const r = rig();
    r.join(5, 1, { claim: true });
    expect(r.c.primaryTabId).toBe(5);
    expect(r.sent(5, 'grant')).toHaveLength(0);
    r.join(6, 1, { claim: true, visible: false, focused: false });
    expect(r.sent(6, 'revoke')).toHaveLength(1);
  });

  it('本页离开（规则关闭、让位给站长）：交出主权，之后不再参与', async () => {
    const r = rig();
    r.join(1);
    r.join(2, 1, { visible: true, focused: false });
    r.c.onMessage(1, { t: 'leave' });
    expect(r.c.primaryTabId).toBe(2);
    r.c.tabActivated(1, 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(r.c.primaryTabId).toBe(2);
    expect(r.c.transferring).toBe(false);
  });

  it('菜单“叫它过来”：经 request 移交，受 3s 间隔约束', async () => {
    const r = rig();
    r.join(1);
    r.join(2, 1, { visible: true, focused: false });
    r.c.onMessage(2, { t: 'request' });
    await vi.advanceTimersByTimeAsync(0);
    r.c.onMessage(1, { t: 'out-done', id: r.lastOut(1).id, bundle: null });
    expect(r.c.primaryTabId).toBe(2);
    expect(r.c.moveTo(1, 'request')).toBe(false);
    // 间隔一到自己补走，不用再点一次
    await vi.advanceTimersByTimeAsync(REQUEST_INTERVAL_MS);
    expect(r.c.transferring).toBe(true);
    r.c.onMessage(2, { t: 'out-done', id: r.lastOut(2).id, bundle: null });
    expect(r.c.primaryTabId).toBe(1);
  });

  it('宠物刚从这一页出发，人又切回来：走完那一趟就回来；又切过去就算了', async () => {
    const r = rig();
    r.join(1);
    r.join(2, 1, { visible: false, focused: false });
    r.c.tabActivated(2, 1);
    await vi.advanceTimersByTimeAsync(0);
    r.c.tabActivated(1, 1);
    r.c.onMessage(1, { t: 'out-done', id: r.lastOut(1).id, bundle });
    await vi.advanceTimersByTimeAsync(0);
    r.c.onMessage(2, { t: 'out-done', id: r.lastOut(2).id, bundle });
    expect(r.c.primaryTabId).toBe(1);

    r.c.tabActivated(2, 1);
    await vi.advanceTimersByTimeAsync(0);
    r.c.tabActivated(1, 1);
    r.c.tabActivated(2, 1);
    r.c.onMessage(1, { t: 'out-done', id: r.lastOut(1).id, bundle });
    await vi.advanceTimersByTimeAsync(0);
    expect(r.c.primaryTabId).toBe(2);
    expect(r.c.transferring).toBe(false);
  });

  it('非持有者的 out-done 与过期编号一律忽略', async () => {
    const r = rig();
    r.join(1);
    r.join(2, 1, { visible: false, focused: false });
    r.c.tabActivated(2, 1);
    await vi.advanceTimersByTimeAsync(0);
    const id = r.lastOut(1).id;
    r.c.onMessage(2, { t: 'out-done', id, bundle });
    r.c.onMessage(1, { t: 'out-done', id: id + 99, bundle });
    expect(r.c.primaryTabId).toBe(1);
    expect(r.c.transferring).toBe(true);
  });
});

import type { RoamingHandoffBundle } from '@pawge/contracts';
import { describePresenceConformance } from '@pawge/testkit';
import { afterEach, describe, expect, it } from 'vitest';
import { createWebPresence, REQUEST_INTERVAL_MS, WebLocksPresenceAdapter } from '../src/index.js';

/** 一个“标签页”替身：自己的 document 可见性、焦点事件与窗口位置；锁与频道用真实浏览器实现 */
class FakeTab extends EventTarget {
  readonly document: EventTarget & { visibilityState: DocumentVisibilityState };
  readonly navigator: Navigator = navigator;
  screenX: number;
  readonly outerWidth = 800;

  constructor(x: number) {
    super();
    const doc = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState };
    doc.visibilityState = 'visible';
    this.document = doc;
    this.screenX = x;
  }

  setVisible(v: boolean): void {
    this.document.visibilityState = v ? 'visible' : 'hidden';
    this.document.dispatchEvent(new Event('visibilitychange'));
  }

  focus(): void {
    this.dispatchEvent(new Event('focus'));
  }

  pagehide(): void {
    this.dispatchEvent(new Event('pagehide'));
  }

  pageshow(persisted: boolean): void {
    const e = new Event('pageshow') as Event & { persisted: boolean };
    Object.defineProperty(e, 'persisted', { value: persisted });
    this.dispatchEvent(e);
  }
}

let seq = 0;
const live: WebLocksPresenceAdapter[] = [];

function open(ns: string, x: number, now?: () => number): { tab: FakeTab; p: WebLocksPresenceAdapter } {
  const tab = new FakeTab(x);
  const p = new WebLocksPresenceAdapter({ namespace: ns, window: tab as unknown as Window, now });
  live.push(p);
  return { tab, p };
}

async function until(cond: () => boolean, ms = 2000): Promise<number> {
  const t0 = performance.now();
  while (!cond()) {
    if (performance.now() - t0 > ms) throw new Error('condition not met in time');
    await new Promise((r) => setTimeout(r, 2));
  }
  return performance.now() - t0;
}

const SLOT = { petId: 'dummy-box', enterEdge: 'left', yRatio: 0.5, vxSign: 1, liveDrives: { energy: 60, mood: 70, affinity: 40, curiosity: 50 }, expression: 'happy' } as const;

afterEach(() => {
  for (const p of live.splice(0)) p.dispose();
});

describePresenceConformance('WebLocksPresenceAdapter', {
  create: () => new WebLocksPresenceAdapter({ namespace: `conf${String(++seq)}`, window: new FakeTab(0) as unknown as Window }),
});

describe('WebLocksPresenceAdapter：同源多标签页主权', () => {
  it('同一时刻只有一个主权页；主权页释放（关闭）后排队的标签页立即接管', async () => {
    const ns = `t${String(++seq)}`;
    const a = open(ns, 0);
    await until(() => a.p.isPrimaryActive);
    const b = open(ns, 900);
    await new Promise((r) => setTimeout(r, 60));
    expect(a.p.isPrimaryActive).toBe(true);
    expect(b.p.isPrimaryActive).toBe(false);
    a.p.dispose();
    const took = await until(() => b.p.isPrimaryActive);
    expect(took).toBeLessThan(50 + 16);
  });

  it('获得焦点的非主权页请求移交：主权页从朝向请求方的边缘交出交接包，请求方收到后成为主权', async () => {
    const ns = `t${String(++seq)}`;
    const a = open(ns, 0);
    await until(() => a.p.isPrimaryActive);
    const b = open(ns, 1200);
    const edges: string[] = [];
    a.p.onTransferOut((edge) => {
      edges.push(edge);
      return Promise.resolve({ emittedAt: Date.now(), slots: [SLOT] });
    });
    const got: RoamingHandoffBundle[] = [];
    const order: string[] = [];
    a.p.onPrimaryChange((v) => order.push(`a:${String(v)}`));
    b.p.onPrimaryChange((v) => order.push(`b:${String(v)}`));
    b.p.onTransferIn((bundle) => {
      order.push('b:in');
      got.push(bundle);
    });
    b.tab.focus();
    await until(() => b.p.isPrimaryActive && got.length === 1);
    expect(a.p.isPrimaryActive).toBe(false);
    expect(edges).toEqual(['right']);
    // 主权变化先于交接包交付（内核据此推迟一个微任务再决定入场方式）
    expect(order).toEqual(['a:false', 'b:true', 'b:in']);
    expect(got[0]?.slots).toEqual([SLOT]);
  });

  it('交接包定向：排在队首的第三个标签页拿到锁后发现不是给自己的，立刻让出', async () => {
    const ns = `t${String(++seq)}`;
    const a = open(ns, 0);
    await until(() => a.p.isPrimaryActive);
    const c = open(ns, 400); // 先排队
    await new Promise((r) => setTimeout(r, 20));
    const b = open(ns, 1200);
    a.p.onTransferOut(() => Promise.resolve({ emittedAt: Date.now(), slots: [SLOT] }));
    const gotB: RoamingHandoffBundle[] = [];
    const gotC: RoamingHandoffBundle[] = [];
    b.p.onTransferIn((x) => gotB.push(x));
    c.p.onTransferIn((x) => gotC.push(x));
    b.tab.focus();
    await until(() => b.p.isPrimaryActive && gotB.length === 1);
    expect(c.p.isPrimaryActive).toBe(false);
    expect(gotC).toEqual([]);
  });

  it('移交请求至少间隔 3s（防止快速切换导致宠物来回瞬移）', () => {
    let t = 10_000;
    const ns = `t${String(++seq)}`;
    const { p } = open(ns, 0, () => t);
    // 还没拿到锁：不是主权，可以请求
    expect(p.isPrimaryActive).toBe(false);
    expect(p.requestPrimary()).toBe(true);
    t += REQUEST_INTERVAL_MS - 1;
    expect(p.requestPrimary()).toBe(false);
    t += 1;
    expect(p.requestPrimary()).toBe(true);
  });

  it('主权页隐藏超过 1s 释放主权，可见的标签页接管；隐藏的标签页不排队', async () => {
    const ns = `t${String(++seq)}`;
    const a = open(ns, 0);
    await until(() => a.p.isPrimaryActive);
    const b = open(ns, 900);
    a.tab.setVisible(false);
    await new Promise((r) => setTimeout(r, 500));
    expect(a.p.isPrimaryActive).toBe(true);
    await until(() => b.p.isPrimaryActive, 1500);
    expect(a.p.isPrimaryActive).toBe(false);
    // a 仍隐藏：b 关闭后没有人接管
    b.p.dispose();
    await new Promise((r) => setTimeout(r, 80));
    expect(a.p.isPrimaryActive).toBe(false);
    a.tab.setVisible(true);
    await until(() => a.p.isPrimaryActive);
  });

  it('往返缓存：pagehide 释放锁并让位，pageshow(persisted) 后重新排队', async () => {
    const ns = `t${String(++seq)}`;
    const a = open(ns, 0);
    await until(() => a.p.isPrimaryActive);
    const b = open(ns, 900);
    a.tab.pagehide();
    expect(a.p.isPrimaryActive).toBe(false);
    await until(() => b.p.isPrimaryActive);
    a.tab.pageshow(true);
    b.p.dispose();
    await until(() => a.p.isPrimaryActive);
  });

  it('畸形交接消息被忽略；交接包里不合规的单只被丢弃', async () => {
    const ns = `t${String(++seq)}`;
    const a = open(ns, 0);
    await until(() => a.p.isPrimaryActive);
    const b = open(ns, 1200);
    a.p.onTransferOut(() => Promise.resolve({ emittedAt: Date.now(), slots: [SLOT, { ...SLOT, petId: 'x'.repeat(65) }] }));
    const got: RoamingHandoffBundle[] = [];
    b.p.onTransferIn((x) => got.push(x));
    const ch = new BroadcastChannel(`pawge_presence:${ns}`);
    ch.postMessage({ type: 'handoff', from: 'evil', to: b.p.id, bundle: { emittedAt: 1, slots: [{ petId: 1 }], __proto__: null } });
    ch.postMessage({ type: 'nope' });
    ch.close();
    b.tab.focus();
    await until(() => b.p.isPrimaryActive && got.length === 1);
    expect(got[0]?.slots).toEqual([SLOT]);
  });

  it('不支持 Web Locks 的环境：始终按主权处理；independent 模式不创建适配器', () => {
    const tab = new FakeTab(0);
    Object.defineProperty(tab, 'navigator', { value: {} });
    const p = new WebLocksPresenceAdapter({ window: tab as unknown as Window });
    expect(p.isPrimaryActive).toBe(true);
    p.dispose();
    expect(createWebPresence('independent')).toBeNull();
  });
});

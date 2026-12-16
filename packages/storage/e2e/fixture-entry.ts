/**
 * 多标签页 e2e 夹具：每个标签页挂一个真实的 Web Locks 漫游适配器与 IndexedDB 作用域记忆。
 * 测试频道 pawge_test 只用来回传时间戳，测量强关接管延迟。
 */
import type { RoamingHandoffBundle } from '@pawge/contracts';
import { createStorage, createStorageBackend, WebLocksPresenceAdapter } from '../src/index.js';

interface E2eState {
  readonly tab: string;
  readonly presence: WebLocksPresenceAdapter;
  primarySince: number | null;
  readonly received: RoamingHandoffBundle[];
  readonly edges: string[];
  bumpVisits(): Promise<number>;
  readVisits(): Promise<number>;
}

declare global {
  interface Window {
    __e2e: E2eState;
  }
}

const tab = new URLSearchParams(location.search).get('tab') ?? '?';

// 各引擎在 Playwright 下对后台标签页的可见性处理不同（Firefox 只有前台可见，另两个全部可见）。
// 多页用例测的是锁与移交协议，统一把页面视为可见；隐藏时的让位规则由单测覆盖。
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
// 测试频道同样要在 pagehide 时关闭：打开的 BroadcastChannel 会让页面失去往返缓存资格
let test = new BroadcastChannel('pawge_test');
// 先于适配器注册：页面隐藏时先报时间戳，再由适配器释放锁
addEventListener('pagehide', () => {
  test.postMessage({ type: 'pagehide', tab, at: Date.now() });
  test.close();
});
addEventListener('pageshow', (e) => {
  if (e.persisted) test = new BroadcastChannel('pawge_test');
});

const presence = new WebLocksPresenceAdapter({
  namespace: 'e2e',
  onChange: (primary) => {
    state.primarySince = primary ? Date.now() : null;
    if (primary) test.postMessage({ type: 'primary', tab, at: Date.now() });
  },
});

const backend = createStorageBackend('auto', 'e2e', { onFallback: () => undefined });
const scoped = createStorage(backend).scoped('dummy-box', 1, null);

const state: E2eState = {
  tab,
  presence,
  primarySince: null,
  received: [],
  edges: [],
  async bumpVisits() {
    const cur = await scoped.readState<{ visits?: number }>();
    const visits = (cur?.visits ?? 0) + 1;
    await scoped.writeState({ visits });
    return visits;
  },
  async readVisits() {
    const cur = await scoped.readState<{ visits?: number }>();
    return cur?.visits ?? 0;
  },
};
presence.onTransferOut((edge) => {
  state.edges.push(edge);
  return Promise.resolve({ emittedAt: Date.now(), slots: [{ petId: 'dummy-box', enterEdge: edge === 'right' ? 'left' : 'right', yRatio: 0.6, vxSign: edge === 'right' ? 1 : -1 }] });
});
presence.onTransferIn((b) => {
  state.received.push(b);
});
window.__e2e = state;

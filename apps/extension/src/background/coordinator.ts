/**
 * 扩展跨站漫游的调度中心（蓝图 6.2 第 2 条）：后台统一监听标签激活与窗口焦点，经每个标签页的 runtime.Port
 * 决定“唯一活跃灵魂”在哪个标签页，并转交交接包。与网页后端同一套主权规则：
 *
 * - 激活的标签页（所在窗口获得焦点时）立即请求主权：持有者让宠物走出朝向接收方的边缘，交接包随主权一起交给接收方；
 * - 多个可见窗口之间由焦点触发的移交至少间隔 3s，不来回抢夺；菜单“叫它过来”同样受此间隔约束；
 * - 移交进行中又有新的目标时只记下最新的一个，当前移交完成后再走一次；
 * - 主权页关闭时立即交给当前窗口的活跃标签页；主权页整页跳转（端口断开）时留出宽限，同一标签页重新连上就原地续上。
 *
 * 纯逻辑：不碰任何浏览器 API，经构造参数注入时钟与边缘判定，单元测试直接驱动。
 */
import type { RoamingHandoffBundle } from '@pawge/contracts';
import type { BackgroundMessage, ContentMessage, Edge } from '../shared/protocol.js';

/** 焦点触发与“叫它过来”的移交最小间隔（与网页后端一致） */
export const REQUEST_INTERVAL_MS = 3000;
/** 等待持有者交回交接包的上限（宠物走出边缘最多 2.5s，留出余量） */
export const TRANSFER_TIMEOUT_MS = 3500;
/** 主权页端口断开（整页跳转、后台重启）后，等同一标签页重新连上的宽限 */
export const RECONNECT_GRACE_MS = 1500;

export interface TabEndpoint {
  readonly tabId: number;
  readonly windowId: number;
  post(msg: BackgroundMessage): void;
}

export interface CoordinatorDeps {
  readonly now: () => number;
  readonly setTimer: (fn: () => void, ms: number) => unknown;
  readonly clearTimer: (handle: unknown) => void;
  /** 宠物从 from 走向 to 时离开 from 的哪一侧（不同窗口比较左右位置，同一窗口比较标签顺序） */
  readonly edgeFor: (from: { readonly tabId: number; readonly windowId: number }, to: { readonly tabId: number; readonly windowId: number }) => Promise<Edge>;
  readonly onPrimary?: ((tabId: number | null) => void) | undefined;
}

interface TabState {
  readonly endpoint: TabEndpoint;
  visible: boolean;
  focused: boolean;
  /** 本页参与漫游（未被规则关闭、未让位给站长舞台） */
  eligible: boolean;
  lastActiveAt: number;
}

interface Transfer {
  readonly id: number;
  readonly from: number;
  readonly to: number;
  readonly timer: unknown;
}

export type MoveCause = 'activation' | 'focus' | 'request' | 'fallback';

export class PresenceCoordinator {
  readonly #deps: CoordinatorDeps;
  readonly #tabs = new Map<number, TabState>();
  readonly #activeByWindow = new Map<number, number>();
  #focusedWindow: number | null = null;
  #primary: number | null = null;
  #transfer: Transfer | null = null;
  #queued: number | null = null;
  #nextId = 1;
  #lastPoliteAt = -Infinity;
  #retry: unknown = null;
  #grace: { readonly tabId: number; readonly timer: unknown } | null = null;

  constructor(deps: CoordinatorDeps) {
    this.#deps = deps;
  }

  get primaryTabId(): number | null {
    return this.#primary;
  }

  get transferring(): boolean {
    return this.#transfer !== null;
  }

  get connectedTabIds(): ReadonlyArray<number> {
    return [...this.#tabs.keys()];
  }

  isConnected(tabId: number): boolean {
    return this.#tabs.has(tabId);
  }

  endpointOf(tabId: number): TabEndpoint | null {
    return this.#tabs.get(tabId)?.endpoint ?? null;
  }

  // ———————————————— 端口生命周期 ————————————————

  connect(endpoint: TabEndpoint): void {
    const prev = this.#tabs.get(endpoint.tabId);
    this.#tabs.set(endpoint.tabId, { endpoint, visible: prev?.visible ?? false, focused: prev?.focused ?? false, eligible: false, lastActiveAt: prev?.lastActiveAt ?? -Infinity });
  }

  /** 端口断开：removed 为 true 表示标签页已关闭（不再等它回来） */
  disconnect(tabId: number, removed = false): void {
    const st = this.#tabs.get(tabId);
    if (!st) return;
    this.#tabs.delete(tabId);
    if (removed) {
      for (const [w, t] of this.#activeByWindow) if (t === tabId) this.#activeByWindow.delete(w);
    }
    if (this.#queued === tabId) this.#queued = null;
    const tr = this.#transfer;
    if (tr && (tr.from === tabId || tr.to === tabId)) {
      // 持有者中途离开：交接包随它而去，接收方以重新出生入场；接收方离开：主权交还给持有者或其他候选
      this.#finishTransfer(tr.id, null);
      return;
    }
    if (this.#primary !== tabId) return;
    this.#setPrimary(null);
    if (removed) {
      this.#fallback();
      return;
    }
    this.#clearGrace();
    this.#grace = {
      tabId,
      timer: this.#deps.setTimer(() => {
        this.#grace = null;
        if (this.#primary === null) this.#fallback();
      }, RECONNECT_GRACE_MS),
    };
  }

  tabRemoved(tabId: number): void {
    if (this.#tabs.has(tabId)) this.disconnect(tabId, true);
    for (const [w, t] of this.#activeByWindow) if (t === tabId) this.#activeByWindow.delete(w);
  }

  onMessage(tabId: number, msg: ContentMessage): void {
    const st = this.#tabs.get(tabId);
    if (!st) return;
    switch (msg.t) {
      case 'hello':
        st.visible = msg.visible;
        st.focused = msg.focused;
        st.eligible = true;
        this.#onHello(st, msg.claim);
        return;
      case 'visibility': {
        const gained = msg.visible && msg.focused && !(st.visible && st.focused);
        st.visible = msg.visible;
        st.focused = msg.focused;
        if (gained && st.eligible) {
          st.lastActiveAt = this.#deps.now();
          this.moveTo(tabId, 'focus');
        }
        return;
      }
      case 'request':
        this.moveTo(tabId, 'request');
        return;
      case 'leave':
        st.eligible = false;
        if (this.#primary === tabId) {
          this.#setPrimary(null);
          this.#fallback();
        }
        return;
      case 'out-done':
        if (this.#transfer?.id === msg.id && this.#transfer.from === tabId) this.#finishTransfer(msg.id, msg.bundle);
        return;
      case 'reply':
        return; // 由指令路由处理
    }
  }

  #onHello(st: TabState, claim: boolean): void {
    const tabId = st.endpoint.tabId;
    if (this.#grace?.tabId === tabId) {
      // 主权页整页跳转后回来了：原地续上（宠物位置由页内接力记录续接）
      this.#clearGrace();
      this.#grant(tabId, null);
      return;
    }
    if (claim) {
      // 后台重启后各页重新报到：认领主权的页面在无人持有时直接续任，否则让出
      if (this.#primary === null && this.#transfer === null) {
        this.#setPrimary(tabId);
        return;
      }
      if (this.#primary === tabId) return;
      // 别处已经有了：先让出，再和别的页面一样看要不要跟过来
      st.endpoint.post({ t: 'revoke' });
    }
    if (this.#primary === null && this.#transfer === null) {
      if (st.visible) this.#grant(tabId, null);
      return;
    }
    // 新打开（或刚允许）的页面正处于前台：宠物跟过来
    const activeHere = this.#activeByWindow.get(st.endpoint.windowId) === tabId;
    if (st.visible && (st.focused || activeHere) && (this.#focusedWindow === null || this.#focusedWindow === st.endpoint.windowId)) {
      st.lastActiveAt = this.#deps.now();
      this.moveTo(tabId, 'activation');
    }
  }

  // ———————————————— 浏览器事件 ————————————————

  tabActivated(tabId: number, windowId: number): void {
    this.#activeByWindow.set(windowId, tabId);
    const st = this.#tabs.get(tabId);
    if (st) st.lastActiveAt = this.#deps.now();
    if (this.#focusedWindow !== null && this.#focusedWindow !== windowId) return;
    if (st?.eligible) this.moveTo(tabId, 'activation');
  }

  windowFocused(windowId: number | null): void {
    if (windowId === null) return; // 焦点离开浏览器：主权留在原处
    this.#focusedWindow = windowId;
    const tabId = this.#activeByWindow.get(windowId);
    if (tabId === undefined) return;
    const st = this.#tabs.get(tabId);
    if (st?.eligible) this.moveTo(tabId, 'focus');
  }

  /** 发起移交；被间隔或状态拒绝时返回 false（被间隔拒绝的，间隔一到、那一页还在最前面，就补走一次） */
  moveTo(tabId: number, cause: MoveCause): boolean {
    const st = this.#tabs.get(tabId);
    if (this.#transfer) {
      const already = this.#transfer.to === tabId;
      if (!already && !st?.eligible) return false;
      // 正往别处走：这一趟走完再过来（宠物刚从本页出发、人又回来了，也一样）；只记最新的那个目标
      this.#queued = already ? null : tabId;
      return true;
    }
    if (!st?.eligible || this.#primary === tabId) return false;
    const holder = this.#primary === null ? undefined : this.#tabs.get(this.#primary);
    if (!holder) {
      this.#grant(tabId, null);
      return true;
    }
    if (cause === 'focus' || cause === 'request') {
      const wait = this.#lastPoliteAt + REQUEST_INTERVAL_MS - this.#deps.now();
      if (wait > 0) {
        this.#scheduleRetry(tabId, wait);
        return false;
      }
      this.#lastPoliteAt = this.#deps.now();
    }
    this.#startTransfer(holder.endpoint, st.endpoint);
    return true;
  }

  dispose(): void {
    if (this.#transfer) this.#deps.clearTimer(this.#transfer.timer);
    this.#transfer = null;
    this.#clearGrace();
    if (this.#retry !== null) this.#deps.clearTimer(this.#retry);
    this.#retry = null;
    this.#tabs.clear();
  }

  // ———————————————— 内部 ————————————————

  #scheduleRetry(tabId: number, wait: number): void {
    if (this.#retry !== null) this.#deps.clearTimer(this.#retry);
    this.#retry = this.#deps.setTimer(() => {
      this.#retry = null;
      const st = this.#tabs.get(tabId);
      const stillFront = st?.visible === true && (this.#focusedWindow === null || this.#activeByWindow.get(this.#focusedWindow) === tabId || st.focused);
      if (stillFront) this.moveTo(tabId, 'focus');
    }, wait);
  }

  #startTransfer(from: TabEndpoint, to: TabEndpoint): void {
    const id = this.#nextId++;
    const timer = this.#deps.setTimer(() => {
      this.#finishTransfer(id, null);
    }, TRANSFER_TIMEOUT_MS);
    this.#transfer = { id, from: from.tabId, to: to.tabId, timer };
    void this.#deps
      .edgeFor({ tabId: from.tabId, windowId: from.windowId }, { tabId: to.tabId, windowId: to.windowId })
      .catch((): Edge => 'right')
      .then((edge) => {
        if (this.#transfer?.id !== id) return;
        this.#tabs.get(from.tabId)?.endpoint.post({ t: 'transfer-out', id, edge });
      });
  }

  #finishTransfer(id: number, bundle: RoamingHandoffBundle | null): void {
    const tr = this.#transfer;
    if (tr?.id !== id) return;
    this.#deps.clearTimer(tr.timer);
    this.#transfer = null;
    const target = this.#tabs.get(tr.to);
    const holder = this.#tabs.get(tr.from);
    if (target?.eligible) {
      holder?.endpoint.post({ t: 'revoke' });
      this.#grant(tr.to, bundle);
    } else if (holder?.eligible) {
      // 接收方中途关闭：主权留在原处，走出去的宠物原路走回
      this.#grant(tr.from, null);
    } else {
      this.#setPrimary(null);
      this.#fallback();
    }
    const next = this.#queued;
    this.#queued = null;
    if (next !== null && next !== this.#primary) this.moveTo(next, 'activation');
  }

  #grant(tabId: number, bundle: RoamingHandoffBundle | null): void {
    const st = this.#tabs.get(tabId);
    if (!st) return;
    this.#setPrimary(tabId);
    st.endpoint.post({ t: 'grant', bundle });
  }

  #setPrimary(tabId: number | null): void {
    // 有了新的主权页，就不再等先前跳转的那一页：它回来时照普通页面算，不然两页各有一只
    if (tabId !== null) this.#clearGrace();
    if (this.#primary === tabId) return;
    this.#primary = tabId;
    this.#deps.onPrimary?.(tabId);
  }

  #clearGrace(): void {
    if (this.#grace) this.#deps.clearTimer(this.#grace.timer);
    this.#grace = null;
  }

  /** 没有主权页时挑一个接班者：焦点窗口的活跃标签页优先，其次最近活跃的可见标签页 */
  #fallback(): void {
    if (this.#primary !== null || this.#transfer !== null) return;
    const focusedActive = this.#focusedWindow === null ? undefined : this.#activeByWindow.get(this.#focusedWindow);
    const pick = (focusedActive !== undefined && this.#tabs.get(focusedActive)?.eligible ? focusedActive : undefined)
      ?? [...this.#tabs.values()].filter((s) => s.eligible && s.visible).sort((a, b) => b.lastActiveAt - a.lastActiveAt)[0]?.endpoint.tabId;
    if (pick !== undefined) this.#grant(pick, null);
  }
}

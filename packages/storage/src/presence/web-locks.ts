/**
 * 网页 SDK 同源漫游后端（蓝图 6.2 第 1 条）：Web Locks 决定主权，BroadcastChannel 传递移交请求与交接包。
 *
 * - 可见的标签页都在锁队列里排队：主权页被 Ctrl+W 关闭或崩溃时，浏览器立即释放它的锁，队首标签页随即接管（< 50ms）。
 * - 主权只随“获得焦点”移动：获得焦点的非主权页发移交请求（两次请求至少间隔 3s），主权页让宠物走出朝向请求方的边缘，
 *   把交接包定向发给请求方后释放锁。若队列里排在前面的是别的标签页，它拿到锁后发现交接包不是给自己的，会立刻让出。
 * - 主权页隐藏超过 1s 主动释放；隐藏的标签页不排队。
 * - 往返缓存友好：pagehide 释放锁、关闭频道、清理计时器；pageshow 时恢复。不注册 unload / beforeunload。
 */
import type { PresenceAdapter, RoamingHandoffBundle } from '@pawge/contracts';
import { payloadProblem } from '../sanitize.js';
import { sanitizeSlot } from './session-relay.js';

export const PRESENCE_LOCK = 'pawge_presence';
export const PRESENCE_CHANNEL = 'pawge_presence';
/** 主权页隐藏多久后释放 */
export const HIDE_RELEASE_MS = 1000;
/** 两次移交请求的最小间隔 */
export const REQUEST_INTERVAL_MS = 3000;
/**
 * 拿到锁后等待交接消息的时间：用来发现“交接包是给别人的”而让出。
 * 只在近期有人发过移交请求时才等；关闭或崩溃接管时没有在途的移交，拿到锁即接管。
 */
export const ACQUIRE_SETTLE_MS = 16;
/** 定向交接包的有效期 */
const HANDOFF_TTL_MS = 1500;
/** 移交回调（宠物走出边缘）的最长等待 */
const TRANSFER_OUT_TIMEOUT_MS = 3000;

type Message =
  | { readonly type: 'request'; readonly from: string; readonly centerX: number }
  | { readonly type: 'handoff'; readonly from: string; readonly to: string; readonly bundle: RoamingHandoffBundle | null };

export interface WebLocksPresenceOptions {
  /** 锁与频道名后缀（与 storageNamespace 一致，同源多站点互不干扰） */
  readonly namespace?: string | null | undefined;
  readonly window?: Window | undefined;
  readonly locks?: LockManager | undefined;
  readonly createChannel?: ((name: string) => BroadcastChannel) | undefined;
  readonly now?: (() => number) | undefined;
  /** 主权变化通知（内核每帧也会轮询 isPrimaryActive） */
  readonly onChange?: ((primary: boolean) => void) | undefined;
}

function isBundle(v: unknown): v is RoamingHandoffBundle {
  if (typeof v !== 'object' || v === null) return false;
  const b = v as Record<string, unknown>;
  return typeof b['emittedAt'] === 'number' && Array.isArray(b['slots']) && payloadProblem(v) === null;
}

function isMessage(v: unknown): v is Message {
  if (typeof v !== 'object' || v === null) return false;
  const m = v as Record<string, unknown>;
  if (typeof m['from'] !== 'string') return false;
  if (m['type'] === 'request') return typeof m['centerX'] === 'number';
  if (m['type'] === 'handoff') return typeof m['to'] === 'string' && (m['bundle'] === null || isBundle(m['bundle']));
  return false;
}

export class WebLocksPresenceAdapter implements PresenceAdapter {
  /** 本标签页的随机标识（只在内存中，不落盘） */
  readonly id: string = Math.random().toString(36).slice(2, 12);
  readonly #win: Window;
  readonly #locks: LockManager | null;
  readonly #lockName: string;
  readonly #channelName: string;
  readonly #createChannel: (name: string) => BroadcastChannel;
  readonly #now: () => number;
  readonly #onChange: ((primary: boolean) => void) | undefined;
  readonly #out = new Set<(edge: 'left' | 'right') => Promise<RoamingHandoffBundle | null>>();
  readonly #in = new Set<(bundle: RoamingHandoffBundle) => void>();
  readonly #change = new Set<(primary: boolean) => void>();
  #primary = false;
  #channel: BroadcastChannel | null = null;
  #waiting: AbortController | null = null;
  #release: (() => void) | null = null;
  #hideTimer: ReturnType<typeof setTimeout> | null = null;
  #lastRequestAt = -Infinity;
  /** 最近一次看到（任何标签页发出的）移交请求的时刻 */
  #lastRequestSeenAt = -Infinity;
  #handingOff = false;
  /** 最近收到的定向交接包 */
  #handoff: { readonly to: string; readonly at: number; readonly bundle: RoamingHandoffBundle | null } | null = null;
  #suspended = false;
  #disposed = false;
  readonly #listeners: Array<() => void> = [];

  constructor(opts: WebLocksPresenceOptions = {}) {
    this.#win = opts.window ?? window;
    // 非安全上下文与旧浏览器没有 navigator.locks（类型库把它标成必有）
    const nav = this.#win.navigator as { readonly locks?: LockManager | undefined };
    this.#locks = opts.locks ?? nav.locks ?? null;
    const suffix = opts.namespace ? `:${opts.namespace}` : '';
    this.#lockName = PRESENCE_LOCK + suffix;
    this.#channelName = PRESENCE_CHANNEL + suffix;
    this.#createChannel = opts.createChannel ?? ((name) => new BroadcastChannel(name));
    this.#now = opts.now ?? ((): number => performance.now());
    this.#onChange = opts.onChange;
    if (!this.#locks) {
      // 不支持 Web Locks 的环境：不协调，按独立实例处理
      this.#primary = true;
      return;
    }
    const doc = this.#win.document;
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void): void => {
      this.#win.addEventListener(type, fn);
      this.#listeners.push(() => {
        this.#win.removeEventListener(type, fn);
      });
    };
    const onVis = (): void => {
      this.#onVisibility();
    };
    doc.addEventListener('visibilitychange', onVis);
    this.#listeners.push(() => {
      doc.removeEventListener('visibilitychange', onVis);
    });
    on('focus', () => {
      this.#onFocus();
    });
    on('pagehide', () => {
      this.#suspend();
    });
    on('pageshow', (e) => {
      if (e.persisted) this.#resume();
    });
    this.#resume();
  }

  get isPrimaryActive(): boolean {
    return this.#primary;
  }

  onTransferOut(cb: (edge: 'left' | 'right') => Promise<RoamingHandoffBundle | null>): () => void {
    this.#out.add(cb);
    return () => {
      this.#out.delete(cb);
    };
  }

  onPrimaryChange(cb: (primary: boolean) => void): () => void {
    this.#change.add(cb);
    return () => {
      this.#change.delete(cb);
    };
  }

  onTransferIn(cb: (bundle: RoamingHandoffBundle) => void): () => void {
    this.#in.add(cb);
    return () => {
      this.#in.delete(cb);
    };
  }

  /** 请求把宠物叫到本标签页（菜单“叫它过来”）；与焦点触发的请求共用 3s 间隔 */
  requestPrimary(): boolean {
    if (this.#primary || this.#suspended || this.#disposed || !this.#channel) return false;
    const now = this.#now();
    if (now - this.#lastRequestAt < REQUEST_INTERVAL_MS) return false;
    this.#lastRequestAt = now;
    this.#lastRequestSeenAt = now;
    this.#post({ type: 'request', from: this.id, centerX: this.#centerX() });
    this.#enqueue();
    return true;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#suspend();
    this.#disposed = true;
    for (const off of this.#listeners.splice(0)) off();
    this.#out.clear();
    this.#in.clear();
    this.#change.clear();
  }

  // —— 内部 ——

  /** 挂起或已销毁（放在方法里：await 之后要重新读取） */
  #halted(): boolean {
    return this.#suspended || this.#disposed;
  }

  #visible(): boolean {
    return this.#win.document.visibilityState === 'visible';
  }

  #centerX(): number {
    return this.#win.screenX + this.#win.outerWidth / 2;
  }

  #setPrimary(v: boolean): void {
    if (this.#primary === v) return;
    this.#primary = v;
    this.#onChange?.(v);
    for (const cb of [...this.#change]) {
      try {
        cb(v);
      } catch {
        // 订阅方的错误不影响主权
      }
    }
  }

  #post(m: Message): void {
    try {
      this.#channel?.postMessage(m);
    } catch {
      // 频道已关闭（页面进入往返缓存）：忽略
    }
  }

  #resume(): void {
    if (this.#disposed) return;
    this.#suspended = false;
    if (!this.#channel) {
      this.#channel = this.#createChannel(this.#channelName);
      this.#channel.onmessage = (e: MessageEvent) => {
        this.#onMessage(e.data);
      };
    }
    if (this.#visible()) this.#enqueue();
  }

  #suspend(): void {
    this.#suspended = true;
    this.#clearHideTimer();
    this.#waiting?.abort();
    this.#waiting = null;
    this.#releaseLock();
    if (this.#channel) {
      this.#channel.onmessage = null;
      this.#channel.close();
      this.#channel = null;
    }
  }

  #clearHideTimer(): void {
    if (this.#hideTimer !== null) clearTimeout(this.#hideTimer);
    this.#hideTimer = null;
  }

  #releaseLock(): void {
    const r = this.#release;
    this.#release = null;
    this.#setPrimary(false);
    r?.();
  }

  /** 进入锁队列（已持有或已在排队时不重复） */
  #enqueue(): void {
    const locks = this.#locks;
    if (!locks || this.#release || this.#waiting || this.#suspended || this.#disposed) return;
    const ac = new AbortController();
    this.#waiting = ac;
    locks
      .request(this.#lockName, { signal: ac.signal }, async () => {
        if (this.#waiting === ac) this.#waiting = null;
        if (this.#suspended || this.#disposed || ac.signal.aborted) return;
        // 有在途移交时稍等一拍：看看交接包是不是给别人的
        if (this.#now() - this.#lastRequestSeenAt < TRANSFER_OUT_TIMEOUT_MS + HANDOFF_TTL_MS) {
          await new Promise((res) => setTimeout(res, ACQUIRE_SETTLE_MS));
          if (this.#halted()) return;
        }
        const h = this.#handoff;
        if (h && h.to !== this.id && this.#now() - h.at < HANDOFF_TTL_MS) {
          // 交接包不是给我的：让出锁，排回队尾
          queueMicrotask(() => {
            this.#enqueue();
          });
          return;
        }
        if (this.#halted() || !this.#visible()) return;
        await new Promise<void>((resolve) => {
          this.#release = resolve;
          this.#setPrimary(true);
          if (h && h.to === this.id && this.#now() - h.at < HANDOFF_TTL_MS) this.#deliver(h.bundle);
        });
      })
      .catch(() => {
        // AbortError：隐藏或挂起时取消排队
        if (this.#waiting === ac) this.#waiting = null;
      });
  }

  #deliver(raw: RoamingHandoffBundle | null): void {
    this.#handoff = null;
    if (!raw) return;
    // 来自其他标签页的数据：逐字段重建，畸形的单只丢弃
    const slots = raw.slots.map(sanitizeSlot).filter((x): x is NonNullable<typeof x> => x !== null);
    if (slots.length === 0) return;
    const bundle: RoamingHandoffBundle = { emittedAt: raw.emittedAt, slots };
    for (const cb of [...this.#in]) {
      try {
        cb(bundle);
      } catch {
        // 订阅方的错误不影响主权
      }
    }
  }

  #onVisibility(): void {
    if (this.#suspended || this.#disposed) return;
    if (this.#visible()) {
      this.#clearHideTimer();
      this.#enqueue();
      return;
    }
    // 隐藏：不再排队；持有主权的在 1s 后释放
    this.#waiting?.abort();
    this.#waiting = null;
    if (this.#release && this.#hideTimer === null) {
      this.#hideTimer = setTimeout(() => {
        this.#hideTimer = null;
        if (!this.#visible()) this.#releaseLock();
      }, HIDE_RELEASE_MS);
    }
  }

  #onFocus(): void {
    if (this.#suspended || this.#disposed || !this.#visible()) return;
    if (!this.#primary) this.requestPrimary();
  }

  #onMessage(data: unknown): void {
    if (!isMessage(data) || data.from === this.id) return;
    if (data.type === 'handoff') {
      this.#handoff = { to: data.to, at: this.#now(), bundle: data.bundle };
      // 已经拿到锁（锁比消息先到）：现在交付
      if (data.to === this.id && this.#primary) this.#deliver(data.bundle);
      return;
    }
    this.#lastRequestSeenAt = this.#now();
    if (this.#primary && !this.#handingOff) void this.#handOff(data.from, data.centerX);
  }

  async #handOff(to: string, centerX: number): Promise<void> {
    this.#handingOff = true;
    const edge: 'left' | 'right' = centerX >= this.#centerX() ? 'right' : 'left';
    let bundle: RoamingHandoffBundle | null;
    try {
      const results = await Promise.race([
        Promise.all([...this.#out].map((cb) => cb(edge).catch(() => null))),
        new Promise<null[]>((res) => setTimeout(() => res([]), TRANSFER_OUT_TIMEOUT_MS)),
      ]);
      // 逐只重建：某只宠物给出的字段不合规只丢弃那一只，不连累同行的小队
      const slots = results.flatMap((b) => (b ? b.slots : [])).flatMap((x) => sanitizeSlot(x) ?? []);
      bundle = slots.length > 0 ? { emittedAt: Date.now(), slots } : null;
    } finally {
      this.#handingOff = false;
    }
    if (!this.#primary) return;
    this.#post({ type: 'handoff', from: this.id, to, bundle });
    this.#releaseLock();
    // 仍然可见：重新排队，等下一次轮到自己（崩溃自愈的候补）
    if (this.#visible()) this.#enqueue();
  }
}

/** PawgeRuntimeModules.createPresence 的网页实现：independent 返回 null */
export function createWebPresence(mode: 'roaming' | 'independent', opts: WebLocksPresenceOptions = {}): PresenceAdapter | null {
  return mode === 'roaming' ? new WebLocksPresenceAdapter(opts) : null;
}

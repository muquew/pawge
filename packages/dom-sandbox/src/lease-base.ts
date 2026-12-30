/**
 * 三类租约的共同骨架（蓝图 5.4、5.5）：生命周期、撤销通知、时限、宿主改动与离开视口的让位。
 */
import type { EffectLease, EntityId, Rect2D, RollbackReason } from '@pawge/contracts';
import { ANIMATION_ID_PREFIX } from './constants.js';
import { FORBIDDING_ATTRS } from './forbidden.js';

/** 控制器向租约提供的窄接口 */
export interface LeaseHost {
  readonly now: () => number;
  readonly view: Window & typeof globalThis;
  readonly proxyHost: HTMLElement;
  viewportArea(): number;
  /** 租约结束（无论原因）后通知控制器回收 */
  ended(lease: LeaseBase, reason: RollbackReason): void;
  /** 代理做不出来：记进诊断，租约自己收走 */
  fault(detail: string): void;
  /** 有租约需要逐帧检查时唤醒控制器的帧循环 */
  wake(): void;
}

export type LeaseKind = 'composite' | 'glyph' | 'region';

export abstract class LeaseBase implements EffectLease {
  readonly id: string;
  readonly targetId: EntityId;
  readonly slotId: string;
  readonly sessionId: number;
  readonly el: Element;
  abstract readonly tier: 'composite' | 'proxy';
  abstract readonly kind: LeaseKind;
  protected readonly host: LeaseHost;
  #active = true;
  #reason: RollbackReason | null = null;
  readonly #listeners = new Set<(reason: RollbackReason) => void>();
  #ttl: ReturnType<typeof setTimeout> | null = null;
  #mo: MutationObserver | null = null;
  #io: IntersectionObserver | null = null;

  protected constructor(init: { readonly id: string; readonly targetId: EntityId; readonly slotId: string; readonly sessionId: number; readonly el: Element; readonly host: LeaseHost }) {
    this.id = init.id;
    this.targetId = init.targetId;
    this.slotId = init.slotId;
    this.sessionId = init.sessionId;
    this.el = init.el;
    this.host = init.host;
  }

  /** 子类构造完成、效果已挂上后调用：开始时限计时与宿主观察 */
  protected arm(maxDurationMs: number): void {
    this.#ttl = setTimeout(() => this.revoke('ttl-expired'), maxDurationMs);
    const view = this.host.view;
    // 5.5 第 3 条：宿主一旦改动该元素（属性、子节点、字符数据）立即让位
    // （原物没碰的只看字换没换、有没有标成不许碰：鼠标经过换个 class 不算）
    this.#mo = new view.MutationObserver(() => this.changed());
    this.#mo.observe(this.el, { ...(this.intact ? { attributeFilter: FORBIDDING_ATTRS } : { attributes: true }), childList: true, characterData: true, subtree: true });
    // 5.5 第 5 条：元素离开视口
    if (typeof view.IntersectionObserver === 'function') {
      this.#io = new view.IntersectionObserver((entries) => {
        const last = entries[entries.length - 1];
        if (last && !last.isIntersecting) this.revoke(this.el.isConnected ? 'hidden' : 'host-mutation');
      });
      this.#io.observe(this.el);
    }
    this.host.wake();
  }

  get active(): boolean {
    return this.#active;
  }

  /** 撤销原因；仍有效时为 null */
  get reason(): RollbackReason | null {
    return this.#reason;
  }

  /** 原物一点没碰（放大镜照着看的）：滚动、点按不用让位，几何也不用冻结 */
  get intact(): boolean {
    return false;
  }

  protected animationId(part: string): string {
    return `${ANIMATION_ID_PREFIX}${this.id}:${part}`;
  }

  release(): void {
    this.revoke('completed');
  }

  /** 同步撤销：效果当帧复原，然后通知技能与控制器 */
  revoke(reason: RollbackReason): void {
    if (!this.#active) return;
    this.#active = false;
    this.#reason = reason;
    if (this.#ttl !== null) clearTimeout(this.#ttl);
    this.#ttl = null;
    this.#mo?.disconnect();
    this.#mo = null;
    this.#io?.disconnect();
    this.#io = null;
    try {
      this.teardown();
    } finally {
      this.host.ended(this, reason);
      for (const cb of [...this.#listeners]) {
        try {
          cb(reason);
        } catch {
          // 技能回调出错不影响复原；熔断由内核按槽位处理
        }
      }
      this.#listeners.clear();
    }
  }

  onRevoked(cb: (reason: RollbackReason) => void): () => void {
    if (!this.#active) {
      cb(this.#reason ?? 'completed');
      return () => undefined;
    }
    this.#listeners.add(cb);
    return () => this.#listeners.delete(cb);
  }

  /** 宿主上的实时几何（抢占判定用） */
  hostRect(): DOMRect {
    return this.el.getBoundingClientRect();
  }

  /** 每帧检查（仅在有租约时运行）；返回 false 表示已自行撤销 */
  frame(): boolean {
    if (!this.#active) return false;
    if (!this.el.isConnected) {
      this.revoke('host-mutation');
      return false;
    }
    return this.check();
  }

  /** 宿主改动了这个元素 */
  protected changed(): void {
    this.revoke('host-mutation');
  }

  /** 子类的逐帧检查（覆盖检测、隐字表是否仍在等） */
  protected check(): boolean {
    return true;
  }

  /** 子类复原：取消自己的动画、移除代理体与隐字引用；必须同步完成 */
  protected abstract teardown(): void;
}

export function toRect2D(r: DOMRectReadOnly): Rect2D {
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

/** 安全取消一个动画：先标记为自己取消，避免 oncancel 误判为宿主取消 */
export function cancelOwn(anim: Animation | null, flag: { self: boolean }): void {
  if (!anim) return;
  flag.self = true;
  anim.oncancel = null;
  anim.onfinish = null;
  anim.cancel();
}

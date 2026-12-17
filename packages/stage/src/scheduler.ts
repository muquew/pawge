import type { StageFrame } from '@pawge/contracts';
import { FRAME_RATE_TIERS } from '@pawge/vocab';

export type SlotTier = 'active' | 'idle' | 'sleep';
export type StageTier = SlotTier | 'hidden';

export interface FrameClock {
  requestFrame(cb: (nowMs: number) => void): number;
  cancelFrame(handle: number): void;
}

/** 到期判定的容差：显示器刷新抖动下不至于把 30fps 档跳成 20fps */
const JITTER_MS = 3;
const TIER_ORDER: Readonly<Record<SlotTier, number>> = { active: 3, idle: 2, sleep: 1 };

/**
 * 四级帧率调度器（蓝图 3.4、11.1，实施计划 G2）：整个舞台只跑一个 rAF，
 * 每拍按各槽位的档位判断谁到期，把到期槽位与各自真实间隔交给 onFrame；
 * 不可见（页面隐藏、setVisible(false)）或没有槽位时停掉 rAF，零占用。
 */
export class FrameScheduler {
  readonly #clock: FrameClock;
  readonly #onFrame: (frame: StageFrame) => void;
  readonly #everyFrame: (nowMs: number) => void;
  readonly #slots = new Map<string, { tier: SlotTier; last: number | null; next: number; parked: boolean }>();
  #handle: number | null = null;
  #running = true;
  #disposed = false;

  /**
   * @param everyFrame 每个 rAF 都会调用（手势计时、悬停检测），在 onFrame 之前
   */
  constructor(clock: FrameClock, onFrame: (frame: StageFrame) => void, everyFrame: (nowMs: number) => void = () => undefined) {
    this.#clock = clock;
    this.#onFrame = onFrame;
    this.#everyFrame = everyFrame;
  }

  /** 当前整体档位：取各槽位最高档；停止时为 hidden */
  get tier(): StageTier {
    if (!this.#running || !this.#anyActive()) return 'hidden';
    let best: SlotTier = 'sleep';
    for (const s of this.#slots.values()) if (!s.parked && TIER_ORDER[s.tier] > TIER_ORDER[best]) best = s.tier;
    return best;
  }

  get scheduled(): boolean {
    return this.#handle !== null;
  }

  addSlot(slotId: string, tier: SlotTier = 'active'): void {
    this.#slots.set(slotId, { tier, last: null, next: 0, parked: false });
    this.#ensure();
  }

  removeSlot(slotId: string): void {
    this.#slots.delete(slotId);
    if (!this.#anyActive()) this.#stop();
  }

  /** 停放：槽位不再到期；全部停放时停掉 rAF。取消停放后第一拍按一个档位间隔计 dt */
  setParked(slotId: string, parked: boolean): void {
    const s = this.#slots.get(slotId);
    if (!s || s.parked === parked) return;
    s.parked = parked;
    s.last = null;
    if (parked) {
      if (!this.#anyActive()) this.#stop();
    } else {
      this.#ensure();
    }
  }

  setTier(slotId: string, tier: SlotTier): void {
    const s = this.#slots.get(slotId);
    if (!s || s.tier === tier) return;
    s.tier = tier;
    // 同档的槽位锁相：两只睡着的宠物在同一拍更新，舞台每秒只醒 15 次而不是交错着醒 30 次
    const peer = this.#peerOf(s);
    if (peer) s.next = peer.next;
    // 升档立即生效：不必等完旧档位剩下的间隔
    else if (s.last !== null) s.next = Math.min(s.next, s.last + 1000 / FRAME_RATE_TIERS[tier]);
  }

  /** 同档、未停放、已在走拍的另一个槽位 */
  #peerOf(self: { tier: SlotTier }): { next: number } | null {
    for (const o of this.#slots.values()) if (o !== self && !o.parked && o.last !== null && o.tier === self.tier) return o;
    return null;
  }

  setRunning(running: boolean): void {
    if (running === this.#running) return;
    this.#running = running;
    if (running) {
      // 恢复后第一拍按一个档位间隔计 dt，绝不把隐藏期间的时长交给物理
      for (const s of this.#slots.values()) s.last = null;
      this.#ensure();
    } else {
      this.#stop();
    }
  }

  dispose(): void {
    this.#disposed = true;
    this.#stop();
    this.#slots.clear();
  }

  #anyActive(): boolean {
    for (const s of this.#slots.values()) if (!s.parked) return true;
    return false;
  }

  #ensure(): void {
    if (this.#disposed || !this.#running || !this.#anyActive() || this.#handle !== null) return;
    this.#handle = this.#clock.requestFrame((now) => {
      this.#tick(now);
    });
  }

  #stop(): void {
    if (this.#handle !== null) this.#clock.cancelFrame(this.#handle);
    this.#handle = null;
  }

  #tick(now: number): void {
    this.#handle = null;
    if (this.#disposed || !this.#running) return;
    this.#everyFrame(now);
    const due: Array<{ slotId: string; dt: number }> = [];
    for (const [slotId, s] of this.#slots) {
      if (s.parked) continue;
      const interval = 1000 / FRAME_RATE_TIERS[s.tier];
      if (s.last === null) {
        s.last = now;
        s.next = this.#peerOf(s)?.next ?? now + interval;
        due.push({ slotId, dt: interval / 1000 });
      } else if (now >= s.next - JITTER_MS) {
        due.push({ slotId, dt: (now - s.last) / 1000 });
        s.last = now;
        // 按目标时刻累加而不是从“现在”起算：高刷屏上平均帧率精确等于档位；落后太多时重新对齐
        s.next = now - s.next > interval ? now + interval : s.next + interval;
      }
    }
    // 先排下一拍：onFrame 抛错不应让舞台停摆（熔断由 core 负责）
    this.#ensure();
    if (due.length > 0) this.#onFrame({ nowMs: now, dueSlots: due });
  }
}

import type { Personality } from './personality.js';

/** 四维核心内驱，0–100（蓝图 8.4 第 1 条） */
export interface Drives {
  energy: number;
  mood: number;
  affinity: number;
  curiosity: number;
}

export const INITIAL_DRIVES: Readonly<Drives> = { energy: 78, mood: 68, affinity: 25, curiosity: 55 };

/** 当前活动对体力的影响分档 */
export type Activity = 'move' | 'still' | 'nap' | 'sleep';

export const MOOD_HALF_LIFE_SEC: number = 12 * 60;
export const OFFLINE_RECOVER_SEC: number = 20 * 60;
export const OFFLINE_ENERGY_FLOOR = 72;
export const AFFINITY_IDLE_DAYS = 7;
export const AFFINITY_DAILY_DECAY = 0.3;
export const AFFINITY_PEAK_FLOOR = 0.6;
export const DAY_MS = 86_400_000;

export function clamp100(v: number): number {
  return v < 0 ? 0 : v > 100 ? 100 : v;
}

/** 内驱随时间的微分演化（每帧调用） */
export function evolveDrives(d: Drives, dt: number, activity: Activity, c: number, p: Personality, still: boolean, routeChanged: boolean): void {
  switch (activity) {
    case 'move':
      d.energy -= 0.08 * (1.3 - 0.4 * c) * dt;
      break;
    case 'still':
      d.energy -= 0.015 * dt;
      break;
    case 'nap':
      d.energy += 0.09 * dt;
      break;
    case 'sleep':
      d.energy += 0.28 * dt;
      break;
  }
  d.energy = clamp100(d.energy);
  const baseline = 60 + 0.15 * d.affinity;
  d.mood = clamp100(d.mood + (baseline - d.mood) * (1 - Math.pow(2, -dt / MOOD_HALF_LIFE_SEC)));
  if (still || routeChanged) d.curiosity = clamp100(d.curiosity + 0.06 * (0.5 + p.curious) * dt);
}

/**
 * 内驱-物理耦合映射（蓝图 8.4 第 1 条）：
 * mood > 78 且 energy ≥ 45 → 眨眼快、物理链更硬更欢；mood < 38 或 energy < 35 → 眨眼慢、链更软更蔫。
 */
export function physicsCoupling(d: Readonly<Drives>): { readonly blink: 'fast' | 'normal' | 'slow'; readonly stiffness: number; readonly amplitude: number } {
  if (d.mood > 78 && d.energy >= 45) return { blink: 'fast', stiffness: 1.25, amplitude: 1.3 };
  if (d.mood < 38 || d.energy < 35) return { blink: 'slow', stiffness: 0.72, amplitude: 0.65 };
  return { blink: 'normal', stiffness: 1, amplitude: 1 };
}

export interface AffinityLedger {
  peak: number;
  /** 最近一次用户互动的时刻（world.clock 毫秒） */
  lastInteractionMs: number;
  /** 已结算到第几天（自 lastInteractionMs 起算的整天数） */
  decayedDays: number;
}

/** 连续 7 天零互动才每日 -0.3，且永久不低于历史峰值的 60% */
export function settleAffinity(d: Drives, ledger: AffinityLedger, nowMs: number): void {
  const idleDays = Math.floor((nowMs - ledger.lastInteractionMs) / DAY_MS);
  const due = Math.max(0, idleDays - AFFINITY_IDLE_DAYS + 1);
  if (due > ledger.decayedDays) {
    const floor = ledger.peak * AFFINITY_PEAK_FLOOR;
    if (d.affinity > floor) d.affinity = Math.max(floor, d.affinity - AFFINITY_DAILY_DECAY * (due - ledger.decayedDays));
    ledger.decayedDays = due;
  }
}

export function addAffinity(d: Drives, ledger: AffinityLedger, delta: number, nowMs: number): void {
  d.affinity = clamp100(d.affinity + delta);
  if (d.affinity > ledger.peak) ledger.peak = d.affinity;
  ledger.lastInteractionMs = nowMs;
  ledger.decayedDays = 0;
}

/**
 * 离线补算（蓝图 8.4 第 1 条）：心情按半衰期回到基线；离线 ≥ 20 分钟按熟睡速率补体力并至少回到 72；好感按天结算。
 */
export function catchUpOffline(d: Drives, ledger: AffinityLedger, offlineSec: number, nowMs: number): void {
  if (!(offlineSec > 0)) return;
  const baseline = 60 + 0.15 * d.affinity;
  d.mood = clamp100(d.mood + (baseline - d.mood) * (1 - Math.pow(2, -offlineSec / MOOD_HALF_LIFE_SEC)));
  if (offlineSec >= OFFLINE_RECOVER_SEC) d.energy = clamp100(Math.max(OFFLINE_ENERGY_FLOOR, d.energy + 0.28 * offlineSec));
  settleAffinity(d, ledger, nowMs);
}

/** 瞬时刺激池（蓝图 8.4 第 2 条），0–100，各自按半衰期指数衰减 */
export interface Stimuli {
  arousal: number;
  annoyance: number;
  warmth: number;
}

/** 半衰期（秒），落在蓝图规定的 12–25s 区间 */
export const STIMULI_HALF_LIFE: Readonly<Record<keyof Stimuli, number>> = { arousal: 12, annoyance: 25, warmth: 20 };

export function decayStimuli(s: Stimuli, dt: number): void {
  for (const k of ['arousal', 'annoyance', 'warmth'] as const) s[k] *= Math.pow(2, -dt / STIMULI_HALF_LIFE[k]);
}

export function bump(s: Stimuli, k: keyof Stimuli, delta: number): void {
  s[k] = Math.min(100, Math.max(0, s[k] + delta));
}

/**
 * 昼夜作息活力曲线 C(h) ∈ [0.35, 1.25]（蓝图 8.4 第 3 条），经 world.clock.localHour() 采样。
 * 模板用分段线性关键点描述（小时 → 活力），首尾在 24h 处闭合。
 */
export type ScheduleTemplate = 'day' | 'night' | 'balanced';
export type ScheduleCurve = (localHour: number) => number;

type Keys = ReadonlyArray<readonly [number, number]>;

const KEYS: Readonly<Record<ScheduleTemplate, Keys>> = {
  // 白天型：08–18h 活跃 1.15，22:30–07h 休眠 0.38
  day: [[0, 0.38], [7, 0.38], [8, 1.15], [18, 1.15], [22.5, 0.38], [24, 0.38]],
  // 夜猫型：20–04h 活跃，09–15h 休眠
  night: [[0, 1.15], [4, 1.15], [9, 0.38], [15, 0.38], [20, 1.15], [24, 1.15]],
  // 均衡型：白天平稳、深夜犯困但不至于沉睡
  balanced: [[0, 0.5], [6.5, 0.5], [9, 1.0], [21, 1.0], [24, 0.5]],
};

export const SCHEDULE_MIN = 0.35;
export const SCHEDULE_MAX = 1.25;

function sample(keys: Keys, hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (!a || !b) continue;
    if (h <= b[0]) {
      const u = b[0] === a[0] ? 0 : (h - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * u;
    }
  }
  return keys.at(-1)?.[1] ?? 1;
}

export function scheduleCurve(template: ScheduleTemplate | ScheduleCurve): ScheduleCurve {
  if (typeof template === 'function') return (h) => Math.min(SCHEDULE_MAX, Math.max(SCHEDULE_MIN, template(h)));
  const keys = KEYS[template];
  return (h) => Math.min(SCHEDULE_MAX, Math.max(SCHEDULE_MIN, sample(keys, h)));
}

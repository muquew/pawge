import { entityId, platform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { catchUpOffline, evolveDrives, ExploreMemory, INITIAL_DRIVES, NEUTRAL_PERSONALITY, parseMemory, physicsCoupling, scheduleCurve, settleAffinity, STIMULI_HALF_LIFE, decayStimuli, type Drives } from '../src/index.js';

const fresh = (): Drives => ({ ...INITIAL_DRIVES });

describe('四维内驱微分演化（蓝图 8.4 第 1 条）', () => {
  it('初值 78 / 68 / 25 / 55', () => {
    expect(INITIAL_DRIVES).toEqual({ energy: 78, mood: 68, affinity: 25, curiosity: 55 });
  });

  it('体力：移动 -0.08×(1.3-0.4C)、站坐 -0.015、小憩 +0.09、熟睡 +0.28（每秒）', () => {
    const cases = [
      ['move', 1.0, -0.08 * 0.9],
      ['move', 0.4, -0.08 * (1.3 - 0.16)],
      ['still', 1, -0.015],
      ['nap', 1, 0.09],
      ['sleep', 1, 0.28],
    ] as const;
    for (const [act, c, rate] of cases) {
      const d = { ...fresh(), energy: 50 };
      evolveDrives(d, 10, act, c, NEUTRAL_PERSONALITY, false, false);
      expect(d.energy).toBeCloseTo(50 + rate * 10, 9);
    }
  });

  it('心情按 12 分钟半衰期回归基线 60 + 0.15 × 好感', () => {
    const d = { ...fresh(), mood: 100, affinity: 40 };
    evolveDrives(d, 720, 'still', 1, NEUTRAL_PERSONALITY, false, false);
    const base = 60 + 0.15 * 40;
    expect(d.mood).toBeCloseTo(base + (100 - base) / 2, 6);
  });

  it('好奇心：静置时 +0.06 × (0.5 + curious) 每秒', () => {
    const d = fresh();
    evolveDrives(d, 10, 'still', 1, { ...NEUTRAL_PERSONALITY, curious: 0.9 }, true, false);
    expect(d.curiosity).toBeCloseTo(55 + 0.06 * 1.4 * 10, 9);
  });

  it('内驱-物理耦合映射', () => {
    expect(physicsCoupling({ energy: 50, mood: 80, affinity: 0, curiosity: 0 })).toEqual({ blink: 'fast', stiffness: 1.25, amplitude: 1.3 });
    expect(physicsCoupling({ energy: 30, mood: 80, affinity: 0, curiosity: 0 })).toEqual({ blink: 'slow', stiffness: 0.72, amplitude: 0.65 });
    expect(physicsCoupling({ energy: 60, mood: 37, affinity: 0, curiosity: 0 })).toEqual({ blink: 'slow', stiffness: 0.72, amplitude: 0.65 });
    expect(physicsCoupling({ energy: 60, mood: 60, affinity: 0, curiosity: 0 })).toEqual({ blink: 'normal', stiffness: 1, amplitude: 1 });
  });

  it('好感：连续 7 天零互动才每日 -0.3，且不低于历史峰值的 60%', () => {
    const day = 86_400_000;
    const d = { ...fresh(), affinity: 50 };
    const ledger = { peak: 50, lastInteractionMs: 0, decayedDays: 0 };
    settleAffinity(d, ledger, 6 * day);
    expect(d.affinity).toBe(50);
    settleAffinity(d, ledger, 7 * day);
    expect(d.affinity).toBeCloseTo(49.7, 9);
    settleAffinity(d, ledger, 10 * day);
    expect(d.affinity).toBeCloseTo(50 - 0.3 * 4, 9);
    settleAffinity(d, ledger, 400 * day);
    expect(d.affinity).toBeCloseTo(30, 9);
  });

  it('离线 ≥ 20 分钟：体力至少回到 72；不足 20 分钟只回归心情', () => {
    const a = { ...fresh(), energy: 10 };
    catchUpOffline(a, { peak: 25, lastInteractionMs: 0, decayedDays: 0 }, 19 * 60, 19 * 60_000);
    expect(a.energy).toBe(10);
    const b = { ...fresh(), energy: 10 };
    catchUpOffline(b, { peak: 25, lastInteractionMs: 0, decayedDays: 0 }, 20 * 60, 20 * 60_000);
    expect(b.energy).toBeGreaterThanOrEqual(72);
  });
});

describe('刺激池与作息', () => {
  it('刺激按各自半衰期（12 – 25s）衰减', () => {
    for (const k of ['arousal', 'annoyance', 'warmth'] as const) {
      expect(STIMULI_HALF_LIFE[k]).toBeGreaterThanOrEqual(12);
      expect(STIMULI_HALF_LIFE[k]).toBeLessThanOrEqual(25);
      const s = { arousal: 80, annoyance: 80, warmth: 80 };
      decayStimuli(s, STIMULI_HALF_LIFE[k]);
      expect(s[k]).toBeCloseTo(40, 6);
    }
  });

  it('三种作息模板：值域 [0.35, 1.25]；白天型 08–18h 1.15、22:30–07h 0.38', () => {
    for (const t of ['day', 'night', 'balanced'] as const) {
      const c = scheduleCurve(t);
      for (let h = 0; h < 24; h += 0.25) {
        expect(c(h)).toBeGreaterThanOrEqual(0.35);
        expect(c(h)).toBeLessThanOrEqual(1.25);
      }
    }
    const day = scheduleCurve('day');
    for (const h of [8, 12, 17.9]) expect(day(h)).toBeCloseTo(1.15, 9);
    for (const h of [22.5, 23, 3, 6.9]) expect(day(h)).toBeCloseTo(0.38, 9);
    const night = scheduleCurve('night');
    expect(night(1)).toBeGreaterThan(night(12));
  });
});

describe('滑动防往复记忆', () => {
  it('去重衰减：刚去过 0.02、上上次 0.14、其余 1 / (1 + visits × 1.8)；切路由清空', () => {
    const m = new ExploreMemory();
    m.sync(0);
    const a = platform('a', { x: 0, y: 0, width: 10, height: 10 });
    const b = platform('b', { x: 0, y: 0, width: 10, height: 10 }, { semantic: 'heading' });
    const c = platform('c', { x: 0, y: 0, width: 10, height: 10 });
    m.visit(a);
    m.visit(b);
    expect(m.repeatDecay(b.id)).toBe(0.02);
    expect(m.repeatDecay(a.id)).toBe(0.14);
    m.visit(c);
    expect(m.repeatDecay(a.id)).toBeCloseTo(1 / 2.8, 9);
    expect(m.repeatDecay(entityId('never'))).toBe(1);
    // a(text) → b(heading) → c(text)：再选 heading 属于乒乓
    expect(m.pingPongDecay('heading')).toBe(0.5);
    expect(m.pingPongDecay('code')).toBe(1);
    m.sync(1);
    expect(m.repeatDecay(c.id)).toBe(1);
  });

  it('长期记忆校验：畸形输入一律拒收，合法记忆往返不变', () => {
    expect(parseMemory(null)).toBeNull();
    expect(parseMemory({ v: 2 })).toBeNull();
    expect(parseMemory({ v: 1, drives: { energy: 500, mood: 1, affinity: 1, curiosity: 1 } })).toBeNull();
    const ok = { v: 1, drives: { energy: 1, mood: 2, affinity: 3, curiosity: 4 }, affinityPeak: 9, lastInteractionMs: 1, decayedDays: 0, lastSeenMs: 2, semanticCounts: { text: 3, bogus: 1 }, peers: { chameleon: 5, 'BAD id': 1 }, reunions: 0 };
    const parsed = parseMemory(ok);
    expect(parsed?.semanticCounts).toEqual({ text: 3 });
    expect(parsed?.peers).toEqual({ chameleon: 5 });
  });
});

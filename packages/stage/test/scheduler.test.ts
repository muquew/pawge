import type { StageFrame } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { FrameScheduler, type FrameClock } from '../src/scheduler.js';

function fakeClock() {
  let pending: { id: number; cb: (t: number) => void } | null = null;
  let next = 1;
  const clock: FrameClock = {
    requestFrame(cb) {
      pending = { id: next++, cb };
      return pending.id;
    },
    cancelFrame(id) {
      if (pending?.id === id) pending = null;
    },
  };
  return {
    clock,
    get scheduled() {
      return pending !== null;
    },
    /** 以给定刷新率跑若干毫秒 */
    run(hz: number, ms: number, start = 0): number {
      const step = 1000 / hz;
      let t = start;
      while (t < start + ms) {
        t += step;
        const p = pending;
        pending = null;
        p?.cb(t);
      }
      return t;
    },
  };
}

describe('FrameScheduler（蓝图 3.4、实施计划 G2）', () => {
  it('同档槽位锁相：两只先后入睡的宠物在同一拍更新，舞台每秒只醒 15 次', () => {
    const c = fakeClock();
    const frames: number[] = [];
    const due: string[] = [];
    const s = new FrameScheduler(c.clock, (f: StageFrame) => {
      frames.push(f.nowMs);
      due.push(...f.dueSlots.map((d) => d.slotId));
    });
    s.addSlot('a');
    s.addSlot('b');
    let t = c.run(60, 200);
    s.setTier('a', 'sleep');
    t = c.run(60, 50, t);
    s.setTier('b', 'sleep');
    t = c.run(60, 200, t);
    frames.length = 0;
    due.length = 0;
    c.run(60, 2000, t);
    // 两只都在每一拍到期：舞台帧数 ≈ 15fps × 2s，到期次数正好是两倍
    expect(frames.length).toBeGreaterThanOrEqual(29);
    expect(frames.length).toBeLessThanOrEqual(31);
    expect(due.length).toBe(frames.length * 2);
  });

  it('没有槽位时不跑 rAF', () => {
    const c = fakeClock();
    const s = new FrameScheduler(c.clock, () => undefined);
    expect(c.scheduled).toBe(false);
    s.addSlot('a');
    expect(c.scheduled).toBe(true);
    s.removeSlot('a');
    expect(c.scheduled).toBe(false);
  });

  it('停放（第 6.2 节非主权标签页）：停放槽位不到期，全部停放时停掉 rAF；取消停放后首拍 dt 取一个档位间隔', () => {
    const c = fakeClock();
    const due: Array<{ slotId: string; dt: number }> = [];
    const s = new FrameScheduler(c.clock, (f: StageFrame) => due.push(...f.dueSlots));
    s.addSlot('a');
    s.addSlot('b');
    s.setParked('a', true);
    let t = c.run(60, 100);
    expect(new Set(due.map((d) => d.slotId))).toEqual(new Set(['b']));
    s.setParked('b', true);
    expect(c.scheduled).toBe(false);
    expect(s.tier).toBe('hidden');
    due.length = 0;
    s.setParked('a', false);
    expect(c.scheduled).toBe(true);
    t = c.run(60, 20, t + 5000);
    expect(due[0]).toMatchObject({ slotId: 'a' });
    expect(due[0]?.dt).toBeCloseTo(1 / 60, 3);
    expect(due.every((d) => d.slotId === 'a')).toBe(true);
    s.removeSlot('a');
    expect(c.scheduled).toBe(false);
    expect(t).toBeGreaterThan(0);
  });

  for (const hz of [60, 120, 144]) {
    it(`${String(hz)}Hz 显示器上 active/idle/sleep 分别约 60/30/15 次每秒`, () => {
      const c = fakeClock();
      const counts = new Map<string, number>();
      const dts = new Map<string, number[]>();
      const s = new FrameScheduler(c.clock, (f: StageFrame) => {
        for (const d of f.dueSlots) {
          counts.set(d.slotId, (counts.get(d.slotId) ?? 0) + 1);
          dts.set(d.slotId, [...(dts.get(d.slotId) ?? []), d.dt]);
        }
      });
      s.addSlot('a', 'active');
      s.addSlot('i', 'idle');
      s.addSlot('s', 'sleep');
      c.run(hz, 1000);
      const near = (v: number | undefined, target: number): void => {
        expect(v).toBeGreaterThanOrEqual(target * 0.8);
        expect(v).toBeLessThanOrEqual(target * 1.1 + 1);
      };
      near(counts.get('a'), hz >= 60 ? 60 : hz);
      near(counts.get('i'), 30);
      near(counts.get('s'), 15);
      // dt 之和约等于真实流逝时间
      const sum = (dts.get('s') ?? []).reduce((x, y) => x + y, 0);
      expect(sum).toBeGreaterThan(0.85);
      expect(sum).toBeLessThan(1.1);
      expect(s.tier).toBe('active');
    });
  }

  it('整体档位取最高档；停止时为 hidden 且 0 rAF', () => {
    const c = fakeClock();
    const s = new FrameScheduler(c.clock, () => undefined);
    s.addSlot('a', 'sleep');
    s.addSlot('b', 'idle');
    expect(s.tier).toBe('idle');
    s.setRunning(false);
    expect(s.tier).toBe('hidden');
    expect(c.scheduled).toBe(false);
  });

  it('恢复后第一拍的 dt 是一个档位间隔，而不是隐藏期间的时长', () => {
    const c = fakeClock();
    const frames: StageFrame[] = [];
    const s = new FrameScheduler(c.clock, (f) => frames.push(f));
    s.addSlot('a', 'active');
    let t = c.run(60, 100);
    s.setRunning(false);
    t += 60_000;
    s.setRunning(true);
    frames.length = 0;
    c.run(60, 20, t);
    expect(frames[0]?.dueSlots[0]?.dt).toBeCloseTo(1 / 60, 5);
  });

  it('onFrame 抛错不会让调度停摆', () => {
    const c = fakeClock();
    let n = 0;
    const s = new FrameScheduler(c.clock, () => {
      n++;
      throw new Error('boom');
    });
    s.addSlot('a');
    expect(() => c.run(60, 20)).toThrow();
    expect(c.scheduled).toBe(true);
    expect(n).toBe(1);
  });

  it('everyFrame 每个 rAF 都调用，在 onFrame 之前', () => {
    const c = fakeClock();
    const order: string[] = [];
    const s = new FrameScheduler(c.clock, () => order.push('frame'), () => order.push('every'));
    s.addSlot('a', 'sleep');
    c.run(60, 1000 / 60 * 2);
    expect(order.slice(0, 3)).toEqual(['every', 'frame', 'every']);
  });
});

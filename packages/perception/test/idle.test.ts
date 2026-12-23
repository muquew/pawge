import { describe, expect, it } from 'vitest';
import { SCAN_BUDGET_MS, SCAN_FRAME_BUDGET_MS } from '../src/constants.js';
import { IdleRunner } from '../src/idle.js';

/** 没有 requestIdleCallback 的引擎（蓝图 11.5：旧版 Safari）：以 rAF 之后的 setTimeout(0) 模拟，每片排得比 8ms 预算再短一点 */
describe('IdleRunner 回退', () => {
  it('不支持 requestIdleCallback：下一帧之后的 setTimeout(0) 执行，截止时间为扫描预算；暂停与销毁取消待执行的片', async () => {
    const calls: string[] = [];
    const fake = {
      requestAnimationFrame: (cb: FrameRequestCallback) => {
        calls.push('raf');
        return window.requestAnimationFrame(cb);
      },
      cancelAnimationFrame: (id: number) => {
        calls.push('cancelRaf');
        window.cancelAnimationFrame(id);
      },
      setTimeout: (cb: () => void, ms: number) => {
        calls.push(`timeout:${String(ms)}`);
        return window.setTimeout(cb, ms);
      },
      clearTimeout: (id: number) => {
        window.clearTimeout(id);
      },
    } as unknown as Window;
    let t = 1000;
    const deadlines: number[] = [];
    let remaining = 2;
    const runner = new IdleRunner(fake, () => t, (deadline) => {
      deadlines.push(deadline - t);
      t += 1;
      return --remaining > 0;
    });
    runner.schedule();
    await new Promise((r) => setTimeout(r, 120));
    expect(calls.slice(0, 2)).toEqual(['raf', 'timeout:0']);
    expect(deadlines).toEqual([SCAN_FRAME_BUDGET_MS, SCAN_FRAME_BUDGET_MS]);
    expect(SCAN_FRAME_BUDGET_MS).toBeLessThan(SCAN_BUDGET_MS);
    expect(runner.scheduled).toBe(false);

    runner.schedule();
    runner.pause();
    expect(calls.at(-1)).toBe('cancelRaf');
    expect(runner.scheduled).toBe(false);
    runner.resume();
    runner.dispose();
    runner.schedule();
    expect(runner.scheduled).toBe(false);
  });

  it('每一片排多少毫秒可以由外面定：刚滚过页面时多排一点', async () => {
    const fake = {
      requestAnimationFrame: (cb: FrameRequestCallback) => window.requestAnimationFrame(cb),
      cancelAnimationFrame: (id: number) => {
        window.cancelAnimationFrame(id);
      },
      setTimeout: (cb: () => void, ms: number) => window.setTimeout(cb, ms),
      clearTimeout: (id: number) => {
        window.clearTimeout(id);
      },
    } as unknown as Window;
    const budgets = [7, 5];
    const got: number[] = [];
    const runner = new IdleRunner(fake, () => 0, (deadline) => {
      got.push(deadline);
      return got.length < 2;
    }, () => budgets[got.length] ?? 0);
    runner.schedule();
    await new Promise((r) => setTimeout(r, 120));
    runner.dispose();
    expect(got).toEqual([7, 5]);
  });

  it('有 requestIdleCallback 但浏览器一直没空（手指刚滑过页面）：很快就不等了，这一片按一帧的份量排，不是只给零头', () => {
    const asked: Array<{ readonly cb: IdleRequestCallback; readonly timeout: number }> = [];
    const fake = {
      requestIdleCallback: (cb: IdleRequestCallback, o: IdleRequestOptions) => asked.push({ cb, timeout: o.timeout ?? Infinity }),
      cancelIdleCallback: () => undefined,
    } as unknown as Window;
    const got: number[] = [];
    let wait = 50;
    const runner = new IdleRunner(fake, () => 0, (deadline) => {
      got.push(deadline);
      return true;
    }, () => 7, () => wait);
    runner.schedule();
    expect(asked[0]?.timeout).toBe(50);
    wait = 100;
    asked[0]?.cb({ didTimeout: true, timeRemaining: () => 0 });
    expect(got).toEqual([7]);
    expect(asked[1]?.timeout).toBe(100);
    asked[1]?.cb({ didTimeout: false, timeRemaining: () => 3 });
    asked[2]?.cb({ didTimeout: false, timeRemaining: () => 40 });
    expect(got).toEqual([7, 3, SCAN_BUDGET_MS]);
    runner.dispose();
    expect(new IdleRunner(fake, () => 0, () => false).scheduled).toBe(false);
  });
});

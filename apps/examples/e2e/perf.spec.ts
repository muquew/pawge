import { expect, test, type Page } from '@playwright/test';

/**
 * 性能基线（蓝图 11.1，实施计划 P5.5）：在最朴素的站长页（ESM 接入、两只官方宠物）上量。
 * - 隐藏页面：0 rAF、0 计时器回调、0 空闲回调（“后台 0 占用”），诊断报 hidden；回到前台后照常发帧。
 * - 帧率分档：活跃期不超过 60fps，暂停（睡眠档）不超过 15fps，恢复后回到活跃档。
 * - 每帧脚本开销（Chromium，CDP Performance 指标）：两只宠物同屏时记录基线并设上限。
 *
 * 计数靠页面脚本运行前装好的包装：rAF / setTimeout / setInterval / requestIdleCallback 的回调每执行一次计一次。
 * 示例页自身没有任何计时器，所以计数全部来自 Pawge。
 */

interface Ticks {
  raf: number;
  timeout: number;
  interval: number;
  idle: number;
}

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const ticks = { raf: 0, timeout: 0, interval: 0, idle: 0 };
    (window as unknown as { __ticks: typeof ticks }).__ticks = ticks;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) =>
      raf((t) => {
        ticks.raf++;
        cb(t);
      });
    const st = window.setTimeout.bind(window);
    window.setTimeout = ((cb: TimerHandler, ms?: number, ...args: unknown[]) =>
      st(
        (...a: unknown[]) => {
          ticks.timeout++;
          if (typeof cb === 'function') (cb as (...x: unknown[]) => void)(...a);
        },
        ms,
        ...args,
      )) as typeof window.setTimeout;
    const si = window.setInterval.bind(window);
    window.setInterval = ((cb: TimerHandler, ms?: number, ...args: unknown[]) =>
      si(
        (...a: unknown[]) => {
          ticks.interval++;
          if (typeof cb === 'function') (cb as (...x: unknown[]) => void)(...a);
        },
        ms,
        ...args,
      )) as typeof window.setInterval;
    if ('requestIdleCallback' in window) {
      const ric = window.requestIdleCallback.bind(window);
      window.requestIdleCallback = (cb, opts) =>
        ric((d) => {
          ticks.idle++;
          cb(d);
        }, opts);
    }
  });
  await page.goto('/esm.html');
  await page.waitForFunction(() => window.__example?.instance()?.getStatus().slots.filter((s) => s.healthy).length === 2);
  return errors;
}

const ticks = (page: Page): Promise<Ticks> => page.evaluate(() => ({ ...(window as unknown as { __ticks: Ticks }).__ticks }));
const resetTicks = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const t = (window as unknown as { __ticks: Ticks }).__ticks;
    t.raf = 0;
    t.timeout = 0;
    t.interval = 0;
    t.idle = 0;
  });
const diag = (page: Page): Promise<{ tier: string; fps: number }> =>
  page.evaluate(() => {
    const d = window.__example?.instance()?.getDiagnostics();
    return { tier: d?.fpsTier ?? '', fps: d?.measuredFps ?? 0 };
  });

/** 把页面切到后台 / 前台：改写 visibilityState 并派发 visibilitychange（与切标签页时浏览器的行为一致） */
const setHidden = (page: Page, hidden: boolean): Promise<void> =>
  page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

test.describe('性能基线（蓝图 11.1）', () => {
  test('隐藏页面：0 rAF、0 计时器、0 空闲回调；回到前台后照常发帧', async ({ page }) => {
    const errors = await open(page);
    await page.waitForTimeout(1500);
    await resetTicks(page);
    await page.waitForTimeout(1000);
    const visible = await ticks(page);
    expect(visible.raf, '前台时应在发帧').toBeGreaterThan(10);

    await setHidden(page, true);
    // 隐藏后的收尾（主权释放、落盘、最后一帧）给 1.5s
    await page.waitForTimeout(1500);
    await resetTicks(page);
    await page.waitForTimeout(3000);
    const hidden = await ticks(page);
    test.info().annotations.push({ type: 'hidden-ticks', description: JSON.stringify(hidden) });
    expect(hidden).toEqual({ raf: 0, timeout: 0, interval: 0, idle: 0 });
    expect((await diag(page)).tier).toBe('hidden');

    await setHidden(page, false);
    await page.waitForTimeout(1500);
    expect((await ticks(page)).raf, '回到前台后恢复发帧').toBeGreaterThan(10);
    expect((await diag(page)).tier).not.toBe('hidden');
    const slots = await page.evaluate(() => window.__example?.instance()?.getStatus().slots.map((s) => s.healthy) ?? []);
    expect(slots).toEqual([true, true]);
    expect(errors).toEqual([]);
  });

  test('帧率分档：活跃期 ≤ 60fps，暂停（睡眠档）≤ 15fps，恢复后回到活跃档', async ({ page }) => {
    // 宠物有昼夜作息：深夜跑这条时两只可能一上来就睡着（睡眠档），“活跃期”无从测起。把本地时间钉在下午，
    // 只钉 Date，计时器与 rAF 照常走
    await page.clock.setFixedTime(new Date('2026-06-20T14:00:00'));
    const errors = await open(page);
    await page.waitForTimeout(2000);
    const active = await diag(page);
    expect(['active', 'idle']).toContain(active.tier);
    expect(active.fps).toBeGreaterThan(0);
    expect(active.fps).toBeLessThanOrEqual(66);

    await page.evaluate(() => {
      window.__example?.instance()?.pause();
    });
    // 实测帧率是滑动窗口平均：切档后等窗口滑过去
    await expect.poll(async () => (await diag(page)).tier).toBe('sleep');
    await expect.poll(async () => (await diag(page)).fps, { timeout: 8000 }).toBeLessThanOrEqual(15 * 1.25);
    const sleeping = await diag(page);

    await page.evaluate(() => {
      window.__example?.instance()?.resume();
    });
    await page.waitForTimeout(2000);
    const back = await diag(page);
    expect(['active', 'idle']).toContain(back.tier);
    test.info().annotations.push({ type: 'fps', description: JSON.stringify({ active, sleeping, back }) });
    expect(errors).toEqual([]);
  });

  test('每帧脚本开销（Chromium）：两只宠物同屏，平均每帧脚本时间记入基线且 ≤ 4ms', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '依赖 CDP Performance 指标');
    const errors = await open(page);
    await page.waitForTimeout(2000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const read = async (): Promise<Record<string, number>> => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    await resetTicks(page);
    const a = await read();
    await page.waitForTimeout(5000);
    const b = await read();
    const frames = (await ticks(page)).raf;
    const scriptMs = ((b['ScriptDuration'] ?? 0) - (a['ScriptDuration'] ?? 0)) * 1000;
    const layoutMs = ((b['LayoutDuration'] ?? 0) - (a['LayoutDuration'] ?? 0)) * 1000;
    const perFrame = scriptMs / Math.max(1, frames);
    test.info().annotations.push({ type: 'frame-cost', description: `${String(frames)} frames in 5s, script ${scriptMs.toFixed(0)}ms (${perFrame.toFixed(2)}ms/frame), layout ${layoutMs.toFixed(0)}ms` });
    expect(frames).toBeGreaterThan(100);
    expect(perFrame).toBeLessThanOrEqual(4);
    expect(errors).toEqual([]);
  });
});

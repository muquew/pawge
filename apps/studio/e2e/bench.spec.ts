import { expect, test, type Page } from '@playwright/test';

/**
 * 多宠、漫游与刷新率模拟台（蓝图 9.2 第 2 条、实施计划 P3.8）：帧率上限、24 小时时间、visualViewport 缩放模拟、
 * 离线步长一致性对比与多只正式 kit 版宠物同屏。
 */

async function open(page: Page, query = ''): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __hostErrors: string[] };
    w.__hostErrors = [];
    window.addEventListener('error', (e) => w.__hostErrors.push(`error:${e.message}`));
    window.addEventListener('unhandledrejection', (e) => w.__hostErrors.push(`rejection:${String(e.reason)}`));
  });
  await page.goto(`/${query}`);
  await page.waitForFunction(() => window.__pawgeStudio !== undefined);
  await page.evaluate(() => window.__pawgeStudio?.ready);
}

/** “换个环境”一段默认收起：用到里面的控件前先展开 */
async function openSimBench(page: Page): Promise<void> {
  const fold = page.locator('.studio-panel .sim-bench button.sp-fold');
  if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.click();
}

function hostErrors(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __hostErrors: string[] }).__hostErrors);
}

test.describe('Studio 多宠与模拟台（P3.8）', () => {
  test('步长一致性对比：15 / 30 / 60fps 与 144fps 在共同时刻的轨迹偏差 < 0.5px；面板画出结果', async ({ page }) => {
    await open(page, '?pets=0');
    const dev = await page.evaluate(() => {
      const s = window.__pawgeStudio;
      if (!s) throw new Error('studio missing');
      return [s.fpsCompare('throw').maxDeviationPx, s.fpsCompare('climb').maxDeviationPx];
    });
    for (const d of dev) for (const fps of [15, 30, 60] as const) expect(d[fps]).toBeLessThan(0.5);
    await openSimBench(page);
    await page.locator('#studio-compare-run').click();
    await expect(page.locator('#studio-compare-result li')).toHaveCount(4);
  });

  // 量的是真实帧率：和耐久、全技能矩阵同时跑，CPU 被抢走，30 帧只剩 21。等别的用例跑完单独量（@timing，见 playwright.config.mjs）
  test('帧率上限：舞台按 15 / 30fps 发帧', { tag: '@timing' }, async ({ page }) => {
    await open(page, '?pets=1');
    const measured = (): Promise<number> => page.evaluate(() => window.__pawgeStudio?.pawge.getDiagnostics().measuredFps ?? 0);
    await page.waitForTimeout(1500);
    // 上限不可能高于原生刷新：无 GPU 的 CI 上 WebKit 无头模式原生帧率可能远低于 60
    const native = await measured();
    expect(native).toBeGreaterThan(0);
    await openSimBench(page);
    for (const cap of [15, 30]) {
      await page.locator('#studio-fps').selectOption(String(cap));
      await page.waitForTimeout(1500);
      const fps = await measured();
      expect(fps).toBeGreaterThan(Math.min(cap, native) * 0.7);
      expect(fps).toBeLessThan(cap * 1.25);
    }
    await page.locator('#studio-fps').selectOption('native');
    expect(await hostErrors(page)).toEqual([]);
  });

  test('24 小时时间滑块：心智层的作息系数随本地时刻变化', async ({ page }) => {
    await open(page, '?pets=1&kind=kit');
    const factorAt = async (hour: number): Promise<number> => {
      await page.evaluate((h) => {
        const s = window.__pawgeStudio;
        if (s) s.sim.hour.hour = h;
      }, hour);
      await page.waitForTimeout(800);
      return page.evaluate(() => {
        const pet = window.__pawgeStudio?.pets.get('slot-1');
        return pet?.getInspectState?.().scheduleFactor ?? Number.NaN;
      });
    };
    const noon = await factorAt(14);
    const night = await factorAt(3);
    expect(Number.isFinite(noon) && Number.isFinite(night)).toBe(true);
    expect(night).not.toBeCloseTo(noon, 2);
  });

  test('visualViewport 缩放模拟：舞台读到 pinchScale 与缩小的可见区，关闭后恢复', async ({ page }) => {
    await open(page, '?pets=1');
    const read = (): Promise<{ scale: number; w: number; layout: number }> =>
      page.evaluate(() => {
        const vp = window.__pawgeStudio?.stage()?.viewport;
        return { scale: vp?.pinchScale ?? 0, w: vp?.visible.width ?? 0, layout: vp?.width ?? 0 };
      });
    await openSimBench(page);
    await page.locator('#studio-pinch').fill('2');
    await expect.poll(async () => (await read()).scale).toBe(2);
    const zoomed = await read();
    expect(zoomed.w).toBeCloseTo(zoomed.layout / 2, 0);
    await page.locator('#studio-pinch').fill('1');
    await expect.poll(async () => (await read()).scale).toBe(1);
    expect(await hostErrors(page)).toEqual([]);
  });

  test('多宠：4 只正式 kit 版同屏 5s，全部健康，宿主零报错', async ({ page }) => {
    await open(page, '?pets=4&kind=kit');
    await page.waitForTimeout(5000);
    const slots = await page.evaluate(() => window.__pawgeStudio?.pawge.getStatus().slots.map((s) => s.healthy) ?? []);
    expect(slots).toEqual([true, true, true, true]);
    expect(await hostErrors(page)).toEqual([]);
  });
});

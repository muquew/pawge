import { expect, test, type Page } from '@playwright/test';

/**
 * 美术与后端对比台（蓝图 9.2 第 3 条、实施计划 P3.8 验收）：四种 2D 后端并排展示 dummy-box 化身；
 * 全部姿态与全部表情矩阵都能画出来；页面在严苛 CSP 下零报错。
 */

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  await page.goto('/art.html');
  await page.waitForFunction(() => window.__pawgeArt !== undefined);
  return errors;
}

function report(page: Page): Promise<Array<{ key: string; backend: string; size: number; painted: boolean }>> {
  return page.evaluate(() => window.__pawgeArt?.engine.report() ?? []);
}

test.describe('Studio 美术与后端对比台（P3.8）', () => {
  test('验收：四种 2D 后端并排展示 dummy-box（80 / 120px × 亮暗背景），每格都画出了躯体', async ({ page }) => {
    const errors = await open(page);
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('cmp:')).length).toBe(16);
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('cmp:') && !c.painted).map((c) => c.key), { timeout: 5000 }).toEqual([]);
    expect(new Set((await report(page)).map((c) => c.backend))).toEqual(new Set(['vector', 'rig', 'pixel', 'atlas']));
    // 换姿态、加 240px、开剪影仍然全部画出
    await page.locator('#art-pose').selectOption('wave');
    await page.getByLabel('240px').check();
    await page.locator('#art-silhouette').check();
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('cmp:')).length).toBe(24);
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('cmp:') && !c.painted).length, { timeout: 5000 }).toBe(0);
    await page.locator('#art-compare').screenshot({ path: test.info().outputPath('compare.png') });
    expect(errors).toEqual([]);
  });

  test('单一后端矩阵：全部姿态、全部表情都能画出', async ({ page }) => {
    const errors = await open(page);
    for (const backend of ['rig', 'pixel']) {
      await page.locator('#art-mode').selectOption('poses');
      await page.locator('#art-backend').selectOption(backend);
      await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('mx:poses') && c.backend === backend && c.painted).length, { timeout: 8000 }).toBe(35);
    }
    await page.locator('#art-mode').selectOption('expressions');
    await expect.poll(async () => (await report(page)).filter((c) => c.key.startsWith('mx:expressions') && c.painted).length, { timeout: 8000 }).toBe(12);
    expect(errors).toEqual([]);
  });
});

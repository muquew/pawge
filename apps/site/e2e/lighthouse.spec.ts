import { chromium, expect, test } from '@playwright/test';
import lighthouse from 'lighthouse';

/** Lighthouse 无障碍分数 ≥ 95（实施计划 P5.3）：用 Playwright 自带的 Chromium 开调试端口，Lighthouse 经 CDP 连上去跑 */

const PORT = 9333;
const PAGES = ['/zh/', '/en/', '/zh/pets/bookmark/', '/en/pets/chameleon/', '/zh/docs/start/', '/en/docs/reference/', '/zh/extension/', '/en/privacy/', '/zh/playground/', '/en/changelog/'];

test('Lighthouse 无障碍 ≥ 95', async ({ browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Lighthouse 只支持 Chromium');
  test.setTimeout(300_000);
  const browser = await chromium.launch({ args: [`--remote-debugging-port=${String(PORT)}`] });
  const scores: Record<string, number> = {};
  try {
    for (const path of PAGES) {
      const result = await lighthouse(`${baseURL ?? ''}${path}`, { port: PORT, onlyCategories: ['accessibility'], output: 'json', logLevel: 'error', formFactor: 'desktop', screenEmulation: { disabled: true } });
      scores[path] = Math.round((result?.lhr.categories['accessibility']?.score ?? 0) * 100);
    }
  } finally {
    await browser.close();
  }
  test.info().annotations.push({ type: 'lighthouse-a11y', description: JSON.stringify(scores) });
  for (const [path, score] of Object.entries(scores)) expect(score, path).toBeGreaterThanOrEqual(95);
});

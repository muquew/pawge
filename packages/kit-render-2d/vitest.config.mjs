// @ts-check
import { playwright } from '@vitest/browser-playwright';
import { defineProject } from 'vitest/config';

/** 合成与拾取要在真实画布上做像素采样：Vitest Browser Mode（本地用 PAWGE_E2E_BROWSERS 限定引擎，CI 跑三引擎） */
const browsers = (process.env['PAWGE_E2E_BROWSERS'] ?? 'chromium,firefox,webkit').split(',');

export default defineProject({
  resolve: { conditions: ['@pawge/source'] },
  test: {
    name: 'kit-render-2d',
    include: ['test/**/*.test.ts'],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: browsers.map((browser) => ({ browser })),
      screenshotFailures: false,
    },
  },
});

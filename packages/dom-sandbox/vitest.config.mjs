// @ts-check
import { playwright } from '@vitest/browser-playwright';
import { defineProject } from 'vitest/config';

/** 沙箱依赖 WAAPI、Custom Highlight 与真实布局：Vitest Browser Mode（本地用 PAWGE_E2E_BROWSERS 限定引擎，CI 跑三引擎） */
const browsers = (process.env['PAWGE_E2E_BROWSERS'] ?? 'chromium,firefox,webkit').split(',');

export default defineProject({
  resolve: { conditions: ['@pawge/source'] },
  test: {
    name: 'dom-sandbox',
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

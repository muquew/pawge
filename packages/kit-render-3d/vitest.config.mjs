// @ts-check
import { playwright } from '@vitest/browser-playwright';
import { defineProject } from 'vitest/config';
import { SOFTWARE_WEBGL_PREFS, ensureVirtualDisplay } from '../../tools/testing/virtual-display.mjs';

/** WebGL2 渲染、上下文丢失恢复与射线拾取要在真实浏览器中验证：Vitest Browser Mode（本地用 PAWGE_E2E_BROWSERS 限定引擎，CI 跑三引擎） */
const browsers = (process.env['PAWGE_E2E_BROWSERS'] ?? 'chromium,firefox,webkit').split(',');

const headedFirefox = ensureVirtualDisplay(browsers);

export default defineProject({
  resolve: { conditions: ['@pawge/source'] },
  test: {
    name: 'kit-render-3d',
    include: ['test/**/*.test.ts'],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({ launchOptions: { firefoxUserPrefs: SOFTWARE_WEBGL_PREFS } }),
      instances: browsers.map((browser) => (browser === 'firefox' && headedFirefox ? { browser, headless: false } : { browser })),
      screenshotFailures: false,
    },
  },
});

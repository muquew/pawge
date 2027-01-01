// @ts-check
import { defineConfig, devices } from '@playwright/test';
import { SOFTWARE_WEBGL_PREFS, ensureVirtualDisplay } from '../../tools/testing/virtual-display.mjs';

/** 本地只装了部分浏览器时可用 PAWGE_E2E_BROWSERS=chromium 限定；CI 跑全部三引擎 */
const wanted = (process.env['PAWGE_E2E_BROWSERS'] ?? 'chromium,firefox,webkit').split(',');
/** 三维宠物要 WebGL2，无头 Firefox 没有：这几条单独一组，在虚拟显示里跑 */
const webgl = '**/sheepdog.spec.ts';
const all = [
  { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  { name: 'firefox', testIgnore: webgl, use: { ...devices['Desktop Firefox'] } },
  { name: 'firefox-webgl', testMatch: webgl, use: { ...devices['Desktop Firefox'], headless: !ensureVirtualDisplay(wanted), launchOptions: { firefoxUserPrefs: SOFTWARE_WEBGL_PREFS } } },
  { name: 'webkit', use: { ...devices['Desktop Safari'] } },
];

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  reporter: process.env['CI'] ? 'list' : 'line',
  use: { trace: 'off', baseURL: 'http://127.0.0.1:4175', viewport: { width: 1280, height: 800 }, locale: 'zh-CN' },
  projects: all.filter((p) => wanted.includes(p.name.replace('-webgl', ''))),
  webServer: [{ command: 'pnpm exec vite preview --port 4175 --strictPort --host 127.0.0.1', url: 'http://127.0.0.1:4175/', reuseExistingServer: !process.env['CI'] }],
});

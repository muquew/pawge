// @ts-check
import { defineConfig } from '@playwright/test';

/**
 * 扩展端到端（实施计划 P5.2）：只有 Chromium 能由 Playwright 加载扩展，因此不按 PAWGE_E2E_BROWSERS 分引擎；
 * Firefox 由 web-ext lint 冒烟（见 package.json 的 e2e 脚本），Safari 产出包装工程。
 * 测试页由 e2e/server.mjs 在同一端口经 127.0.0.1 与 localhost 两个主机名提供（不同源，模拟跨站）。
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  reporter: process.env['CI'] ? 'list' : 'line',
  use: { trace: 'off' },
  projects: [{ name: 'chromium-extension' }],
  webServer: [{ command: 'node e2e/server.mjs 4180', url: 'http://127.0.0.1:4180/page.html', reuseExistingServer: !process.env['CI'] }],
});

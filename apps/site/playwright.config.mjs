// @ts-check
import { defineConfig, devices } from '@playwright/test';

/** 本地只装了部分浏览器时可用 PAWGE_E2E_BROWSERS=chromium 限定；CI 跑全部三引擎（axe 与 Lighthouse 只在 Chromium 跑） */
const wanted = (process.env['PAWGE_E2E_BROWSERS'] ?? 'chromium,firefox,webkit').split(',');
const all = [
  { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  { name: 'webkit', use: { ...devices['Desktop Safari'] } },
];

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  timeout: 60_000,
  // CI 用 line：失败详情随失败当场打印，不必等整轮跑完
  reporter: 'line',
  use: { trace: 'off', baseURL: 'http://127.0.0.1:4185', viewport: { width: 1280, height: 800 }, locale: 'zh-CN' },
  projects: all.filter((p) => wanted.includes(p.name)),
  // 端口避开 Fetch 规范的“坏端口”表（如 4190 ManageSieve）：Firefox / WebKit 会直接拦下，Chromium 却放行
  webServer: [{ command: 'node e2e/server.mjs 4185', url: 'http://127.0.0.1:4185/zh/', reuseExistingServer: !process.env['CI'] }],
});

// @ts-check
import { defineConfig, devices } from '@playwright/test';

/** 本地只装了部分浏览器时可用 PAWGE_E2E_BROWSERS=chromium 限定；CI 跑全部三引擎（蓝图 11.5） */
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
  reporter: process.env['CI'] ? 'list' : 'line',
  use: { trace: 'off', viewport: { width: 1000, height: 700 } },
  projects: all.filter((p) => wanted.includes(p.name)),
});

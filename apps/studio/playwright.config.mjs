// @ts-check
import { defineConfig, devices } from '@playwright/test';

/** 本地只装了部分浏览器时可用 PAWGE_E2E_BROWSERS=chromium 限定；CI 跑全部三引擎（蓝图 11.5） */
const wanted = (process.env['PAWGE_E2E_BROWSERS'] ?? 'chromium,firefox,webkit').split(',');
const all = [
  { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  { name: 'webkit', use: { ...devices['Desktop Safari'] } },
];
const reuse = !process.env['CI'];

/** 同一份构建在两个端口提供：4173 为试验场，4174 只用来提供跨域 frame.html（端口不同即不同源） */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  reporter: process.env['CI'] ? 'list' : 'line',
  use: { trace: 'off', baseURL: 'http://127.0.0.1:4173', viewport: { width: 1280, height: 800 } },
  projects: all.filter((p) => wanted.includes(p.name)),
  webServer: [
    { command: 'pnpm exec vite preview --port 4173 --strictPort --host 127.0.0.1', url: 'http://127.0.0.1:4173/', reuseExistingServer: reuse },
    { command: 'pnpm exec vite preview --port 4174 --strictPort --bypass-lock --host 127.0.0.1', url: 'http://127.0.0.1:4174/frame.html', reuseExistingServer: reuse },
  ],
});

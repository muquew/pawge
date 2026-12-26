// @ts-check
import { defineConfig, devices } from '@playwright/test';

/** 本地只装了部分浏览器时可用 PAWGE_E2E_BROWSERS=chromium 限定；CI 跑全部三引擎（蓝图 11.5） */
const wanted = (process.env['PAWGE_E2E_BROWSERS'] ?? 'chromium,firefox,webkit').split(',');
const MOBILE = '**/mobile.spec.ts';
const all = [
  { name: 'chromium', testIgnore: MOBILE, use: { ...devices['Desktop Chrome'] } },
  { name: 'firefox', testIgnore: MOBILE, use: { ...devices['Desktop Firefox'] } },
  { name: 'webkit', testIgnore: MOBILE, use: { ...devices['Desktop Safari'] } },
  // 移动设备回归（蓝图 11.5）：Android Chrome 与 iOS Safari 的设备描述（视口、DPR、触屏、移动 UA），随对应引擎一起启用
  { name: 'mobile-chrome', engine: 'chromium', testMatch: MOBILE, use: { ...devices['Pixel 7'] } },
  { name: 'mobile-safari', engine: 'webkit', testMatch: MOBILE, use: { ...devices['iPhone 15'] } },
];
const reuse = !process.env['CI'];
/** 标了 @slow 的耐久测试（浸泡、混沌、全技能矩阵）单条要数分钟：PR 上用 PAWGE_E2E_SKIP_SLOW=1 跳过，合入 next 后与每晚的 CI 照常全跑 */
const skipSlow = Boolean(process.env['PAWGE_E2E_SKIP_SLOW']);
/**
 * 标了 @timing 的量的是毫秒：和别的用例同时跑，量到的是谁抢到了 CPU（WebKit 上单独跑 P95 5ms，三份同时跑 8–14ms）。
 * 每个引擎单列一个项目，等别的用例都跑完再一个一个跑（workers: 1，不然这几条自己又凑成两份同时跑）。预算不变，没过照样算失败
 */
const TIMING = /@timing/;
const skipped = skipSlow ? [/@slow/] : [];
const active = all.filter((p) => wanted.includes(p.engine ?? p.name));
const main = active.map((p) => {
  const { engine, ...project } = p;
  void engine;
  return { ...project, grepInvert: [TIMING, ...skipped] };
});
const timing = active
  .filter((p) => p.engine === undefined)
  .map((p, i, list) => ({
    ...p,
    name: `${p.name}-timing`,
    grep: TIMING,
    grepInvert: skipped,
    workers: 1,
    dependencies: [...main.map((m) => m.name), ...list.slice(0, i).map((q) => `${q.name}-timing`)],
  }));

/** 同一份构建在两个端口提供：4173 为试验场，4174 只用来提供跨域 frame.html（端口不同即不同源） */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  reporter: process.env['CI'] ? 'list' : 'line',
  // 感知按帧分片扫描，认出一个刚打开的弹窗要二三十帧：平时半秒，CI 的 WebKit 用软件渲染，几份同时跑只剩 4 帧左右，默认的 5 秒不够。
  // 这里等的都是“会不会变”，不是“多快变”；量快慢的用例另标 @timing，自己定上限
  expect: { timeout: 15_000 },
  use: { trace: 'off', baseURL: 'http://127.0.0.1:4173', viewport: { width: 1280, height: 800 } },
  projects: [...main, ...timing],
  webServer: [
    { command: 'pnpm exec vite preview --port 4173 --strictPort --host 127.0.0.1', url: 'http://127.0.0.1:4173/', reuseExistingServer: reuse },
    { command: 'pnpm exec vite preview --port 4174 --strictPort --bypass-lock --host 127.0.0.1', url: 'http://127.0.0.1:4174/frame.html', reuseExistingServer: reuse },
  ],
});

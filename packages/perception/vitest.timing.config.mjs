// @ts-check
import { defineProject } from 'vitest/config';
import base from './vitest.config.mjs';

/**
 * 量毫秒的用例（*.timing.ts）单列一个项目，等别的项目都跑完再跑：和别的用例同时跑，量到的是谁抢到了 CPU
 * （同一台机器上单独跑 P95 6.3 到 6.7ms，CPU 被占满时 7.6 到 10.3ms）。预算不变，没过照样算失败。
 * 端到端里标 @timing 的那几条是同样的做法，见 apps/studio/playwright.config.mjs
 */
export default defineProject({
  ...base,
  test: { ...base.test, name: 'perception-timing', include: ['test/**/*.timing.ts'], sequence: { groupOrder: 1 } },
});

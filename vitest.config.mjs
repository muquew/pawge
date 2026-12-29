// @ts-check
import { defineConfig } from 'vitest/config';

/**
 * 根配置只负责聚合工作区内各包的 Vitest 项目。
 * 每个包在自己的 vitest.config 中选择环境：纯逻辑用 happy-dom，
 * 涉及布局、WAAPI、Highlight、Canvas 的测试用 Browser Mode（Playwright Chromium），见实施计划 0.4。
 */
export default defineConfig({
  test: {
    projects: ['{packages,pets,apps,tools}/*/vitest{,.timing}.config.{ts,mts,mjs}'],
    passWithNoTests: true,
  },
});

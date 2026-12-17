// @ts-check
import { defineProject } from 'vitest/config';

/** 站点的纯逻辑与数据对账（配置参考 vs 契约源码、图鉴 vs 宠物包、语言跳转、下载包）；页面行为见 e2e */
export default defineProject({
  resolve: { conditions: ['@pawge/source'] },
  test: {
    name: 'site',
    environment: 'happy-dom',
    include: ['test/**/*.test.ts'],
  },
});

// @ts-check
import { defineConfig } from 'vitest/config';

/** 故意违规的实现：self-check.test.ts 以子进程运行本配置，断言每个套件都能抓到错误 */
export default defineConfig({
  resolve: { conditions: ['@pawge/source'] },
  test: { root: import.meta.dirname, environment: 'happy-dom', include: ['*.bad.ts'] },
});

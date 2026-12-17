// @ts-check
import { defineConfig } from 'vitest/config';

/** @pawge/testkit 一致性套件（蓝图 1.5）：宠物模块、躯体、运动、大脑、渲染管线与每个技能 */
export default defineConfig({
  test: { environment: 'happy-dom', include: ['test/**/*.test.ts'] },
});

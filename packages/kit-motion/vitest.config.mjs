// @ts-check
import { defineProject } from 'vitest/config';

/** 运动包是纯数值逻辑，不碰 DOM：happy-dom 足够 */
export default defineProject({
  resolve: { conditions: ['@pawge/source'] },
  test: { name: 'kit-motion', environment: 'happy-dom', include: ['test/**/*.test.ts'] },
});

// @ts-check
import { defineProject } from 'vitest/config';

/** ssr.test.ts 跑在 node 环境，走 SSR 解析：同样需要 @pawge/source 条件，否则会去找尚未构建的 dist */
const conditions = ['@pawge/source'];

export default defineProject({
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: conditions } },
  test: { name: 'sdk', environment: 'happy-dom', include: ['test/**/*.test.ts'] },
});

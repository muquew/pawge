// @ts-check
import { defineProject } from 'vitest/config';

/** 扩展的纯逻辑（调度、协议、设置、存储后端与组装根）用 happy-dom 与替身 API 验证；真实扩展行为见 e2e */
export default defineProject({
  resolve: { conditions: ['@pawge/source'] },
  test: {
    name: 'extension',
    environment: 'happy-dom',
    include: ['test/**/*.test.ts'],
  },
});

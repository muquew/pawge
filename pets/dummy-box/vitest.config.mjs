// @ts-check
import { defineProject } from 'vitest/config';

export default defineProject({
  resolve: { conditions: ['@pawge/source'] },
  test: { name: 'dummy-box', environment: 'happy-dom', include: ['test/**/*.test.ts'] },
});

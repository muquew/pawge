// @ts-check
import { defineProject } from 'vitest/config';

export default defineProject({
  resolve: { conditions: ['@pawge/source'] },
  test: { name: 'stage', environment: 'happy-dom', include: ['test/**/*.test.ts'] },
});

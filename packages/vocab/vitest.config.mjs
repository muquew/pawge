// @ts-check
import { defineProject } from 'vitest/config';

export default defineProject({
  resolve: { conditions: ['@pawge/source'] },
  test: { name: 'vocab', environment: 'node', include: ['test/**/*.test.ts'] },
});

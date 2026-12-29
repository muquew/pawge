// @ts-check
import { defineConfig } from 'vitest/config';

/** The conformance suites from @pawge/testkit: the pet, its body, motion, brain, render pipeline and every skill */
export default defineConfig({
  test: { environment: 'happy-dom', include: ['test/**/*.test.ts'] },
});

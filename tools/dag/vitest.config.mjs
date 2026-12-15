// @ts-check
import { defineProject } from 'vitest/config';

export default defineProject({ test: { name: 'dag', environment: 'node', include: ['**/*.test.mjs'] } });

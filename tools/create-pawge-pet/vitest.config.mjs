// @ts-check
import { defineProject } from 'vitest/config';

/** 脚手架：命名与生成的单测，外加“生成的宠物开箱通过 testkit 套件与类型检查”的集成测试（实施计划 P5.4） */
export default defineProject({ test: { name: 'create-pawge-pet', environment: 'node', include: ['test/**/*.test.mjs'], testTimeout: 240_000 } });

// @ts-check
import { defineConfig } from 'vitest/config';

/**
 * 在仓库里跑生成宠物自己的测试：根目录指向 .generated/<id>，工作区的 @pawge/* 包按源码条件解析
 * （作者仓库里装的是 npm 上的构建产物，用的是生成出来的 vitest.config.mjs）。
 */
const root = process.env['PAWGE_GENERATED_ROOT'];
if (!root) throw new Error('PAWGE_GENERATED_ROOT 未设置');
export default defineConfig({
  root,
  resolve: { conditions: ['@pawge/source'] },
  test: { environment: 'happy-dom', include: ['test/**/*.test.ts'] },
});

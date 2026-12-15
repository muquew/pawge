// @ts-check
/**
 * 全部库包共用的构建配置（实施计划 0.4）：ESM、声明文件、显式 exports、无副作用。
 * 各包的 tsdown.config.mjs 只需 `export default libraryConfig()`，必要时传入额外入口。
 */
import { defineConfig } from 'tsdown';

/** @param {{ entry?: string[] }} [opts] */
export function libraryConfig(opts = {}) {
  return defineConfig({
    entry: opts.entry ?? ['src/index.ts'],
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    dts: true,
    sourcemap: true,
    clean: true,
    treeshake: true,
    publint: true,
  });
}

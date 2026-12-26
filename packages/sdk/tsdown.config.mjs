// @ts-check
import { readFileSync } from 'node:fs';
import { defineConfig } from 'tsdown';
import { libraryConfig } from '../../tsdown.base.mjs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * 两份产物（蓝图 7.5）：
 * 1. ESM 库：主入口与各个子路径（pets / cards / element / react / vue / svelte），Tree-shakable，框架作为外部依赖；
 * 2. 单文件 IIFE：`<script data-pets="bookmark,chameleon" defer>` 零配置接入，全部依赖与官方宠物内联、压缩。
 */
export default [
  libraryConfig({ entry: ['src/index.ts', 'src/pets.ts', 'src/cards.ts', 'src/element.ts', 'src/react.ts', 'src/vue.ts', 'src/svelte.ts'] }),
  defineConfig({
    entry: { 'pawge.iife': 'src/iife.ts' },
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    dts: false,
    sourcemap: true,
    clean: false,
    minify: true,
    noExternal: [/.*/],
    define: { __PAWGE_VERSION__: JSON.stringify(version) },
    outputOptions: { entryFileNames: '[name].js', inlineDynamicImports: true },
  }),
];

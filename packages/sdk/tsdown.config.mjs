// @ts-check
import { readFileSync } from 'node:fs';
import { defineConfig } from 'tsdown';
import { libraryConfig } from '../../tsdown.base.mjs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * 三份产物（蓝图 7.5）：
 * 1. ESM 库：主入口与各个子路径（pets / cards / element / react / vue / svelte），Tree-shakable，框架作为外部依赖；
 * 2. 单文件 IIFE：`<script data-pets="bookmark,chameleon" defer>` 零配置接入，全部依赖与官方宠物内联、压缩。
 * 3. 牧羊犬的三维模型（`pawge-sheepdog.js`）：太大，不内联；页面上真有牧羊犬时，第 2 份才从自己旁边把它取来。
 */
/**
 * 牧羊犬的模型留在外面：打进单文件的只有 `import('./pawge-sheepdog.js')`。普通脚本里的相对 import() 从脚本自己的地址算起，
 * 所以站长从哪儿取的第 2 份，就从哪儿取第 3 份；不插 <script>、不 fetch，严苛 CSP 与 Trusted Types 下也走得通。
 * @type {import('tsdown').Rolldown.Plugin}
 */
const sheepdogApart = {
  name: 'sheepdog-apart',
  resolveId(id, importer) {
    return /(^|\/)model-data\.js$/.test(id) && importer?.includes('sheepdog') ? { id: './pawge-sheepdog.js', external: true } : null;
  },
};

/** @param {import('tsdown').UserConfig} config */
const script = (config) =>
  defineConfig({
    platform: 'browser',
    target: 'es2022',
    dts: false,
    sourcemap: true,
    clean: false,
    minify: true,
    noExternal: [/.*/],
    define: { __PAWGE_VERSION__: JSON.stringify(version) },
    ...config,
    outputOptions: { entryFileNames: '[name].js', inlineDynamicImports: true },
  });

export default [
  libraryConfig({ entry: ['src/index.ts', 'src/pets.ts', 'src/cards.ts', 'src/element.ts', 'src/react.ts', 'src/vue.ts', 'src/svelte.ts'] }),
  script({ entry: { 'pawge.iife': 'src/iife.ts' }, format: 'iife', plugins: [sheepdogApart] }),
  script({ entry: { 'pawge-sheepdog': 'src/iife-sheepdog.ts' }, format: 'esm' }),
];

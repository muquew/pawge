// @ts-check
import { readFileSync } from 'node:fs';
import { defineConfig } from 'tsdown';
import { libraryConfig } from '../../tsdown.base.mjs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * 三份产物（蓝图 7.5）：
 * 1. ESM 库：主入口与各个子路径（pets / cards / element / react / vue / svelte），Tree-shakable，框架作为外部依赖；
 * 2. 单文件 IIFE：`<script data-pets="bookmark" defer>` 零配置接入，全部依赖与官方宠物内联、压缩（牧羊犬的模型除外，见第 3 条）。
 * 3. 牧羊犬的三维模型（`pawge-sheepdog.js`）：太大，不内联；页面上真有牧羊犬时，第 2 份才从自己旁边把它取来。
 */
/**
 * 牧羊犬的模型留在外面：站长从哪儿取的第 2 份，就从哪儿取第 3 份；不插 <script>、不 fetch，严苛 CSP 与 Trusted Types 下也走得通。
 * 地址要自己拼：脚本来自别的网站（unpkg）又没写 crossorigin 时，相对的 import() 没有地址可依。脚本的地址只在它刚跑起来的那一刻问得到，
 * 所以最外层先记下（SCRIPT_AT）；问不到的（整段贴在页面里的）从页面的地址算起。
 * @type {import('tsdown').Rolldown.Plugin}
 */
const sheepdogApart = {
  name: 'sheepdog-apart',
  transform(code, id) {
    if (!/[\\/]pet-sheepdog[\\/]|[\\/]pets[\\/]sheepdog[\\/]/.test(id) || !/import\([^)]*model-data/.test(code)) return null;
    return { code: code.replace(/import\((["'`])[^"'`]*model-data[^"'`]*\1\)/, "import(new URL('pawge-sheepdog.js', __pawgeAt || document.baseURI).href)"), map: null };
  },
  generateBundle(_, bundle) {
    for (const f of Object.values(bundle)) {
      if (f.type === 'chunk' && (!f.code.includes('pawge-sheepdog.js') || f.code.includes('H4sIAAAA'))) throw new Error('牧羊犬的模型没有留在单文件外面：取它的写法变了（pets/sheepdog/src/art/model.ts）');
    }
  },
};
const SCRIPT_AT = "var __pawgeAt = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';";

/** @param {import('tsdown').UserConfig} config @param {string} [intro] */
const script = (config, intro = '') =>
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
    outputOptions: { entryFileNames: '[name].js', inlineDynamicImports: true, intro },
  });

export default [
  libraryConfig({ entry: ['src/index.ts', 'src/pets.ts', 'src/cards.ts', 'src/element.ts', 'src/react.ts', 'src/vue.ts', 'src/svelte.ts'] }),
  script({ entry: { 'pawge.iife': 'src/iife.ts' }, format: 'iife', plugins: [sheepdogApart] }, SCRIPT_AT),
  script({ entry: { 'pawge-sheepdog': 'src/iife-sheepdog.ts' }, format: 'esm' }),
];

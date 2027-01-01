// @ts-check
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'tsdown';
import { libraryConfig } from '../../tsdown.base.mjs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * 三份产物（蓝图 7.5）：
 * 1. ESM 库：主入口与各个子路径（pets / cards / element / react / vue / svelte），Tree-shakable，框架作为外部依赖；
 * 2. 单标签 IIFE（`pawge.iife.js`）：`<script data-pets="bookmark" defer>` 零配置接入，内核和几只宠物共用的工具包都在里面，宠物不在；
 * 3. 一只宠物一个文件（`pawge-bookmark.js`……）：页面上写了哪只，第 2 份才从自己旁边把哪只取来。加了宠物，没养它的网页不会变重。
 */
const OFFICIAL = [...readFileSync(new URL('./src/official.ts', import.meta.url), 'utf8').matchAll(/import\('@pawge\/pet-([a-z-]+)'\)/g)].map((m) => m[1] ?? '');

/** 几只宠物共用的，只放在第 2 份里；宠物的文件不再带一份，跑起来时由第 2 份递给它 */
const KITS = ['@pawge/vocab', '@pawge/kit-brain', '@pawge/kit-motion', '@pawge/kit-render-2d', '@pawge/kit-skills'];

/** 哪只宠物用了共用包里的哪些名字：只递这些，共用包里没人用的照样摇掉 */
function namesUsed() {
  /** @type {Map<string, Set<string>>} */
  const used = new Map(KITS.map((kit) => [kit, new Set()]));
  for (const pet of OFFICIAL) {
    const dist = new URL(`../../pets/${pet}/dist/`, import.meta.url);
    for (const file of readdirSync(dist, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.js')) continue;
      for (const [, names = '', kit = ''] of readFileSync(new URL(file, dist), 'utf8').matchAll(/^import \{([^}]*)\} from "([^"]+)"/gm)) for (const name of names.split(',')) used.get(kit)?.add((name.trim().split(' as ')[0] ?? '').trim());
    }
  }
  return used;
}

/**
 * 第 2 份里，`import('@pawge/pet-…')` 换成去旁边取那只宠物的文件：站长从哪儿取的第 2 份，就从哪儿取第 3 份；不插 <script>、不 fetch，
 * 严苛 CSP 与 Trusted Types 下也走得通。地址要自己拼：脚本来自别的网站（unpkg）又没写 crossorigin 时，相对的 import() 没有地址可依。
 * 脚本的地址只在它刚跑起来的那一刻问得到，所以最外层先记下（SCRIPT_AT）；问不到的（整段贴在页面里的）从页面的地址算起。
 * 网址里的版本写得宽（`@pawge/sdk@1`）时换成这一份自己的版本：两份共用一套工具包，新旧混着用会对不上。
 * @returns {import('tsdown').Rolldown.Plugin}
 */
const petsApart = () => ({
  name: 'pets-apart',
  resolveId: {
    order: 'pre',
    // SDK 自己不直接依赖这些共用包：从用着它们的宠物那里找
    handler(id, from) {
      if (id === 'virtual:pawge-pets') return `\0${id}`;
      return from === '\0virtual:pawge-pets' ? this.resolve(id, fileURLToPath(new URL(`../../pets/${OFFICIAL[0] ?? ''}/package.json`, import.meta.url))) : null;
    },
  },
  load(id) {
    if (id !== '\0virtual:pawge-pets') return null;
    const kits = [...namesUsed()].map(([kit, names], i) => ({ kit, names: [...names].sort(), at: `k${String(i)}` }));
    return `${kits.map(({ kit, names, at }) => `import { ${names.map((n) => `${n} as ${at}_${n}`).join(', ')} } from '${kit}';`).join('\n')}
const kits = { ${kits.map(({ kit, names, at }) => `'${kit}': { ${names.map((n) => `${n}: ${at}_${n}`).join(', ')} }`).join(', ')} };
const at = (__pawgeAt || document.baseURI).replace(/(\\/@pawge\\/sdk@)[^/]+/, '$1' + __PAWGE_VERSION__);
export const pet = async (id) => (await import(new URL('pawge-' + id + '.js', at).href)).open(kits);`;
  },
  transform(code, id) {
    if (!/[\\/]sdk[\\/]src[\\/]official\.ts$/.test(id)) return null;
    return { code: `import { pet as __pawgePet } from 'virtual:pawge-pets';\n${code.replace(/import\((["'`])@pawge\/pet-([a-z-]+)\1\)/g, "__pawgePet('$2')")}`, map: null };
  },
});
const SCRIPT_AT = "var __pawgeAt = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';";

/**
 * 第 3 份：一只宠物和只有它用的东西（牧羊犬的三维工具包和模型）。共用包换成从第 2 份递来的那一份，所以宠物自己的代码要等递到了才跑
 * @param {string} pet
 * @returns {import('tsdown').Rolldown.Plugin}
 */
const onePet = (pet) => ({
  name: 'one-pet',
  resolveId: { order: 'pre', handler: (id) => (id === 'virtual:pawge-pet' || id === 'virtual:pawge-given' || KITS.includes(id) ? `\0given:${id}` : null) },
  load(id) {
    if (!id.startsWith('\0given:')) return null;
    const what = id.slice('\0given:'.length);
    if (what === 'virtual:pawge-given') return 'export let kits;\nexport const give = (k) => { kits = k; };';
    if (what === 'virtual:pawge-pet') return `import { give } from 'virtual:pawge-given';\nexport const open = (kits) => { give(kits); return import('@pawge/pet-${pet}'); };`;
    return `import { kits } from 'virtual:pawge-given';\n${[...(namesUsed().get(what) ?? [])].map((n) => `export const ${n} = /* @__PURE__ */ (() => kits['${what}'].${n})();`).join('\n')}`;
  },
});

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
  script({ entry: { 'pawge.iife': 'src/iife.ts' }, format: 'iife', plugins: [petsApart()] }, SCRIPT_AT),
  ...OFFICIAL.map((pet) => script({ entry: { [`pawge-${pet}`]: 'virtual:pawge-pet' }, format: 'esm', plugins: [onePet(pet)] })),
];

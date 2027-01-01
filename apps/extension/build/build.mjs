// @ts-check
/**
 * 扩展构建（实施计划：自建 Vite 多入口构建 + 三目标清单生成，不引入扩展框架）。
 *
 * - content/bootstrap.js：极小的引导脚本，经典脚本（内容脚本不能是模块），只含协议与站点规则判断；
 * - background/main.js：后台调度，经典脚本（Firefox 事件页与 Chromium Service Worker 通用）；
 * - runtime/runtime.js：完整运行时，单个 ES 模块（官方宠物内联），只在取得主权的标签页动态加载；
 * - runtime/sheepdog.js：牧羊犬的三维模型，比其余全部加起来还大，页面上真有牧羊犬时运行时才取它；
 * - popup/：Popup 页面。
 * 产物先进入 dist/.build，再为 chromium / firefox / safari 各复制一份并写入各自的 manifest.json。
 * `--e2e` 另出 dist/chromium-e2e：预授予本机测试主机的权限，供 Playwright 加载。
 */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, defaultClientConditions } from 'vite';
import { ICON_SIZES, LOCALE_MESSAGES, SHEEPDOG_FILE, TARGETS, manifestFor } from './manifest.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const stage = path.join(dist, '.build');
const e2e = process.argv.includes('--e2e');
export const E2E_HOSTS = ['http://127.0.0.1/*', 'http://localhost/*', 'http://sub.localhost/*'];

/** @type {import('vite').InlineConfig} */
const shared = {
  configFile: false,
  logLevel: 'warn',
  root,
  resolve: { conditions: ['@pawge/source', ...defaultClientConditions] },
  define: { 'process.env.NODE_ENV': '"production"' },
};

/**
 * 牧羊犬的模型不打进运行时：动态地址下相对导入不可靠，改成按扩展地址取，和引导脚本取运行时是一个办法。
 * @type {import('vite').Plugin}
 */
const sheepdogApart = {
  name: 'sheepdog-apart',
  enforce: 'pre',
  transform(code, id) {
    if (!id.replaceAll('\\', '/').endsWith('pets/sheepdog/src/art/model.ts')) return null;
    const apart = code.replace("import('./model-data.js')", `import(/* @vite-ignore */ (globalThis.browser ?? globalThis.chrome).runtime.getURL('${SHEEPDOG_FILE}'))`);
    if (apart === code) throw new Error('牧羊犬取模型的写法变了，这里要跟着改：pets/sheepdog/src/art/model.ts');
    return { code: apart, map: null };
  },
};

/** @param {string} entry @param {string} outDir @param {'iife' | 'es'} format */
async function script(entry, outDir, format) {
  await build({
    ...shared,
    plugins: [sheepdogApart],
    build: {
      outDir,
      emptyOutDir: false,
      target: 'es2022',
      minify: true,
      copyPublicDir: false,
      lib: { entry: path.join(root, entry), formats: [format], ...(format === 'iife' ? { name: 'PawgeExt' } : {}), fileName: () => `${path.basename(entry, '.ts')}.js` },
      // 运行时也打成单个文件：从内容脚本动态加载时只声明这一个可访问资源（相对导入在动态地址下不可靠）
      // 素材的署名（/*! … */）跟着文件走：牧羊犬的模型按 CC BY 4.0 使用，要写明出处
      rolldownOptions: { output: { codeSplitting: false, minify: true, comments: { legal: true } } },
    },
  });
}

async function main() {
  await rm(dist, { recursive: true, force: true });
  await mkdir(stage, { recursive: true });
  await script('src/content/bootstrap.ts', path.join(stage, 'content'), 'iife');
  await script('src/background/main.ts', path.join(stage, 'background'), 'iife');
  await script('src/runtime/runtime.ts', path.join(stage, 'runtime'), 'es');
  await script('src/runtime/sheepdog.ts', path.join(stage, 'runtime'), 'es');
  await build({
    ...shared,
    root: path.join(root, 'src/popup'),
    base: './',
    build: { outDir: path.join(stage, 'popup'), emptyOutDir: false, target: 'es2022', copyPublicDir: false, rollupOptions: { input: path.join(root, 'src/popup/popup.html') } },
  });
  // 小窗里的宠物小像，一只一张（pets/<宠物名>.png），由名片数据拼出地址，打包器看不见，原样带上
  await cp(path.join(root, 'src/popup/pets'), path.join(stage, 'popup/pets'), { recursive: true });
  await mkdir(path.join(stage, 'icons'), { recursive: true });
  // 图标即品牌主标（荧光黄版，见 docs/BRAND.md），由 apps/studio/scripts/render-brand.mjs 从 brand/pawge-logo.svg 栅格化后随仓库提交
  for (const s of ICON_SIZES) await cp(path.join(root, 'build/icons', `icon-${s}.png`), path.join(stage, 'icons', `icon-${s}.png`));
  for (const [loc, messages] of Object.entries(LOCALE_MESSAGES)) {
    await mkdir(path.join(stage, '_locales', loc), { recursive: true });
    await writeFile(path.join(stage, '_locales', loc, 'messages.json'), `${JSON.stringify(messages, null, 2)}\n`);
  }
  const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const outputs = [...TARGETS.map((t) => ({ dir: t, target: t, hosts: undefined })), ...(e2e ? [{ dir: 'chromium-e2e', target: /** @type {const} */ ('chromium'), hosts: E2E_HOSTS }] : [])];
  for (const o of outputs) {
    const dir = path.join(dist, o.dir);
    await cp(stage, dir, { recursive: true });
    await writeFile(path.join(dir, 'manifest.json'), `${JSON.stringify(manifestFor(o.target, { version, e2eHosts: o.hosts }), null, 2)}\n`);
  }
  await rm(stage, { recursive: true, force: true });
  console.log(`扩展构建完成：${outputs.map((o) => `dist/${o.dir}`).join('、')}`);
}

await main();

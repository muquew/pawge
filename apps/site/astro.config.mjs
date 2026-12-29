// @ts-check
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import { defaultClientConditions, defaultServerConditions } from 'vite';
import { csp, styleToClass, theme } from './build/highlight.mjs';

/**
 * 官方站点（蓝图 9.5）：纯静态输出。严格 CSP 下不允许任何内联脚本与样式，
 * 因此样式表一律外链、代码高亮只输出 class（build/highlight.mjs），页面脚本全部打包成外链模块。
 */
/**
 * 接入细节的小标题自己写明 id（`## 标题 {#id}`，src/content/）：照标题的字生成的 id 两种语言对不上，换了语言就找不到正在看的那一节。
 * Astro 默认的 Markdown 处理器认得这种写法，只是默认没打开。
 * @returns {import('astro').AstroIntegration}
 */
function headingIds() {
  return {
    name: 'pawge-heading-ids',
    hooks: {
      'astro:config:setup': ({ config }) => {
        Object.assign(/** @type {{ features: object }} */ (config.markdown.processor.options).features, { attributes: true });
      },
    },
  };
}

/**
 * 部署子路径：正式站点在 /pawge/，PR 预览在 /pawge/pr-preview/pr-<编号>/，由 PAWGE_SITE_BASE 指定；不写就是根路径（本地开发与测试）。
 * 必须以 / 开头和结尾。
 */
const BASE = process.env['PAWGE_SITE_BASE'] ?? '/';
if (!BASE.startsWith('/') || !BASE.endsWith('/')) throw new Error(`PAWGE_SITE_BASE 必须以 / 开头和结尾：${BASE}`);

/**
 * 站内链接与资源在源码里按根路径书写（/zh/、/images/…）。部署在子路径时，构建完成后给 HTML 属性与 CSS url() 里的
 * 根路径加上前缀（srcset 只写一个地址）；Astro 自己产出的 /assets/ 已带前缀，跳过。
 * @param {string} base
 * @returns {import('astro').AstroIntegration}
 */
function rebase(base) {
  const prefix = base.slice(0, -1);
  /** @param {string} url */
  const fix = (url) => (url.startsWith('/') && !url.startsWith('//') && !url.startsWith(base) ? prefix + url : url);
  return {
    name: 'pawge-rebase',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const root = fileURLToPath(dir);
        for (const rel of await readdir(root, { recursive: true })) {
          const file = join(root, rel);
          if (rel.endsWith('.html')) {
            const html = await readFile(file, 'utf8');
            const next = html.replace(/(\s(?:href|src|srcset|poster|action)=)(["'])([^"']*)\2/g, (_, attr, q, url) => `${attr}${q}${fix(url)}${q}`);
            // 根路径上看不出毛病，所以根路径的构建也查
            const missed = html.match(/\s[\w-]+=(["'])\/(?!\/)[^"']*\1/g)?.filter((a) => !/^\s(?:href|src|srcset|poster|action)=/.test(a) && !(base !== '/' && a.includes(base)));
            if (missed && missed.length > 0) throw new Error(`${rel} 里有地址写在不会加前缀的属性上，部署到子路径就是 404：${missed.join(' ')}`);
            if (next !== html) await writeFile(file, next);
          } else if (rel.endsWith('.css')) {
            const css = await readFile(file, 'utf8');
            const next = css.replace(/url\((["']?)(\/[^"')]*)\1\)/g, (_, q, url) => `url(${q}${fix(url)}${q})`);
            if (next !== css) await writeFile(file, next);
          }
        }
      },
    },
  };
}

export default defineConfig({
  output: 'static',
  base: BASE,
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'never', assets: 'assets' },
  markdown: { shikiConfig: { theme, langs: [csp], transformers: [styleToClass] } },
  integrations: [headingIds(), rebase(BASE)],
  devToolbar: { enabled: false },
  vite: {
    resolve: { conditions: ['@pawge/source', ...defaultClientConditions] },
    // 构建期页面数据直接读宠物包源码（性格、色板、技能元数据），工作区包一律经 Vite 处理
    environments: { ssr: { resolve: { conditions: ['@pawge/source', ...defaultServerConditions], noExternal: [/^@pawge\//] } }, prerender: { resolve: { conditions: ['@pawge/source', ...defaultServerConditions], noExternal: [/^@pawge\//] } } },
    build: { assetsInlineLimit: 0 },
  },
});

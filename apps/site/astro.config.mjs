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
 * 代码块与表格（display:block + overflow-x:auto）可能横向滚动：构建完成后给每个 <pre> / <table> 加 tabindex="0"，键盘用户才能滚动它
 * （WCAG 2.1.1，axe scrollable-region-focusable）；两列的小表 .pairs 从不滚动，加了只会多出没用的停靠点。Markdown 由 Astro 默认处理器渲染，这里统一后处理产物。
 * @returns {import('astro').AstroIntegration}
 */
function focusablePre() {
  return {
    name: 'pawge-focusable-pre',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const root = fileURLToPath(dir);
        for (const rel of await readdir(root, { recursive: true })) {
          if (!rel.endsWith('.html')) continue;
          const file = join(root, rel);
          const html = await readFile(file, 'utf8');
          const next = html.replace(/<(pre|table)(?![^>]*(?:\btabindex=|class="pairs"))(?=[\s>])/g, '<$1 tabindex="0"');
          if (next !== html) await writeFile(file, next);
        }
      },
    },
  };
}

/**
 * 部署子路径：正式站点在根路径，next 预览与 PR 预览部署在 gh-pages 的子目录（如 /pawge/next/），由 PAWGE_SITE_BASE 指定。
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
  integrations: [focusablePre(), rebase(BASE)],
  devToolbar: { enabled: false },
  vite: {
    resolve: { conditions: ['@pawge/source', ...defaultClientConditions] },
    // 构建期页面数据直接读宠物包源码（性格、色板、技能元数据），工作区包一律经 Vite 处理
    environments: { ssr: { resolve: { conditions: ['@pawge/source', ...defaultServerConditions], noExternal: [/^@pawge\//] } }, prerender: { resolve: { conditions: ['@pawge/source', ...defaultServerConditions], noExternal: [/^@pawge\//] } } },
    build: { assetsInlineLimit: 0 },
  },
});

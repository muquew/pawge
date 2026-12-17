// @ts-check
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import { defaultClientConditions, defaultServerConditions } from 'vite';

/**
 * 官方站点（蓝图 9.5）：纯静态输出。严格 CSP 下不允许任何内联脚本与样式，
 * 因此样式表一律外链、Markdown 代码高亮用只输出 class 的 Prism，页面脚本全部打包成外链模块。
 */
/**
 * 代码块与表格（display:block + overflow-x:auto）可能横向滚动：构建完成后给每个 <pre> / <table> 加 tabindex="0"，键盘用户才能滚动它
 * （WCAG 2.1.1，axe scrollable-region-focusable）。Markdown 由 Astro 默认处理器渲染，这里统一后处理产物。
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
          const next = html.replace(/<(pre|table)(?![^>]*\btabindex=)(?=[\s>])/g, '<$1 tabindex="0"');
          if (next !== html) await writeFile(file, next);
        }
      },
    },
  };
}

export default defineConfig({
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'never', assets: 'assets' },
  markdown: { syntaxHighlight: 'prism' },
  integrations: [focusablePre()],
  devToolbar: { enabled: false },
  vite: {
    resolve: { conditions: ['@pawge/source', ...defaultClientConditions] },
    // 构建期页面数据直接读宠物包源码（性格、色板、技能元数据），工作区包一律经 Vite 处理
    environments: { ssr: { resolve: { conditions: ['@pawge/source', ...defaultServerConditions], noExternal: [/^@pawge\//] } }, prerender: { resolve: { conditions: ['@pawge/source', ...defaultServerConditions], noExternal: [/^@pawge\//] } } },
    build: { assetsInlineLimit: 0 },
  },
});

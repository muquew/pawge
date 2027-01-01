// @ts-check
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defaultClientConditions, defineConfig } from 'vite';

/**
 * 示例站点（实施计划 P5.1）：每种接入形态一页。整站以无 eval、无内联脚本与样式的 CSP 提供；
 * iife.html 另用 meta 叠加 `img-src 'none'` 等超严苛策略与 Trusted Types。
 * 单标签 IIFE 取 @pawge/sdk 的构建产物（pnpm build 先于 e2e），原样作为 /pawge.iife.js 发布，旁边放着每只宠物的文件。
 */
const CSP = ["default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'"].join('; ');

const require = createRequire(import.meta.url);

/** @returns {import('vite').Plugin} */
function sdkIife() {
  const dist = dirname(require.resolve('@pawge/sdk/iife'));
  /** @param {string} name */
  const file = (name) => join(dist, name);
  const names = readdirSync(dist).filter((name) => /^pawge(\.iife|-[a-z-]+)\.js$/.test(name));
  return {
    name: 'pawge-sdk-iife',
    configureServer(server) {
      for (const name of names)
        server.middlewares.use(`/${name}`, (_req, res) => {
          res.setHeader('Content-Type', 'text/javascript');
          res.end(readFileSync(file(name)));
        });
    },
    generateBundle() {
      for (const name of names) this.emitFile({ type: 'asset', fileName: name, source: readFileSync(file(name)) });
    },
  };
}

export default defineConfig({
  plugins: [svelte(), sdkIife()],
  resolve: { conditions: ['@pawge/source', ...defaultClientConditions] },
  build: {
    target: 'es2022',
    rollupOptions: { input: { index: 'index.html', esm: 'esm.html', react: 'react.html', vue: 'vue.html', svelte: 'svelte.html', element: 'element.html', iife: 'iife.html' } },
  },
  preview: { headers: { 'Content-Security-Policy': CSP } },
});

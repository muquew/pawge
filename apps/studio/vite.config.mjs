// @ts-check
import { existsSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';

/**
 * 试验场以严苛 CSP 运行（蓝图 9.2 第 1 条、11.4）：无内联脚本、无内联样式表、无 eval。
 * 跨域 iframe 由同一份构建在相邻端口提供（端口不同即不同源）。
 */
export const STUDIO_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: mediastream:",
  "frame-src http://127.0.0.1:* http://localhost:*",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const HERE = dirname(fileURLToPath(import.meta.url));
/** 在 pawge 仓库里运行时直接读各包源码；作为 npm 包安装在作者仓库里时用各包的构建产物 */
const IN_MONOREPO = existsSync(resolve(HERE, '../../pnpm-workspace.yaml'));
const VIRTUAL_ID = 'virtual:pawge-studio/user-pet';

/**
 * `pawge studio`（蓝图 7.8 第 4 条）把作者宠物的入口经环境变量交给这里：
 * PAWGE_STUDIO_PET 为入口文件绝对路径，PAWGE_STUDIO_EXPORT 为其中返回 PetModule 的工厂函数名，
 * PAWGE_STUDIO_ROOT 为作者仓库根（显示用相对路径、并允许 Vite 读那里的文件）。未设置时作者宠物为 null。
 * @returns {import('vite').Plugin}
 */
export function pawgeUserPet() {
  const entry = process.env['PAWGE_STUDIO_PET'];
  const name = process.env['PAWGE_STUDIO_EXPORT'] ?? 'default';
  const root = process.env['PAWGE_STUDIO_ROOT'] ?? (entry ? dirname(entry) : HERE);
  if (name !== 'default' && !/^[A-Za-z_$][\w$]*$/.test(name)) throw new Error(`pawge studio: invalid export name "${name}"`);
  return {
    name: 'pawge-studio-user-pet',
    config() {
      return entry ? { server: { fs: { allow: [HERE, root] } } } : undefined;
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? `\0${VIRTUAL_ID}` : undefined;
    },
    load(id) {
      if (id !== `\0${VIRTUAL_ID}`) return undefined;
      if (!entry) return 'export const createUserPet = null;\nexport const userPetSource = null;\n';
      const spec = JSON.stringify(entry.split('\\').join('/'));
      const source = JSON.stringify(relative(root, entry).split('\\').join('/'));
      const imported = name === 'default' ? `import createUserPet from ${spec};` : `import { ${name} as createUserPet } from ${spec};`;
      return `${imported}\nexport { createUserPet };\nexport const userPetSource = ${source};\n`;
    },
  };
}

export default defineConfig({
  root: HERE,
  plugins: [react(), pawgeUserPet()],
  resolve: {
    conditions: IN_MONOREPO ? ['@pawge/source', ...defaultClientConditions] : [...defaultClientConditions],
    // 作者宠物与 Studio 用同一份 Pawge 包，内核与宠物之间的类与符号才对得上
    dedupe: ['@pawge/contracts', '@pawge/vocab', '@pawge/kit-skills', '@pawge/kit-motion', '@pawge/kit-brain', '@pawge/kit-render-2d', '@pawge/kit-render-3d', '@pawge/testkit'],
  },
  build: { target: 'es2022', sourcemap: true, rollupOptions: { input: { main: 'index.html', frame: 'frame.html', roam: 'roam.html', art: 'art.html', strict: 'strict.html', portrait: 'portrait.html', demo: 'demo.html', sheet: 'sheet.html' } } },
  preview: { headers: { 'Content-Security-Policy': STUDIO_CSP } },
});

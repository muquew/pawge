/**
 * Pawge 框架适配四件套构建脚本（React / Vue / Svelte / Angular）
 * 从各适配包的纯源码生成对应的 ESM (dist/index.mjs) 与 CJS (dist/index.cjs) 入口，零第三方构建依赖
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const ADAPTERS = {
  react: { entry: 'src/index.js' },
  vue: { entry: 'src/index.js' },
  svelte: { entry: 'src/ssr-entry.js' },
  angular: { entry: 'src/index.js' },
};

function convertEsmToCjs(esmSource) {
  let code = esmSource.replace(/\r\n/g, '\n');
  let hasUseClient = false;
  if (/^\s*['"]use client['"];\s*/.test(code)) {
    hasUseClient = true;
    code = code.replace(/^\s*['"]use client['"];\s*\n*/, '');
  }

  // import { a, b } from 'pkg';
  code = code.replace(
    /import\s*\{([\s\S]*?)\}\s*from\s*(['"][^'"]+['"])\s*;?/g,
    (_, specifiers, mod) => `const {${specifiers}} = require(${mod});`,
  );

  // import DefaultName from 'pkg';
  code = code.replace(
    /import\s+([A-Za-z_$][\w$]*)\s+from\s*(['"][^'"]+['"])\s*;?/g,
    (_, name, mod) => `const ${name} = require(${mod});`,
  );

  const exportLines = ["Object.defineProperty(exports, '__esModule', { value: true });"];

  // export function / const / class Name
  code = code.replace(
    /\bexport\s+(function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g,
    (_, kw, name) => {
      exportLines.push(`exports.${name} = ${name};`);
      return `${kw} ${name}`;
    },
  );

  // export { A as B, C };
  code = code.replace(/\bexport\s*\{([^}]*)\}\s*;?/g, (_, list) => {
    for (const rawItem of list.split(',')) {
      const item = rawItem.trim();
      if (!item) continue;
      const asMatch = item.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (asMatch) {
        exportLines.push(`exports.${asMatch[2]} = ${asMatch[1]};`);
      } else {
        exportLines.push(`exports.${item} = ${item};`);
      }
    }
    return '';
  });

  // export default Name;
  code = code.replace(/\bexport\s+default\s+([A-Za-z_$][\w$]*)\s*;?/g, (_, name) => {
    exportLines.push(`exports.default = ${name};`);
    return '';
  });

  const prefix = hasUseClient ? `'use client';\n'use strict';\n\n` : `'use strict';\n\n`;
  return `${prefix}${code.trim()}\n\n${exportLines.join('\n')}\n`;
}

function buildOne(name) {
  const cfg = ADAPTERS[name];
  if (!cfg) {
    throw new Error(`未知适配器: ${name}`);
  }
  const pkgDir = path.join(rootDir, 'packages', 'adapters', name);
  const srcPath = path.join(pkgDir, cfg.entry);
  const distDir = path.join(pkgDir, 'dist');
  const esmSource = fs.readFileSync(srcPath, 'utf8');
  const cjsSource = convertEsmToCjs(esmSource);

  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  const esmOut = path.join(distDir, 'index.mjs');
  const cjsOut = path.join(distDir, 'index.cjs');
  fs.writeFileSync(esmOut, esmSource.endsWith('\n') ? esmSource : `${esmSource}\n`, 'utf8');
  fs.writeFileSync(cjsOut, cjsSource, 'utf8');

  execFileSync(process.execPath, ['--check', esmOut]);
  new vm.Script(cjsSource, { filename: path.relative(rootDir, cjsOut) });
  console.log(`Adapter [${name}] ✓  dist/index.mjs + dist/index.cjs`);
}

const target = process.argv[2];
if (target && target !== '--all') {
  buildOne(target);
} else {
  Object.keys(ADAPTERS).forEach(buildOne);
}

/**
 * Pawge Core 页面感知与平台控制模块构建脚本
 * 输出：
 *   dist/pawge-core.js       （开发版）
 *   dist/pawge-core.min.js   （生产压缩版，支持 file:// 与 HTTP 无构建依赖引入）
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const coreFiles = [
  'packages/core/src/perception.js',
  'packages/core/src/walker.js',
  'packages/core/src/brain.js',
  'packages/core/src/overlay.js',
  'packages/core/src/index.js',
];

function stripModuleSyntax(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+\{[^}]*\}\s+from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/\bexport\s+(class|function|const|let|var)\s+/g, '$1 ');
}

function lightMinify(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

const chunks = coreFiles.map((rel) => {
  const raw = fs.readFileSync(path.join(rootDir, rel), 'utf8');
  return `// ===== ${rel} =====\n${stripModuleSyntax(raw).trim()}\n`;
});

const bundle = `/*!
 * Pawge Core Runtime (Page Perception + Platform Walker + Overlay)
 */
(function (global) {
  'use strict';

${chunks.join('\n')}

  const api = {
    PagePerception,
    scanPage,
    PageWalker,
    BehaviourBrain,
    PerceptionOverlay,
    createPageWorld,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.PawgeCore = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
`;

const distDir = path.join(rootDir, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const devFile = path.join(distDir, 'pawge-core.js');
const minFile = path.join(distDir, 'pawge-core.min.js');
const minBundle = '/*! Pawge Core Runtime */\n' + lightMinify(bundle);

fs.writeFileSync(devFile, bundle, 'utf8');
fs.writeFileSync(minFile, minBundle, 'utf8');

console.log(`Core Dev   : dist/pawge-core.js (${(Buffer.byteLength(bundle) / 1024).toFixed(2)} KB | gzip ${(zlib.gzipSync(bundle, { level: 9 }).length / 1024).toFixed(2)} KB)`);
console.log(`Core Min   : dist/pawge-core.min.js (${(Buffer.byteLength(minBundle) / 1024).toFixed(2)} KB | gzip ${(zlib.gzipSync(minBundle, { level: 9 }).length / 1024).toFixed(2)} KB)`);

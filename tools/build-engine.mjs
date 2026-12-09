/**
 * 纯通用木偶引擎构建脚本（不含任何具体宠物数据）
 * 输出：
 *   dist/pet-engine.js       （开发版）
 *   dist/pet-engine.min.js   （生产压缩版）
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const engineFiles = [
  'packages/puppet/src/physics.js',
  'packages/puppet/src/poses.js',
  'packages/puppet/src/core.js',
  'packages/puppet/src/renderer-svg.js',
  'packages/puppet/src/index.js',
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
    .map((line) => line.replace(/(^|\s)\/\/.*$/, '').trim())
    .filter(Boolean)
    .join('\n');
}

const chunks = engineFiles.map((rel) => {
  const raw = fs.readFileSync(path.join(rootDir, rel), 'utf8');
  return `// ===== ${rel} =====\n${stripModuleSyntax(raw).trim()}\n`;
});

const bundle = `/*!
 * Pet Puppet Runtime Engine (Generic, Zero Dependencies)
 * Load any *.petpack.json via PetPuppet.createPetPuppet(el, petPack)
 */
(function (global) {
  'use strict';

${chunks.join('\n')}

  const api = {
    createPetPuppet,
    PetPuppetEngine,
    SvgPuppetRenderer,
    SpringValue,
    PhysicsChain,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.PetPuppet = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
`;

const distDir = path.join(rootDir, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const devFile = path.join(distDir, 'pet-engine.js');
const minFile = path.join(distDir, 'pet-engine.min.js');
const minBundle = '/*! Pet Puppet Runtime Engine */\n' + lightMinify(bundle);

fs.writeFileSync(devFile, bundle, 'utf8');
fs.writeFileSync(minFile, minBundle, 'utf8');

console.log(`Engine Dev : dist/pet-engine.js (${(Buffer.byteLength(bundle) / 1024).toFixed(2)} KB | gzip ${(zlib.gzipSync(bundle, { level: 9 }).length / 1024).toFixed(2)} KB)`);
console.log(`Engine Min : dist/pet-engine.min.js (${(Buffer.byteLength(minBundle) / 1024).toFixed(2)} KB | gzip ${(zlib.gzipSync(minBundle, { level: 9 }).length / 1024).toFixed(2)} KB)`);

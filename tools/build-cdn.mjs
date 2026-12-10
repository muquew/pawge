/**
 * Pawge 对外单文件底座构建脚本（零依赖，可直接在任意网页 <script> 或 file:// 引入）
 * 输出：
 *   dist/pawge.js       （开发版，保留完整可读结构与注释）
 *   dist/pawge.min.js   （生产压缩版，零外部依赖）
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const puppetFiles = [
  'packages/puppet/src/physics.js',
  'packages/puppet/src/poses.js',
  'packages/puppet/src/core.js',
  'packages/puppet/src/renderer-svg.js',
  'packages/puppet/src/index.js',
];

const coreFiles = [
  'packages/core/src/perception.js',
  'packages/core/src/walker.js',
  'packages/core/src/brain.js',
  'packages/core/src/overlay.js',
  'packages/core/src/index.js',
];

const cdnFiles = [
  'packages/cdn/src/index.js',
];

function stripModuleSyntax(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+\{[^}]*\}\s+from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/\bexport\s+(class|function|const|let|var)\s+/g, '$1 ');
}

function readChunks(files) {
  return files
    .map((rel) => {
      const raw = fs.readFileSync(path.join(rootDir, rel), 'utf8');
      return `// ===== ${rel} =====\n${stripModuleSyntax(raw).trim()}\n`;
    })
    .join('\n');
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

const bundle = `/*!
 * Pawge Public Single-File Runtime (Puppet + Page Perception + Walker + BehaviourBrain + Auto-Mount)
 */
(function (global) {
  'use strict';

  const PetPuppet = (function () {
${readChunks(puppetFiles)}
    return {
      createPetPuppet,
      PetPuppetEngine,
      SvgPuppetRenderer,
      SpringValue,
      PhysicsChain,
    };
  })();

  const PawgeCore = (function () {
${readChunks(coreFiles)}
    return {
      PagePerception,
      scanPage,
      PageWalker,
      BehaviourBrain,
      PerceptionOverlay,
      createPageWorld,
    };
  })();

  const Pawge = (function () {
    const { createPetPuppet, PetPuppetEngine, SvgPuppetRenderer, SpringValue, PhysicsChain } = PetPuppet;
    const { createPageWorld, PagePerception, scanPage, PageWalker, BehaviourBrain, PerceptionOverlay } = PawgeCore;
${readChunks(cdnFiles)}
    return {
      mount,
      getInstances,
      destroyAll,
      createPetPuppet,
      createPageWorld,
      PetPuppetEngine,
      SvgPuppetRenderer,
      SpringValue,
      PhysicsChain,
      PagePerception,
      scanPage,
      PageWalker,
      BehaviourBrain,
      PerceptionOverlay,
    };
  })();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Pawge;
  } else {
    global.Pawge = Pawge;
  }
})(typeof window !== 'undefined' ? window : globalThis);
`;

const minBundle = '/*! Pawge Runtime */\n' + lightMinify(bundle);

// 语法自检：确保开发版与压缩版均可被 JS 引擎完整解析
new vm.Script(bundle, { filename: 'dist/pawge.js' });
new vm.Script(minBundle, { filename: 'dist/pawge.min.js' });

const distDir = path.join(rootDir, 'dist');
fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(path.join(distDir, 'pawge.js'), bundle, 'utf8');
fs.writeFileSync(path.join(distDir, 'pawge.min.js'), minBundle, 'utf8');

console.log(`CDN Dev    : dist/pawge.js (${(Buffer.byteLength(bundle) / 1024).toFixed(2)} KB | gzip ${(zlib.gzipSync(bundle, { level: 9 }).length / 1024).toFixed(2)} KB)`);
console.log(`CDN Min    : dist/pawge.min.js (${(Buffer.byteLength(minBundle) / 1024).toFixed(2)} KB | gzip ${(zlib.gzipSync(minBundle, { level: 9 }).length / 1024).toFixed(2)} KB)`);

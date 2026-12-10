/**
 * Pawge Core 页面感知与平台控制模块构建脚本
 * 输出：
 *   dist/pawge-core.js       （开发版）
 *   dist/pawge-core.min.js   （生产压缩版，支持 file:// 与 HTTP 无构建依赖引入）
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT_DIR } from '../lib/paths.mjs';
import { lightMinify, readChunks } from '../lib/pawge-bundle.mjs';

const coreFiles = [
  'packages/core/src/perception.js',
  'packages/core/src/walker.js',
  'packages/core/src/brain.js',
  'packages/core/src/overlay.js',
  'packages/core/src/index.js',
];

const chunks = readChunks(ROOT_DIR, coreFiles);

const bundle = `/*!
 * Pawge Core Runtime (Page Perception + Platform Walker + Overlay)
 */
(function (global) {
  'use strict';

${chunks}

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

const distDir = path.join(ROOT_DIR, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const devFile = path.join(distDir, 'pawge-core.js');
const minFile = path.join(distDir, 'pawge-core.min.js');
const minBundle = '/*! Pawge Core Runtime */\n' + lightMinify(bundle);

fs.writeFileSync(devFile, bundle, 'utf8');
fs.writeFileSync(minFile, minBundle, 'utf8');

console.log(`Core Dev   : dist/pawge-core.js (${(Buffer.byteLength(bundle) / 1024).toFixed(2)} KB | gzip ${(zlib.gzipSync(bundle, { level: 9 }).length / 1024).toFixed(2)} KB)`);
console.log(`Core Min   : dist/pawge-core.min.js (${(Buffer.byteLength(minBundle) / 1024).toFixed(2)} KB | gzip ${(zlib.gzipSync(minBundle, { level: 9 }).length / 1024).toFixed(2)} KB)`);

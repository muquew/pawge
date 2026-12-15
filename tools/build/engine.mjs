/**
 * 纯通用木偶引擎构建脚本（不含任何具体宠物数据）
 * 输出：
 *   dist/pet-engine.js       （开发版）
 *   dist/pet-engine.min.js   （生产压缩版）
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT_DIR } from '../lib/paths.mjs';
import { PUPPET_FILES, assembleI18nRuntime, lightMinify, readChunks } from '../lib/pawge-bundle.mjs';

const bundle = `/*!
 * Pet Puppet Runtime Engine (Generic, Zero Dependencies)
 * Load any *.petpack.json via PetPuppet.createPetPuppet(el, petPack)
 */
(function (global) {
  'use strict';

${assembleI18nRuntime(ROOT_DIR, ['puppet'])}

${readChunks(ROOT_DIR, PUPPET_FILES)}

  const api = {
    createPetPuppet,
    createPixelPet,
    PetPuppetEngine,
    SvgPuppetRenderer,
    PixelPuppetRenderer,
    PixelPuppetActor,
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

const distDir = path.join(ROOT_DIR, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const devFile = path.join(distDir, 'pet-engine.js');
const minFile = path.join(distDir, 'pet-engine.min.js');
const minBundle = '/*! Pet Puppet Runtime Engine */\n' + lightMinify(bundle);

fs.writeFileSync(devFile, bundle, 'utf8');
fs.writeFileSync(minFile, minBundle, 'utf8');

console.log(`Engine Dev : dist/pet-engine.js (${(Buffer.byteLength(bundle) / 1024).toFixed(2)} KB | gzip ${(zlib.gzipSync(bundle, { level: 9 }).length / 1024).toFixed(2)} KB)`);
console.log(`Engine Min : dist/pet-engine.min.js (${(Buffer.byteLength(minBundle) / 1024).toFixed(2)} KB | gzip ${(zlib.gzipSync(minBundle, { level: 9 }).length / 1024).toFixed(2)} KB)`);

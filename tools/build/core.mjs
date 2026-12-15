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
import { CORE_FILES, assembleI18nRuntime, lightMinify, readChunks } from '../lib/pawge-bundle.mjs';

const chunks = readChunks(ROOT_DIR, CORE_FILES);

const bundle = `/*!
 * Pawge Core Runtime (Page Perception + Platform Walker + Overlay)
 */
(function (global) {
  'use strict';

${assembleI18nRuntime(ROOT_DIR, ['core'])}

${chunks}

  const api = {
    PagePerception,
    scanPage,
    PageWalker,
    PixelWalker,
    BehaviourBrain,
    PerceptionOverlay,
    SpeechBubble,
    PixelSkillPerformer,
    sampleElementColor,
    createPageWorld,
    createPixelWorld,
    createWorld,
    resolveWorldStrategy,
    WORLD_STRATEGIES,
    inferMaterial,
    resolveReaction,
    applyEffects,
    project,
    GENERIC_SKILLS,
    playPageSkill,
    pageSkillSuitability,
    PAGE_INTERACTIONS,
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

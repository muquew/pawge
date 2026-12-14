/**
 * Generic 2D skeletal runtime build (no pet data inside).
 * Output:
 *   dist/pawge-rig.js      (dev)
 *   dist/pawge-rig.min.js  (min)
 * Browser global: PawgeRig; CommonJS: module.exports.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT_DIR } from '../lib/paths.mjs';
import { RIG_FILES, lightMinify, readChunks } from '../lib/pawge-bundle.mjs';

const bundle = `/*!
 * Pawge rig — generic 2D skeletal runtime (zero dependencies)
 * PawgeRig.createRigPet(el, petPack)
 */
(function (global) {
  'use strict';

${readChunks(ROOT_DIR, RIG_FILES)}

  const api = {
    createRigPet,
    RigPet,
    Skeleton,
    Animation,
    AnimationState,
    IkConstraint,
    PhysicsConstraint,
    SvgRigRenderer,
    parseSkinPath,
    bindSkinPath,
    deformSkinPath,
    easeFn,
    EASE_NAMES,
    ART_TAGS,
    ACTION_FALLBACKS,
    REQUIRED_ACTIONS,
    CONTRACT_EXPRESSIONS,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.PawgeRig = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
`;

const distDir = path.join(ROOT_DIR, 'dist');
fs.mkdirSync(distDir, { recursive: true });
const minBundle = '/*! Pawge rig */\n' + lightMinify(bundle);
fs.writeFileSync(path.join(distDir, 'pawge-rig.js'), bundle, 'utf8');
fs.writeFileSync(path.join(distDir, 'pawge-rig.min.js'), minBundle, 'utf8');

const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(2);
const gz = (s) => (zlib.gzipSync(s, { level: 9 }).length / 1024).toFixed(2);
console.log(`Rig Dev    : dist/pawge-rig.js (${kb(bundle)} KB | gzip ${gz(bundle)} KB)`);
console.log(`Rig Min    : dist/pawge-rig.min.js (${kb(minBundle)} KB | gzip ${gz(minBundle)} KB)`);

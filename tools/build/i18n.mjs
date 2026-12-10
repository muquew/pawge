/**
 * Pawge 多语言应用端打包与单一源一致性校验工具
 * - `node tools/build/i18n.mjs`          校验 locales/ 并生成 dist/i18n/{site,studio}.js
 * - `node tools/build/i18n.mjs --check`  仅校验全仓 locales/、占位符及 HTML 零中文泄露（不写入）
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { ROOT_DIR } from '../lib/paths.mjs';
import { loadValidatedI18n } from '../lib/i18n.mjs';
import { assembleI18nRuntime, lightMinify } from '../lib/pawge-bundle.mjs';

const isCheck = process.argv.includes('--check');
const info = loadValidatedI18n(ROOT_DIR);

if (isCheck) {
  console.log(
    `[OK] i18n 单一源校验通过 (${info.locales.length} 种语言 × ${Object.keys(info.dicts).length} 个命名空间，共 ${info.totalKeys} 个词条)`
  );
  process.exit(0);
}

const outDir = path.join(ROOT_DIR, 'dist', 'i18n');
fs.mkdirSync(outDir, { recursive: true });

for (const appName of ['site', 'studio']) {
  const bundle = `/*!
 * Pawge App i18n Runtime + "${appName}" Slice
 */
(function (global) {
  'use strict';

${assembleI18nRuntime(ROOT_DIR, [appName], { bindAppNs: appName })}

  global.PAWGE_I18N = pawgeI18nApp;
})(typeof window !== 'undefined' ? window : globalThis);
`;
  const minBundle = `/*! Pawge i18n (${appName}) */\n` + lightMinify(bundle);
  new vm.Script(bundle, { filename: `dist/i18n/${appName}.js` });
  new vm.Script(minBundle, { filename: `dist/i18n/${appName}.min.js` });

  fs.writeFileSync(path.join(outDir, `${appName}.js`), bundle, 'utf8');
  fs.writeFileSync(path.join(outDir, `${appName}.min.js`), minBundle, 'utf8');

  const devKB = (Buffer.byteLength(bundle) / 1024).toFixed(2);
  const gzipKB = (zlib.gzipSync(minBundle, { level: 9 }).length / 1024).toFixed(2);
  console.log(`i18n [${appName.padEnd(6)}] : dist/i18n/${appName}.js (${devKB} KB | min+gzip ${gzipKB} KB)`);
}

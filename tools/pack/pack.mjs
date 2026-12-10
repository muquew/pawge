/**
 * 标准宠物包导出与打包工具（一只宠物 = 一包部件 + 配置）
 * 用法：
 *   node tools/pack/pack.mjs pets/bookmark     # 打包指定宠物
 *   node tools/pack/pack.mjs --all             # 打包 pets/ 下全部正式宠物（跳过 _template）
 *
 * 产物：
 *   dist/packs/<id>.petpack.json  — 标准纯数据宠物包（供外部主程序直接加载）
 *   dist/packs/<id>.petpack.js    — 浏览器本地加载包装
 *   dist/packs/manifest.js        — 宠物包清单（调试台自动发现全部已打包宠物，零硬编码）
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT_DIR } from '../lib/paths.mjs';
import { validatePetPack } from './validate.mjs';

const outDir = path.join(ROOT_DIR, 'dist', 'packs');

function inlineImageAssets(pack, petDir) {
  const cloned = JSON.parse(JSON.stringify(pack));
  for (const items of Object.values(cloned.parts || {})) {
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (item.type === 'image' || item.tag === 'image') {
        const src = item.src ?? item.href;
        if (src && !src.startsWith('data:') && !src.startsWith('http')) {
          const abs = path.resolve(petDir, src);
          const ext = path.extname(abs).slice(1).toLowerCase();
          const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
          item.src = `data:${mime};base64,${fs.readFileSync(abs).toString('base64')}`;
        }
      }
    }
  }
  return cloned;
}

function packOne(petDirArg) {
  const petDir = path.resolve(ROOT_DIR, petDirArg);
  const manifestPath = path.join(petDir, 'petpack.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`找不到 ${manifestPath}`);
  }
  const rawPack = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const check = validatePetPack(rawPack, petDir);
  if (!check.valid) {
    console.error(`宠物包校验失败 [${petDirArg}]:`);
    check.errors.forEach((e) => console.error(`  - ${e}`));
    process.exit(1);
  }

  const packed = inlineImageAssets(rawPack, petDir);
  // 生产导出包剥离本地调试参考图路径，保持 100% 纯净可移植；调试台加载包装按 apps/studio/ 解析参考图路径
  const devPacked = JSON.parse(JSON.stringify(packed));
  if (typeof devPacked.referenceImage === 'string' && !devPacked.referenceImage.startsWith('data:') && !devPacked.referenceImage.startsWith('http')) {
    const absRef = path.resolve(petDir, devPacked.referenceImage);
    if (fs.existsSync(absRef)) {
      devPacked.referenceImage = path.relative(path.join(ROOT_DIR, 'apps', 'studio'), absRef).split(path.sep).join('/');
    }
  }
  delete packed.referenceImage;

  fs.mkdirSync(outDir, { recursive: true });

  const jsonStr = JSON.stringify(packed);
  const jsonOut = path.join(outDir, `${packed.id}.petpack.json`);
  fs.writeFileSync(jsonOut, jsonStr, 'utf8');

  const jsWrapper = `window.__PET_PACKS__=window.__PET_PACKS__||{};window.__PET_PACKS__[${JSON.stringify(devPacked.id)}]=${JSON.stringify(devPacked)};\n`;
  const jsOut = path.join(outDir, `${packed.id}.petpack.js`);
  fs.writeFileSync(jsOut, jsWrapper, 'utf8');

  const rawKB = (Buffer.byteLength(jsonStr, 'utf8') / 1024).toFixed(2);
  const gzKB = (zlib.gzipSync(jsonStr, { level: 9 }).length / 1024).toFixed(2);
  console.log(`Packed [${packed.id}] (${packed.name}) ✓`);
  console.log(`  JSON : dist/packs/${packed.id}.petpack.json (${rawKB} KB | gzip ${gzKB} KB)`);
  return { id: packed.id, name: packed.name };
}

function writeManifest() {
  fs.mkdirSync(outDir, { recursive: true });
  const jsonFiles = fs.readdirSync(outDir).filter((f) => f.endsWith('.petpack.json')).sort();
  const entries = jsonFiles.map((file) => {
    const data = JSON.parse(fs.readFileSync(path.join(outDir, file), 'utf8'));
    return { id: data.id, name: data.name, script: `${data.id}.petpack.js` };
  });
  const manifestCode =
    `window.__PET_PACK_MANIFEST__=${JSON.stringify(entries)};\n` +
    entries.map((e) => fs.readFileSync(path.join(outDir, e.script), 'utf8')).join('');
  fs.writeFileSync(path.join(outDir, 'manifest.js'), manifestCode, 'utf8');
  console.log(`Updated manifest: dist/packs/manifest.js (${entries.length} pack(s))`);
}

const arg = process.argv[2] || '--all';
if (arg === '--all') {
  const petsRoot = path.join(ROOT_DIR, 'pets');
  const dirs = fs.readdirSync(petsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
    .map((d) => path.join('pets', d.name));
  if (dirs.length === 0) {
    console.error('pets/ 目录下没有可打包的正式宠物');
    process.exit(1);
  }
  dirs.forEach(packOne);
} else {
  packOne(arg);
}
writeManifest();

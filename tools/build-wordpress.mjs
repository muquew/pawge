/**
 * Pawge WordPress 插件构建脚本（packages/adapters/wordpress/dist/）
 * - 自动拷贝仓库当前构建产出的 dist/pawge.min.js 与 dist/packs/bookmark.petpack.json
 * - 组装标准插件目录 packages/adapters/wordpress/dist/pawge/
 * - 生成可分发且跨平台零依赖的标准插件安装包 packages/adapters/wordpress/dist/pawge.zip
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const rootDistDir = path.join(rootDir, 'dist');
const wpPkgDir = path.join(rootDir, 'packages', 'adapters', 'wordpress');
const wpDistDir = path.join(wpPkgDir, 'dist');
const pluginStageDir = path.join(wpDistDir, 'pawge');
const zipOutPath = path.join(wpDistDir, 'pawge.zip');

function ensurePrerequisiteArtifacts() {
  const required = [
    path.join(rootDistDir, 'pawge.min.js'),
    path.join(rootDistDir, 'packs', 'bookmark.petpack.json'),
  ];
  if (required.every((p) => fs.existsSync(p))) return;

  execFileSync(process.execPath, [path.join(rootDir, 'tools', 'pack-pet.mjs'), '--all'], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(rootDir, 'tools', 'build-cdn.mjs')], { stdio: 'inherit' });
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date) {
  const yr = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((yr - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function collectFiles(dir, prefix) {
  const entries = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const abs = path.join(dir, item.name);
    const rel = `${prefix}/${item.name}`.replace(/\\/g, '/');
    if (item.isDirectory()) {
      entries.push(...collectFiles(abs, rel));
    } else if (item.isFile()) {
      entries.push({ abs, rel });
    }
  }
  return entries;
}

function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const now = new Date();
  const { dosTime, dosDate } = toDosTimeDate(now);

  for (const entry of entries) {
    const raw = fs.readFileSync(entry.abs);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const nameBuf = Buffer.from(entry.rel, 'utf8');
    const crc = crc32(raw);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // Unix attributes
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localParts.push(local, compressed);
    centralParts.push(central);
    offset += local.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

ensurePrerequisiteArtifacts();

fs.rmSync(wpDistDir, { recursive: true, force: true });
fs.mkdirSync(path.join(pluginStageDir, 'assets', 'packs'), { recursive: true });

fs.copyFileSync(path.join(wpPkgDir, 'src', 'pawge.php'), path.join(pluginStageDir, 'pawge.php'));
fs.copyFileSync(path.join(wpPkgDir, 'src', 'uninstall.php'), path.join(pluginStageDir, 'uninstall.php'));
fs.copyFileSync(path.join(wpPkgDir, 'src', 'readme.txt'), path.join(pluginStageDir, 'readme.txt'));
fs.copyFileSync(path.join(wpPkgDir, 'LICENSE'), path.join(pluginStageDir, 'LICENSE'));

// 严格拷贝仓库当前最新构建产物（不手抄、不外链）
fs.copyFileSync(path.join(rootDistDir, 'pawge.min.js'), path.join(pluginStageDir, 'assets', 'pawge.min.js'));
fs.copyFileSync(path.join(rootDistDir, 'packs', 'bookmark.petpack.json'), path.join(pluginStageDir, 'assets', 'packs', 'bookmark.petpack.json'));

const entries = collectFiles(pluginStageDir, 'pawge');
const zipBuf = buildZipBuffer(entries);
fs.writeFileSync(zipOutPath, zipBuf);

console.log(`WordPress  : packages/adapters/wordpress/dist/pawge.zip (${(zipBuf.length / 1024).toFixed(2)} KB | ${entries.length} files)`);

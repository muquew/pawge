// @ts-check
/**
 * 扩展构建包下载（蓝图 9.5 /extension/）：把 apps/extension 的三个目标打成 zip 放进站点的 /downloads/，
 * 并为每个 zip 生成 .sha256。站点不依赖扩展的代码（DAG：site 只经 SDK 使用 Pawge），这里只搬运它的构建产物；
 * 产物不存在时先构建扩展。zip 用固定时间戳与固定顺序写出，同样的输入总得到同样的字节。
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const TARGETS = ['chromium', 'firefox', 'safari'];
/** DOS 时间戳：1980-01-01 00:00（zip 能表示的最早时刻） */
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

/** @param {string} dir @returns {Promise<string[]>} */
async function listFiles(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/'))
    .sort();
}

/**
 * 最小 zip 写出器（deflate，无扩展字段）
 * @param {ReadonlyArray<{ name: string, data: Buffer }>} files
 */
export function zip(files) {
  /** @type {Buffer[]} */
  const parts = [];
  /** @type {Buffer[]} */
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const packed = deflateRawSync(f.data, { level: 9 });
    const useDeflate = packed.length < f.data.length;
    const body = useDeflate ? packed : f.data;
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // 文件名为 UTF-8
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, body);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(0x031e, 4); // 由 Unix 写出，便于解压时保留普通文件权限
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(useDeflate ? 8 : 0, 10);
    cd.writeUInt16LE(DOS_TIME, 12);
    cd.writeUInt16LE(DOS_DATE, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(body.length, 20);
    cd.writeUInt32LE(f.data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += local.length + name.length + body.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cdBuf, end]);
}

async function main() {
  const here = fileURLToPath(new URL('.', import.meta.url));
  const EXT = resolve(here, '../../extension');
  const OUT = resolve(here, '../dist/downloads');
  if (!TARGETS.every((t) => existsSync(join(EXT, 'dist', t, 'manifest.json')))) {
    const r = spawnSync('pnpm', ['--filter', '@pawge/extension', 'run', 'build'], { stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) throw new Error('扩展构建失败');
  }
  await mkdir(OUT, { recursive: true });
  for (const target of TARGETS) {
    const dir = join(EXT, 'dist', target);
    const folder = `pawge-extension-${target}`;
    const files = await Promise.all((await listFiles(dir)).map(async (rel) => ({ name: `${folder}/${rel}`, data: await readFile(join(dir, rel)) })));
    const archive = zip(files);
    const file = `${folder}.zip`;
    await writeFile(join(OUT, file), archive);
    await writeFile(join(OUT, `${file}.sha256`), `${createHash('sha256').update(archive).digest('hex')}  ${file}\n`);
    process.stdout.write(`downloads/${file}  ${String(files.length)} files, ${String(Math.round(archive.length / 1024))} KB\n`);
  }
}

if (import.meta.url.startsWith('file:') && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

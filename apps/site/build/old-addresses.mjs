// @ts-check
/**
 * 旧地址的跳转页，只在部署正式站点时生成（.github/workflows/pages.yml）：
 * - 0.x 的演示站在 /apps/site/，带到首页；
 * - 1.0 发布前的预览在 /next/ 下，每一页都带到去掉 next/ 的同一页。
 * 一律用相对地址，部署在哪个子路径下都对。带着 # 进来的由脚本接过去，禁用脚本时照样跳转，只是停在页首。
 */
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = 'old-address.js';

/** @param {string} to 相对地址 @param {string} script 脚本的相对地址 */
const page = (to, script) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>Pawge</title>
    <script src="${script}" defer></script>
    <noscript><meta http-equiv="refresh" content="0; url=${to}"></noscript>
  </head>
  <body><p><a href="${to}">This page has moved. <span lang="zh-CN">网页搬到了这里。</span></a></p></body>
</html>
`;

/**
 * @param {string} dist 构建好的站点
 * @returns {Promise<string[]>} 写出的跳转页（相对 dist）
 */
export async function writeOldAddresses(dist) {
  const pages = (await readdir(dist, { recursive: true })).map((f) => f.split(sep).join('/')).filter((f) => f === 'index.html' || f.endsWith('/index.html'));
  /** @type {Map<string, string>} 旧地址 → 新地址（都是相对 dist 的目录，根目录为空串） */
  const moved = new Map([['apps/site/', '']]);
  for (const f of pages) {
    const dir = f.slice(0, -'index.html'.length);
    if (!dir.startsWith('next/') && !moved.has(dir)) moved.set(`next/${dir}`, dir);
  }
  const written = [];
  for (const [from, to] of moved) {
    const up = '../'.repeat(from.split('/').length - 1);
    const file = `${from}index.html`;
    await mkdir(dirname(join(dist, file)), { recursive: true });
    await writeFile(join(dist, file), page(up + to, up + SCRIPT));
    written.push(file);
  }
  await writeFile(join(dist, SCRIPT), "location.replace(document.querySelector('a').href + location.hash);\n");
  return written;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const written = await writeOldAddresses(fileURLToPath(new URL('../dist/', import.meta.url)));
  process.stdout.write(`${String(written.length)} 个旧地址有了跳转页\n`);
}

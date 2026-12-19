// @ts-check
/**
 * 渲染门面与官网用的宠物立绘（真实躯体后端的输出，不另画）：先 `pnpm --filter @pawge/studio build`，
 * 再 `node apps/studio/scripts/render-portraits.mjs`。读 portrait.html 的 window.__pawgePortrait，按清单写 PNG。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(HERE, '../dist');
const REPO = resolve(HERE, '../../..');

/** 清单：输出路径（相对仓库根）→ 查询参数 */
const JOBS = /** @type {Array<[string, Record<string, string | number>]>} */ ([
  ['apps/site/public/images/pets/chameleon.png', { subject: 'chameleon', backend: 'pixel', size: 128, dpr: 1, turn: 0.5 }],
  ['apps/site/public/images/pets/bookmark-wave.png', { subject: 'bookmark', backend: 'rig', size: 220, turn: 0.5, pose: 'wave', expression: 'joy', t: 0.9 }],
  ['apps/site/public/images/pets/chameleon-curious.png', { subject: 'chameleon', backend: 'pixel', size: 128, dpr: 1, turn: 0.5, expression: 'curious', pose: 'look', t: 1 }],
  ['apps/site/public/images/pets/bookmark-vector.png', { subject: 'bookmark', backend: 'vector', size: 160, turn: 0.5, expression: 'happy' }],
  ['apps/site/public/images/pets/bookmark-toon3d.png', { subject: 'bookmark', backend: 'toon3d', size: 160, turn: 0.5, expression: 'happy' }],
  ['apps/site/public/images/pets/bookmark-rig.png', { subject: 'bookmark', backend: 'rig', size: 160, turn: 0.5, expression: 'happy' }],
  ['.github/assets/pet-bookmark.png', { subject: 'bookmark', backend: 'rig', size: 300, turn: 0.5, expression: 'happy' }],
  ['.github/assets/pet-chameleon.png', { subject: 'chameleon', backend: 'pixel', size: 192, dpr: 1, turn: 0.5 }],
  // 扩展控制台里的宠物卡片（apps/extension 构建时拷进 popup/art/）
  ['apps/extension/build/art/bookmark-rig.png', { subject: 'bookmark', backend: 'rig', size: 80, turn: 0.15, expression: 'happy', pad: 4 }],
  ['apps/extension/build/art/bookmark-vector.png', { subject: 'bookmark', backend: 'vector', size: 80, turn: 0.15, expression: 'happy', pad: 4 }],
  ['apps/extension/build/art/bookmark-toon3d.png', { subject: 'bookmark', backend: 'toon3d', size: 80, turn: 0.15, expression: 'happy', pad: 4 }],
  ['apps/extension/build/art/chameleon-pixel.png', { subject: 'chameleon', backend: 'pixel', size: 128, dpr: 1, turn: 0.5, pad: 4 }],
]);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };
const server = createServer(async (req, res) => {
  const path = join(DIST, decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/'));
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[/** @type {keyof typeof TYPES} */ (extname(path))] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
const addr = server.address();
const port = typeof addr === 'object' && addr ? addr.port : 0;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  for (const [out, params] of JOBS) {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    await page.goto(`http://127.0.0.1:${String(port)}/portrait.html?${qs.toString()}`);
    const r = await page.evaluate(() => globalThis.window.__pawgePortrait);
    if (!r) throw new Error(`no portrait for ${out}`);
    const file = join(REPO, out);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(r.png.split(',')[1] ?? '', 'base64'));
    console.log(`${out}  ${String(r.width)}×${String(r.height)}`);
  }
} finally {
  await browser.close();
  server.close();
}

// @ts-check
/**
 * 渲染宠物设定图（pets/<pet>/design/*.png）：每一格都是真实躯体后端的输出，不另画。
 * 先 `pnpm --filter @pawge/studio build`，再 `node apps/studio/scripts/render-design-sheets.mjs [bookmark|chameleon]`。
 * 设定的源头是代码（书签精灵 src/art/design.ts，变色龙 src/art/draw.ts）；改了造型就重跑这个脚本。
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
const FONTS = resolve(REPO, 'apps/site/public/fonts');

/**
 * @typedef {{ q: Record<string, string | number>, label: string }} Cell
 * @typedef {{ file: string, title: string, note: string, cells: Cell[], cell: number, columns: number }} Sheet
 * @typedef {{ id: string, name: string, nameZh: string, palette: Array<[string, string]>, sheets: Sheet[] }} Pet
 */

/** @param {string} id @param {string} backend @param {number} size @param {Record<string, string | number>} q @param {string} label @returns {Cell} */
const cell = (id, backend, size, q, label) => ({ q: { subject: id, backend, size, ...q }, label });

const BOOKMARK_POSES = ['idle', 'walk', 'run', 'jump', 'sit', 'read', 'sleep', 'wave', 'cheer', 'climb', 'hang', 'dragged', 'x-adjustClip', 'x-standInCard', 'x-curlSleep', 'x-pageTurn'];
const BOOKMARK_EXPRESSIONS = ['neutral', 'happy', 'joy', 'curious', 'focused', 'surprised', 'shy', 'sleepy', 'annoyed', 'sad', 'dizzy', 'love', 'x-proud', 'x-squint'];
const CHAMELEON_POSES = ['idle', 'walk', 'run', 'jump', 'sit', 'sleep', 'climb', 'hang', 'dragged', 'cheer', 'x-tongueShot', 'x-camoFreeze', 'x-eyeSwivel', 'x-tailHang'];
const CHAMELEON_EXPRESSIONS = ['neutral', 'happy', 'joy', 'curious', 'focused', 'surprised', 'shy', 'sleepy', 'annoyed', 'sad', 'dizzy', 'love', 'x-sneaky', 'x-blep'];

/** 动作要停在有表演的那一刻 */
const POSE_T = /** @type {Record<string, number>} */ ({ walk: 0.35, run: 0.2, jump: 0.35, wave: 0.9, cheer: 0.5, read: 1.2, sit: 1.5, sleep: 1.5, climb: 0.4, hang: 0.8, dragged: 0.6, 'x-adjustClip': 0.9, 'x-pageTurn': 0.8, 'x-tongueShot': 0.3, 'x-camoFreeze': 0.8, 'x-eyeSwivel': 0.6, 'x-tailHang': 0.8 });

/** @type {Pet[]} */
const PETS = [
  {
    id: 'bookmark',
    name: 'Bookmark Sprite',
    nameZh: '书签精灵',
    palette: [
      ['base', '#FBF6EE'],
      ['shade', '#E8DAC4'],
      ['outline', '#2A2420'],
      ['accent', '#DF4A2F'],
      ['brass', '#C89A46'],
    ],
    sheets: [
      {
        file: '01-turnaround.png',
        title: 'Turnaround',
        note: '纸签 + 一笔墨线四肢。三处记号：左上折角、黄铜回形针、右上朱红丝带与腰间小印。',
        cell: 300,
        columns: 4,
        cells: [
          cell('bookmark', 'rig', 300, { turn: 0, expression: 'neutral' }, 'front'),
          cell('bookmark', 'rig', 300, { turn: 0.5, expression: 'neutral' }, '3/4'),
          cell('bookmark', 'rig', 300, { turn: 1, expression: 'neutral' }, 'side'),
          cell('bookmark', 'rig', 300, { turn: 0.5, facing: -1, expression: 'neutral' }, '3/4 · mirrored'),
        ],
      },
      {
        file: '02-expressions.png',
        title: 'Expressions',
        note: '豆豆眼 + 一道嘴。表情靠眼形、眉、嘴与腮红四件，缩到 80 px 仍能读出。',
        cell: 190,
        columns: 7,
        cells: BOOKMARK_EXPRESSIONS.map((e) => cell('bookmark', 'rig', 190, { turn: 0, expression: e }, e)),
      },
      {
        file: '03-poses.png',
        title: 'Poses',
        note: '纸签是身体，折痕是腰。动作靠折痕弯曲、四肢与丝带的跟随来表演。',
        cell: 200,
        columns: 8,
        cells: BOOKMARK_POSES.map((p) => cell('bookmark', 'rig', 200, { turn: 0.5, pose: p, t: POSE_T[p] ?? 0.6, expression: p === 'sleep' || p === 'x-curlSleep' ? 'sleepy' : 'happy' }, p)),
      },
      {
        file: '04-skins.png',
        title: 'Three bodies, one design',
        note: '同一份几何驱动三套躯体：2D 骨骼（默认）、程序化矢量、3D 平面化。',
        cell: 300,
        columns: 3,
        cells: [
          cell('bookmark', 'rig', 300, { turn: 0.5, expression: 'happy' }, 'rig · default'),
          cell('bookmark', 'vector', 300, { turn: 0.5, expression: 'happy' }, 'vector'),
          cell('bookmark', 'toon3d', 300, { turn: 0.5, expression: 'happy' }, 'toon3d'),
        ],
      },
    ],
  },
  {
    id: 'chameleon',
    name: 'Pixel Chameleon',
    nameZh: '像素变色龙',
    palette: [
      ['base', '#52B068'],
      ['shade', '#2D7B6A'],
      ['outline', '#173837'],
      ['accent', '#D9E56B'],
      ['iris', '#E7A83A'],
      ['tongue', '#E2547A'],
    ],
    sheets: [
      {
        file: '01-sizes.png',
        title: 'One sprite, any size',
        note: '72 × 72 逐像素手绘，只做整数倍放大。剪影三件：头盔冠、卷尾、会转的大眼。',
        cell: 256,
        columns: 3,
        cells: [
          cell('chameleon', 'pixel', 64, { dpr: 1, expression: 'neutral' }, '1×'),
          cell('chameleon', 'pixel', 128, { dpr: 1, expression: 'happy' }, '2×'),
          cell('chameleon', 'pixel', 256, { dpr: 1, expression: 'neutral' }, '4×'),
        ],
      },
      {
        file: '02-expressions.png',
        title: 'Expressions',
        note: '大眼就是脸：眼睑、瞳孔大小与朝向、嘴形、腮红。远侧那只小眼独立转动。',
        cell: 192,
        columns: 7,
        cells: CHAMELEON_EXPRESSIONS.map((e) => cell('chameleon', 'pixel', 192, { dpr: 1, expression: e }, e)),
      },
      {
        file: '03-poses.png',
        title: 'Poses',
        note: '躯干是一整块精灵，动作靠头、腿的步态剪切、卷尾、舌头与伪装来表演。',
        cell: 192,
        columns: 7,
        cells: CHAMELEON_POSES.map((p) => cell('chameleon', 'pixel', 192, { dpr: 1, pose: p, t: POSE_T[p] ?? 0.6, expression: p === 'sleep' ? 'sleepy' : p === 'cheer' ? 'joy' : 'neutral' }, p)),
      },
    ],
  },
];

/** @param {string} s */
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
  const path = url.startsWith('/__fonts/') ? join(FONTS, url.slice('/__fonts/'.length)) : join(DIST, url);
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
const origin = `http://127.0.0.1:${String(port)}`;

const only = process.argv[2];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  for (const pet of PETS) {
    if (only && pet.id !== only) continue;
    const palette = pet.palette;
    for (const sheet of pet.sheets) {
      /** @type {Array<{ src: string, label: string, w: number, h: number }>} */
      const shots = [];
      for (const c of sheet.cells) {
        const qs = new URLSearchParams(Object.entries(c.q).map(([k, v]) => [k, String(v)]));
        await page.goto(`${origin}/portrait.html?${qs.toString()}`);
        const r = await page.evaluate(() => globalThis.window.__pawgePortrait);
        if (!r) throw new Error(`no portrait: ${qs.toString()}`);
        shots.push({ src: r.png, label: c.label, w: r.width, h: r.height });
      }
      const note = sheet.note;
      const width = 1600;
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Inter; src: url(${origin}/__fonts/inter-var-latin.woff2) format('woff2'); font-weight: 100 900; }
@font-face { font-family: Display; src: url(${origin}/__fonts/source-serif-display-black-latin.woff2) format('woff2'); font-weight: 900; }
* { box-sizing: border-box; }
body { margin: 0; background: #F7F6F4; color: #1C1A19; font: 15px/1.5 Inter, 'WenQuanYi Zen Hei', sans-serif; width: ${String(width)}px; }
header { display: flex; justify-content: space-between; align-items: flex-end; padding: 56px 64px 28px; border-bottom: 1px solid #1C1A1922; }
h1 { margin: 0; font: 900 44px/1 Display, serif; letter-spacing: -0.01em; }
h1 small { font: 600 18px/1 Inter, 'WenQuanYi Zen Hei', sans-serif; margin-left: 14px; color: #6B6560; letter-spacing: 0; }
.sheet { margin-top: 10px; font-weight: 600; color: #6B6560; text-transform: uppercase; letter-spacing: 0.08em; font-size: 13px; }
.swatches { display: flex; gap: 18px; }
.sw { display: flex; flex-direction: column; align-items: center; gap: 6px; font-size: 12px; color: #6B6560; font-variant-numeric: tabular-nums; }
.sw i { width: 44px; height: 44px; border-radius: 10px; box-shadow: inset 0 0 0 1px #1C1A1926; }
.note { padding: 18px 64px 0; color: #45403C; font-size: 16px; }
.grid { display: grid; grid-template-columns: repeat(${String(sheet.columns)}, 1fr); gap: 8px 12px; padding: 28px 64px 56px; }
figure { margin: 0; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; }
figure .stage { display: flex; align-items: flex-end; justify-content: center; height: ${String(Math.round(sheet.cell * 1.18))}px; width: 100%; border-bottom: 1px solid #1C1A1918; }
figure img { max-width: 100%; max-height: 100%; image-rendering: ${pet.id === 'chameleon' ? 'pixelated' : 'auto'}; }
figcaption { margin-top: 8px; font-size: 13px; color: #6B6560; font-variant-numeric: tabular-nums; }
</style></head><body>
<header><div><h1>${esc(pet.name)}<small>${esc(pet.nameZh)}</small></h1><div class="sheet">${esc(sheet.file.slice(0, 2))} · ${esc(sheet.title)}</div></div>
<div class="swatches">${palette.map(([n, c]) => `<div class="sw"><i style="background:${c}"></i>${esc(n)}<br>${esc(c)}</div>`).join('')}</div></header>
${note ? `<p class="note">${esc(note)}</p>` : ''}
<div class="grid">${shots.map((s) => `<figure><div class="stage"><img src="${s.src}" width="${String(Math.round(s.w / 2))}" height="${String(Math.round(s.h / 2))}" style="width:auto;height:auto;max-height:${String(Math.round(sheet.cell * 1.15))}px"></div><figcaption>${esc(s.label)}</figcaption></figure>`).join('')}</div>
</body></html>`;
      await page.setViewportSize({ width, height: 600 });
      await page.goto(`${origin}/__blank`);
      await page.setContent(html, { waitUntil: 'networkidle' });
      await page.evaluate(() => globalThis.document.fonts.ready);
      const file = join(REPO, 'pets', pet.id, 'design', sheet.file);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, await page.screenshot({ fullPage: true, type: 'png' }));
      console.log(`pets/${pet.id}/design/${sheet.file}`);
    }
  }
} finally {
  await browser.close();
  server.close();
}

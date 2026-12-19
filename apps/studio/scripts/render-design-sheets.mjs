// @ts-check
/**
 * 渲染宠物设定图（pets/<pet>/design/*.png）：每一格都是真实躯体后端的输出，不另画。
 * 先 `pnpm --filter @pawge/studio build`，再 `node apps/studio/scripts/render-design-sheets.mjs [bookmark|chameleon]`。
 * 设定的源头是代码（书签精灵 src/art/paper.ts，变色龙 src/art/draw.ts）；改了造型就重跑这个脚本。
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

/**
 * @typedef {{ q: Record<string, string | number>, label: string }} Cell
 * @typedef {{ file: string, title: string, note: string, cells: Cell[], cell: number, columns: number }} Sheet
 * @typedef {{ id: string, name: string, nameZh: string, pixel: boolean, palette: Array<[string, string]>, sheets: Sheet[] }} Pet
 */

/**
 * 一格：矢量躯体按站高 size 出图（2 倍像素）；像素躯体按原生分辨率出图（1 美术像素 = 1 图像像素），排版时整数倍放大。
 * @param {string} id @param {string} backend @param {number} size @param {Record<string, string | number>} q @param {string} label @returns {Cell}
 */
const cell = (id, backend, size, q, label) => ({ q: { subject: id, backend, size, ...q }, label });

const BOOKMARK_POSES = ['idle', 'walk', 'run', 'jump', 'sit', 'read', 'sleep', 'wave', 'cheer', 'climb', 'hang', 'dragged', 'x-adjustClip', 'x-standInCard', 'x-curlSleep', 'x-pageTurn'];
/** 变色龙的身子是一整块精灵，常规动作彼此只差腿和头；设定图只放读得出区别的几个 */
const CHAMELEON_POSES = ['idle', 'walk', 'sleep', 'cheer', 'x-tongueShot', 'x-camoFreeze', 'x-eyeSwivel', 'x-tailHang'];
const EXPRESSIONS = ['neutral', 'happy', 'joy', 'curious', 'focused', 'surprised', 'shy', 'sleepy', 'annoyed', 'sad', 'dizzy', 'love'];

/** 动作要停在有表演的那一刻 */
const POSE_T = /** @type {Record<string, number>} */ ({ walk: 0.35, run: 0.2, jump: 0.35, wave: 0.7, cheer: 0.775, read: 1.2, sit: 1.5, sleep: 1.5, climb: 0.816, hang: 3.0, dragged: 0.6, 'x-adjustClip': 0.9, 'x-pageTurn': 0.8, 'x-tongueShot': 0.36, 'x-camoFreeze': 0.8, 'x-eyeSwivel': 0.6, 'x-tailHang': 0.8 });
/**
 * 需要场景件才读得懂的姿态：插在卡片里的那张卡片、尾巴勾住的卡片下沿。
 * 书签精灵吊在自己的丝线上，线头那枚铜钉已经说明了，不再加道具。
 */
const PROPS = /** @type {Record<string, string>} */ ({ 'x-standInCard': 'card', 'x-tailHang': 'ledge' });

/** 格子下的名字：给人看的英文 + 中文，不放代码里的标识符 */
const NAMES = /** @type {Record<string, [string, string]>} */ ({
  idle: ['Idle', '待机'],
  walk: ['Walk', '走'],
  run: ['Run', '跑'],
  jump: ['Jump', '跳'],
  sit: ['Sit', '坐'],
  read: ['Read', '读书'],
  sleep: ['Sleep', '睡觉'],
  wave: ['Wave', '挥手'],
  cheer: ['Cheer', '欢呼'],
  climb: ['Climb', '攀爬'],
  hang: ['Hang', '吊在丝线上'],
  dragged: ['Picked up', '被拎起来'],
  'x-adjustClip': ['Tug the thread', '理一理丝线'],
  'x-standInCard': ['Tucked in a card', '插在卡片里'],
  'x-curlSleep': ['Rolled up', '卷起来睡'],
  'x-pageTurn': ['Page turn', '翻个面'],
  'x-tongueShot': ['Tongue shot', '弹舌'],
  'x-camoFreeze': ['Camouflage', '伪装'],
  'x-eyeSwivel': ['Look around', '转眼找'],
  'x-tailHang': ['Tail hang', '尾巴倒挂'],
  neutral: ['Neutral', '平静'],
  happy: ['Happy', '开心'],
  joy: ['Joy', '大笑'],
  curious: ['Curious', '好奇'],
  focused: ['Focused', '专注'],
  surprised: ['Surprised', '吃惊'],
  shy: ['Shy', '害羞'],
  sleepy: ['Sleepy', '犯困'],
  annoyed: ['Annoyed', '不耐烦'],
  sad: ['Sad', '难过'],
  dizzy: ['Dizzy', '晕'],
  love: ['Love', '喜欢'],
  'x-proud': ['Proud', '得意'],
  'x-squint': ['Squint', '眯眼'],
  'x-sneaky': ['Sneaky', '偷瞄'],
  'x-blep': ['Blep', '吐舌头'],
});
/** 卡片道具：卡片上沿压住宠物被藏起来的那条线（画布底边往上这么多 CSS 像素），卡身往下伸这么深 */
const CARD_LIP = 7;
const CARD_DEPTH = 46;
/** 卡片下沿：尾巴勾住的那条边落在图上沿往下这么多像素 */
const LEDGE_LIP = 12;
const poseFace = (/** @type {string} */ p) => (p === 'sleep' || p === 'x-curlSleep' ? 'sleepy' : p === 'cheer' ? 'joy' : p === 'read' || p === 'x-pageTurn' ? 'focused' : 'happy');

/** @type {Pet[]} */
const PETS = [
  {
    id: 'bookmark',
    name: 'Bookmark sprite',
    nameZh: '书签精灵',
    pixel: false,
    palette: [
      ['base', '#F7F0E3'],
      ['shade', '#E3D3BA'],
      ['outline', '#2C2522'],
      ['thread', '#D4412B'],
    ],
    sheets: [
      {
        file: '01-sizes.png',
        title: 'One design, any size',
        note: '一张米白纸签，顶上打孔穿一根朱红丝线；身体就是纸，四肢是一笔墨线。代码画的矢量，48 px 到 300 px 都是同一套几何。',
        cell: 300,
        columns: 4,
        cells: [
          cell('bookmark', 'vector', 48, { turn: 0.5, expression: 'happy' }, '48 px'),
          cell('bookmark', 'vector', 96, { turn: 0.5, expression: 'happy' }, '96 px'),
          cell('bookmark', 'vector', 192, { turn: 0.5, expression: 'neutral' }, '192 px'),
          cell('bookmark', 'vector', 300, { turn: 0.5, facing: -1, expression: 'curious' }, '300 px · mirrored'),
        ],
      },
      {
        file: '02-expressions.png',
        title: 'Expressions',
        note: '两颗墨点眼、一道嘴、两团腮红。表情只靠这四样，缩到 48 px 仍然读得出。',
        cell: 170,
        columns: 7,
        cells: EXPRESSIONS.concat(['x-proud', 'x-squint']).map((e) => cell('bookmark', 'vector', 170, { turn: 0, expression: e }, e)),
      },
      {
        file: '03-poses.png',
        title: 'Poses',
        note: '纸签会弯：走路时上半截前倾；睡觉时侧躺，两腿并成燕尾，或者整张卷成纸卷；吊起来就挂在自己那根丝线上。手臂是一根等宽的纸条，肘弯是圆角，末端一只小手。',
        cell: 170,
        columns: 8,
        cells: BOOKMARK_POSES.map((p) => cell('bookmark', 'vector', 170, { turn: 0.5, pose: p, t: POSE_T[p] ?? 0.6, expression: poseFace(p) }, p)),
      },
    ],
  },
  {
    id: 'chameleon',
    name: 'Pixel chameleon',
    nameZh: '像素变色龙',
    pixel: true,
    palette: [
      ['base', '#74AB68'],
      ['shade', '#3E7660'],
      ['outline', '#2C2522'],
      ['accent', '#F2E7C3'],
      ['iris', '#F6C43C'],
      ['tongue', '#DE5A4C'],
    ],
    sheets: [
      {
        file: '01-sizes.png',
        title: 'One sprite, any size',
        note: '约 32 个像素高的原生像素画，一个美术像素至少画成 2 × 2，只做整数倍放大。认得出的三样：头盔冠、卷尾、一只会转的炮塔眼。',
        cell: 256,
        columns: 3,
        cells: [
          cell('chameleon', 'pixel', 64, { dpr: 1, pad: 2, k: 1, expression: 'neutral' }, '64 px · 2×'),
          cell('chameleon', 'pixel', 64, { dpr: 1, pad: 2, k: 2, expression: 'happy' }, '128 px · 4×'),
          cell('chameleon', 'pixel', 64, { dpr: 1, pad: 2, k: 4, expression: 'curious' }, '256 px · 8×'),
        ],
      },
      {
        file: '02-expressions.png',
        title: 'Expressions',
        note: '大眼就是脸：眼睑、瞳孔大小与朝向、嘴形、腮红。远侧那只小眼自己转。',
        cell: 180,
        columns: 7,
        cells: EXPRESSIONS.concat(['x-sneaky', 'x-blep']).map((e) => cell('chameleon', 'pixel', 64, { dpr: 1, pad: 2, k: 2, expression: e }, e)),
      },
      {
        file: '03-poses.png',
        title: 'Poses',
        note: '每个动作有自己的剪影：欢呼时后腿站起来，睡觉时压成一条，伪装时贴平拉长，弹射吐舌前先往后缩。',
        cell: 180,
        columns: 4,
        cells: CHAMELEON_POSES.map((p) => cell('chameleon', 'pixel', 64, { dpr: 1, pad: 2, k: 3, pose: p, t: POSE_T[p] ?? 0.6, expression: poseFace(p), ...(p === 'x-tongueShot' ? { tongue: 34 } : {}) }, p)),
      },
    ],
  },
];

/** @param {string} s */
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** 中文小字：与 render-promo.mjs 一样，设 PAWGE_FILM_SANS_ZH=<Noto Sans SC 路径> 时用它，否则退回系统黑体 */
const SANS_ZH = process.env['PAWGE_FILM_SANS_ZH'];
const TYPES = { '.ttf': 'font/ttf', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
  const path = url.startsWith('/__fonts/')
    ? join(REPO, 'apps/site/fonts', url.slice(9))
    : url.startsWith('/__sitefonts/')
      ? join(REPO, 'apps/site/public/fonts', url.slice(13))
      : url === '/__blank'
        ? ''
        : url === '/__sanszh' && SANS_ZH
          ? SANS_ZH
          : join(DIST, url);
  try {
    const body = path === '' ? Buffer.from('<!doctype html><title>blank</title>') : await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[/** @type {keyof typeof TYPES} */ (extname(path) || '.html')] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
const addr = server.address();
const origin = `http://127.0.0.1:${String(typeof addr === 'object' && addr ? addr.port : 0)}`;

const only = process.argv[2];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  for (const pet of PETS) {
    if (only && pet.id !== only) continue;
    for (const sheet of pet.sheets) {
      /** @type {Array<{ src: string, label: string, w: number, h: number }>} */
      const shots = [];
      for (const c of sheet.cells) {
        const { k = 1, ...q } = c.q;
        const qs = new URLSearchParams(Object.entries(q).map(([key, v]) => [key, String(v)]));
        await page.goto(`${origin}/portrait.html?${qs.toString()}`);
        const r = await page.evaluate(() => globalThis.window.__pawgePortrait);
        if (!r) throw new Error(`no portrait: ${qs.toString()}`);
        // 矢量图按 2 倍像素出，显示时减半；像素图按 k 倍整数放大
        const scale = pet.pixel ? Number(k) : 0.5;
        shots.push({ src: r.png, label: c.label, w: Math.round(r.width * scale), h: Math.round(r.height * scale) });
      }
      const width = 1600;
      const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
@font-face { font-family: "Bricolage Grotesque"; src: url(${origin}/__sitefonts/bricolage-latin.woff2) format('woff2'); font-weight: 400 800; }
@font-face { font-family: "Smiley Sans"; src: url(${origin}/__fonts/SmileySans-Oblique.src.woff2) format('woff2'); font-weight: 400; }
${SANS_ZH ? `@font-face { font-family: "Sheet Sans ZH"; src: url(${origin}/__sanszh) format('truetype'); font-weight: 100 900; }` : ''}
* { box-sizing: border-box; }
body { margin: 0; background: #ffffff; color: #16130f; font: 15px/1.55 "Bricolage Grotesque", "Sheet Sans ZH", "WenQuanYi Zen Hei", sans-serif; width: ${String(width)}px; -webkit-font-smoothing: antialiased; }
header { display: flex; justify-content: space-between; align-items: flex-end; gap: 40px; padding: 60px 64px 30px; border-bottom: 2px solid #16130f; }
h1 { margin: 0; font: 700 52px/1 "Bricolage Grotesque", sans-serif; letter-spacing: -0.022em; font-variation-settings: "opsz" 96; }
h1 small { margin-left: 16px; font: 400 34px/1 "Smiley Sans", sans-serif; letter-spacing: 0; }
.sheet { margin-top: 14px; font: 600 15px/1 "Bricolage Grotesque", sans-serif; color: #736c62; }
.sheet b { display: inline-block; margin-right: 10px; padding: 3px 7px; border-radius: 6px; background: #ffe14a; color: #16130f; }
.swatches { display: flex; gap: 16px; }
.sw { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; font: 600 12px/1.35 "Bricolage Grotesque", sans-serif; color: #736c62; font-variant-numeric: tabular-nums; }
.sw i { width: 52px; height: 52px; border-radius: 12px; box-shadow: inset 0 0 0 1px rgb(22 19 15 / 0.16); }
.sw span { color: #16130f; }
.note { margin: 0; padding: 22px 64px 0; max-width: 1100px; color: #48423b; font-size: 17px; }
.grid { display: grid; grid-template-columns: repeat(${String(sheet.columns)}, 1fr); gap: 14px 16px; padding: 30px 64px 64px; }
figure { margin: 0; display: flex; flex-direction: column; align-items: stretch; }
figure .stage { display: flex; align-items: flex-end; justify-content: center; height: ${String(Math.max(...shots.map((x) => x.h + (PROPS[x.label] === 'card' ? CARD_DEPTH : PROPS[x.label] === 'ledge' ? 34 : 0))) + 12)}px; border-bottom: 1px solid #e6e2db; padding-bottom: 6px; }
figure img { display: block; image-rendering: ${pet.pixel ? 'pixelated' : 'auto'}; }
.fig { position: relative; display: block; }
/* 道具：说明姿态用的场景件，画成页面上的一张卡片（墨线 + 硬投影，与官网同一种层次） */
.fig.has-card { margin-bottom: ${String(CARD_DEPTH)}px; }
.prop-card { position: absolute; left: 50%; top: calc(100% - ${String(CARD_LIP)}px); width: 150px; height: ${String(CARD_DEPTH + CARD_LIP - 6)}px; transform: translateX(-50%); border: 2px solid #16130f; border-radius: 10px; background: #fff; box-shadow: 3px 3px 0 #16130f; }
.prop-card::before, .prop-card::after { content: ""; position: absolute; left: 16px; height: 6px; border-radius: 3px; background: #e6e2db; }
.prop-card::before { top: 18px; right: 22px; }
.prop-card::after { top: 32px; right: 54px; }
.fig.has-ledge { margin-top: 34px; }
.prop-ledge { position: absolute; left: 50%; bottom: calc(100% - ${String(LEDGE_LIP)}px); width: calc(100% + 40px); height: 40px; transform: translateX(-50%); border: 2px solid #16130f; border-radius: 10px; background: #fff; box-shadow: 3px 3px 0 #16130f; z-index: -1; }
.prop-ledge::before { content: ""; position: absolute; left: 16px; right: 40%; top: 12px; height: 6px; border-radius: 3px; background: #e6e2db; }
.fig { z-index: 0; }
figcaption { margin-top: 10px; display: flex; flex-direction: column; align-items: center; gap: 3px; font: 600 14px/1.2 "Bricolage Grotesque", sans-serif; color: #16130f; white-space: nowrap; }
figcaption span { font: 400 12.5px/1.2 "Sheet Sans ZH", "WenQuanYi Zen Hei", sans-serif; color: #736c62; }
</style></head><body>
<header><div><h1>${esc(pet.name)}<small>${esc(pet.nameZh)}</small></h1><div class="sheet"><b>${esc(sheet.file.slice(0, 2))}</b>${esc(sheet.title)}</div></div>
<div class="swatches">${pet.palette.map(([n, c]) => `<div class="sw"><i style="background:${c}"></i><span>${esc(n)}</span>${esc(c)}</div>`).join('')}</div></header>
<p class="note">${esc(sheet.note)}</p>
<div class="grid">${shots.map((s) => {
  const prop = PROPS[s.label];
  const [en, zh] = NAMES[s.label] ?? [s.label, ''];
  return `<figure><div class="stage"><span class="fig${prop ? ` has-${prop}` : ''}"><img src="${s.src}" width="${String(s.w)}" height="${String(s.h)}" alt="">${prop ? `<i class="prop-${prop}"></i>` : ''}</span></div><figcaption>${esc(en)}${zh ? `<span>${esc(zh)}</span>` : ''}</figcaption></figure>`;
}).join('')}</div>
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

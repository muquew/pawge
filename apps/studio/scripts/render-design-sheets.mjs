// @ts-check
/**
 * 渲染宠物设定图（pets/<pet>/design/*.png）：每一格都是真实躯体后端的输出，不另画。
 * 先 `pnpm --filter @pawge/studio build`，再 `node apps/studio/scripts/render-design-sheets.mjs [bookmark|chameleon|sheepdog]`。
 * 书签精灵是照原设定图描的矢量轮廓（pets/bookmark/src/art/shapes.ts），
 * 变色龙是 Pixel Adventure 2 的原作像素（pets/chameleon/art），牧羊犬是改自 DOGWALK 的三维模型（pets/sheepdog/art）。改了素材或姿态就重跑这个脚本。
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

const BOOKMARK_POSES = ['idle', 'walk', 'run', 'jump', 'fall', 'climb', 'hang', 'dragged', 'read', 'x-standInCard', 'x-yawn', 'x-sleepInCard', 'x-curlSleep', 'x-wake', 'x-plane', 'x-flip', 'wave', 'cheer', 'coverEyes', 'x-pageTurn', 'x-adjustClip', 'x-lead', 'x-tug', 'sit'];
/** 变色龙：原作四组动作（待机、跑、吐舌、受击）加上照原作画风补画的几个 */
const CHAMELEON_POSES = ['idle', 'walk', 'run', 'jump', 'climb', 'x-tailHang', 'dragged', 'sleep', 'x-eyeSwivel', 'x-tongueShot', 'x-camoFreeze', 'coverEyes', 'cheer', 'stomp'];
/** 牧羊犬：会的都在这儿，没有技能 @type {Array<[string, number, string, string]>} 姿态、时刻、表情、格子下的名字 */
const SHEEPDOG_POSES = [
  ['idle', 1, 'neutral', 'idle'], ['walk', 0.35, 'happy', 'walk'], ['run', 0.3, 'happy', 'run'], ['sit', 2, 'happy', 'sit'],
  ['x-rest', 2, 'neutral', 'x-rest'], ['sleep', 2, 'sleepy', 'sleep'], ['x-wake', 2.6, 'sleepy', 'x-wake'], ['x-snuggle', 1.6, 'love', 'x-snuggle'],
  ['cheer', 0.5, 'joy', 'dog-cheer'], ['coverEyes', 2, 'neutral', 'dog-coverEyes'], ['dragged', 0.6, 'surprised', 'dog-dragged'], ['dizzy', 1, 'dizzy', 'dog-dizzy'],
];
const EXPRESSIONS = ['neutral', 'happy', 'joy', 'curious', 'focused', 'surprised', 'shy', 'sleepy', 'annoyed', 'sad', 'dizzy', 'love'];

/** 动作要停在有表演的那一刻 */
/** 书签精灵的几个动作另取时刻：爬到前面那只手不挡嘴、哈欠打到最大、从卡片里出来后伸直了腰、纸飞机折好了 */
const BOOKMARK_POSE_T = /** @type {Record<string, number>} */ ({ climb: 0.5, 'x-yawn': 1.8, 'x-wake': 2.15, 'x-plane': 1.9 });
const POSE_T = /** @type {Record<string, number>} */ ({ walk: 0.35, run: 0.2, jump: 0.12, fall: 0.2, wave: 0.7, cheer: 0.775, read: 1.2, sit: 1.5, sleep: 1.5, climb: 0.816, hang: 3.0, dragged: 0.6, 'x-adjustClip': 0.9, 'x-lead': 0.8, 'x-tug': 0.34, 'x-pageTurn': 0.8, 'x-yawn': 0.5, 'x-sleepInCard': 1.5, 'x-curlSleep': 1.5, 'x-wake': 0.55, 'x-plane': 0.6, 'x-flip': 0.55, 'x-tongueShot': 0.7, 'x-camoFreeze': 0.8, 'x-eyeSwivel': 0.3, 'x-tailHang': 0.8, stomp: 0.2, coverEyes: 1.2 });
/**
 * 需要场景件才读得懂的姿态（按宠物分）：插在卡片里的那张卡片、尾巴勾住的卡片下沿、扒着往上爬的那面墙、伪装时脚下那块荧光黄。
 * 书签精灵用头顶的回形针挂着，挂住的是卡片下沿。
 */
const PROPS = /** @type {Record<string, Record<string, string>>} */ ({
  bookmark: { 'x-standInCard': 'card', 'x-sleepInCard': 'card', hang: 'ledge' },
  chameleon: { 'x-tailHang': 'ledge', climb: 'wall', 'x-camoFreeze': 'nook' },
});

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
  hang: ['Hang', '用回形针挂着'],
  dragged: ['Picked up', '被拎起来'],
  coverEyes: ['Cover eyes', '捂眼睛'],
  'x-adjustClip': ['Fix the clip', '扶正回形针'],
  'x-lead': ['Reach with its ribbon', '把丝带甩出去'],
  'x-tug': ['Fold a corner', '蹲下拉书角'],
  fall: ['Falling like paper', '像纸片一样飘落'],
  'x-standInCard': ['Resting in a card', '插在卡片里歇着'],
  'x-yawn': ['Yawn', '打哈欠'],
  'x-sleepInCard': ['Asleep in a card', '插进卡片睡'],
  'x-curlSleep': ['Asleep on the ground', '坐在地上睡着'],
  'x-wake': ['Waking up', '醒来伸懒腰'],
  'x-plane': ['Paper plane', '纸飞机'],
  'x-flip': ['Page turn', '翻页'],
  'x-pageTurn': ['Turn away', '转过身去'],
  'x-tongueShot': ['Tongue shot', '弹舌'],
  'x-camoFreeze': ['Camouflage', '伪装'],
  'x-eyeSwivel': ['Look around', '转眼找'],
  'x-tailHang': ['Tail hang', '尾巴倒挂'],
  stomp: ['Stomp', '跺脚'],
  'x-rest': ['Lying down', '趴着，抬着头'],
  'x-snuggle': ['Cuddling down', '蹲下来蹭你的手'],
  'dog-cheer': ['A hop for joy', '高兴得蹦一下'],
  'dog-coverEyes': ['Not looking', '输密码时趴下不看'],
  'dog-dragged': ['Picked up', '提着后颈拎起来'],
  'dog-dizzy': ['Dizzy', '摔晕了'],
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
/** 卡片道具：卡片上沿落在宠物站的那条线上（插进卡片的部分正好被它挡住），卡身至少这么深，垂下来的丝带搭在卡片前面 */
const CARD_DEPTH = 46;
/** 卡片的高度与它伸出图片底边多少（CSS 像素） @param {{ h: number, ground: number }} s */
const cardOf = (s) => {
  const height = Math.max(CARD_DEPTH, s.h - s.ground + 14);
  return { height, below: Math.max(0, s.ground + height - s.h) };
};
/** 卡片下沿：尾巴勾住的那条边落在图上沿往下这么多像素 */
const LEDGE_LIP = 12;
const POSE_FACE = /** @type {Record<string, string>} */ ({ sleep: 'sleepy', 'x-curlSleep': 'sleepy', 'x-sleepInCard': 'sleepy', 'x-yawn': 'sleepy', 'x-wake': 'sleepy', cheer: 'joy', 'x-plane': 'joy', 'x-flip': 'joy', read: 'focused', 'x-tongueShot': 'focused', 'x-pageTurn': 'shy', coverEyes: 'shy', dragged: 'surprised', fall: 'surprised', 'x-camoFreeze': 'x-sneaky', 'x-eyeSwivel': 'curious' });
const poseFace = (/** @type {string} */ p) => POSE_FACE[p] ?? 'happy';

/** @type {Pet[]} */
const PETS = [
  {
    id: 'bookmark',
    name: 'Bookmark sprite',
    nameZh: '书签精灵',
    pixel: false,
    palette: [
      ['base', '#FFF0E9'],
      ['shade', '#EBDBD0'],
      ['outline', '#323130'],
      ['accent', '#F26B61'],
    ],
    sheets: [
      {
        file: '01-sizes.png',
        title: 'One design, any size',
        note: '一张浅粉白纸签，别着银色回形针，侧边垂一条珊瑚红丝带。身子、手脚、回形针和丝带都照原设定图描成线条，身子能弯，手脚有肘有膝，放多大都清楚。',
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
        note: '眼睛、眼皮、眉毛和嘴都是可以连续变化的线条，照原设定图的十张脸定型，换表情时一点点变过去，不是换一张图。',
        cell: 170,
        columns: 7,
        cells: EXPRESSIONS.concat(['x-proud', 'x-squint']).map((e) => cell('bookmark', 'vector', 170, { turn: 0, expression: e }, e)),
      },
      {
        file: '03-poses.png',
        title: 'Poses',
        note: '走路时侧过身，两条腿一前一后踩着地走；整张纸会弯，腰间那道折痕弯得最多，掉下来像纸片一样左右摇着飘。困了先捂嘴打个哈欠，再插进卡片上沿睡；附近没有卡片就坐在地上，上半截一点点歪下去睡着。醒来从卡片里弹出来伸个懒腰。去远处时折成纸飞机，先兜一圈再落下，网站换页时翻个跟头。丝带是一根会甩动的物理链；深色页面上整只加一圈浅色描边，像一张贴纸。',
        cell: 170,
        columns: 6,
        cells: BOOKMARK_POSES.map((p) => cell('bookmark', 'vector', 150, { turn: 0.5, pose: p, t: BOOKMARK_POSE_T[p] ?? POSE_T[p] ?? 0.6, expression: poseFace(p) }, p)),
      },
    ],
  },
  {
    id: 'chameleon',
    name: 'Pixel chameleon',
    nameZh: '像素变色龙',
    pixel: true,
    palette: [
      ['base', '#30B173'],
      ['shade', '#1C8C82'],
      ['outline', '#211F30'],
      ['accent', '#F89CC0'],
      ['tongue', '#EA71BD'],
    ],
    sheets: [
      {
        file: '01-sizes.png',
        title: 'One sprite, any size',
        note: 'Pixel Frog《Pixel Adventure 2》里的变色龙（CC0），用的是原作像素，只做整数倍放大。认得出的三样：粉色头冠、卷尾、长舌头。',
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
        note: '心情主要写在颜色上：开心泛亮绿，害羞、喜欢透粉，困了发白，不高兴发暗，难过发灰，吃惊一下子褪白。两只眼从原作的身体帧里单独拿出来做成一层，可以各转各的。',
        cell: 180,
        columns: 7,
        cells: EXPRESSIONS.concat(['x-sneaky', 'x-blep']).map((e) => cell('chameleon', 'pixel', 64, { dpr: 1, pad: 2, k: 2, expression: e }, e)),
      },
      {
        file: '03-poses.png',
        title: 'Poses',
        note: '原作有待机、跑、吐舌、受击四组。睡觉、攀爬、尾巴倒挂、伪装、张望、跺脚是照原作画风、在同一套像素格上逐像素补画的。平时是“慢、停、快”的摇摆步，只有受惊才跑；被拎起时倒提着尾巴。伪装时颜色从头到尾两波漫过去，这里是荧光黄；捂眼时在页面上会变成背景色（这里画的是姿态本身）。',
        cell: 180,
        columns: 6,
        cells: CHAMELEON_POSES.map((p) => cell('chameleon', 'pixel', 64, { dpr: 1, pad: 2, k: 3, pose: p, t: POSE_T[p] ?? 0.6, expression: poseFace(p), ...(p === 'x-tongueShot' ? { tongue: 40, rise: 0.4 } : {}), ...(p === 'x-camoFreeze' ? { camo: 'ffe14a' } : {}) }, p)),
      },
    ],
  },
  {
    id: 'sheepdog',
    name: 'Sheepdog',
    nameZh: '牧羊犬',
    pixel: false,
    palette: [
      ['base', '#E7D6B8'],
      ['shade', '#3A2A26'],
      ['accent', '#D0559B'],
    ],
    sheets: [
      {
        file: '01-sizes.png',
        title: 'One model, any size',
        note: '改自 Blender Studio 的游戏 DOGWALK，谢谢他们：(CC) Blender Foundation | studio.blender.org，CC BY 4.0。三维的，放多大都清楚。认得出的三样：盖住眼睛的深色刘海、奶油色长毛、深色的耳朵和腿。不描边。',
        cell: 300,
        columns: 4,
        cells: [
          cell('sheepdog', 'toon3d', 48, { turn: 0.5 }, '48 px'),
          cell('sheepdog', 'toon3d', 96, { turn: 0.5 }, '96 px'),
          cell('sheepdog', 'toon3d', 170, { turn: 0.5, pose: 'sit', expression: 'happy' }, '170 px'),
          cell('sheepdog', 'toon3d', 240, { turn: 0.5, facing: -1, pose: 'sit', expression: 'curious' }, '240 px · mirrored'),
        ],
      },
      {
        file: '02-expressions.png',
        title: 'Expressions',
        note: '眼睛藏在刘海底下，心情看头、耳朵、刘海、嘴和尾巴：好奇时歪头，高兴时张嘴喘气、摇尾巴，吃惊时刘海一扬露出眼睛，难过时垂下头。平时闭着嘴。',
        cell: 200,
        columns: 6,
        cells: EXPRESSIONS.map((e) => cell('sheepdog', 'toon3d', 150, { turn: 0.35, pose: 'sit', expression: e, t: 2 }, e)),
      },
      {
        file: '03-poses.png',
        title: 'Poses',
        note: '没有技能，多半坐着或趴着。走得慢，只有受了惊才小跑；要去别处，先站起来再走。醒来先伸个大懒腰。',
        cell: 200,
        columns: 4,
        cells: SHEEPDOG_POSES.map(([pose, t, expression, label]) => cell('sheepdog', 'toon3d', 190, { turn: 0.5, pose, t, expression }, label)),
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
      /** @type {Array<{ src: string, label: string, w: number, h: number, ground: number }>} */
      const shots = [];
      for (const c of sheet.cells) {
        const { k = 1, ...q } = c.q;
        const qs = new URLSearchParams(Object.entries(q).map(([key, v]) => [key, String(v)]));
        await page.goto(`${origin}/portrait.html?${qs.toString()}`);
        const r = await page.evaluate(() => globalThis.window.__pawgePortrait);
        if (!r) throw new Error(`no portrait: ${qs.toString()}`);
        // 矢量图按 2 倍像素出，显示时减半；像素图按 k 倍整数放大
        const scale = pet.pixel ? Number(k) : 0.5;
        shots.push({ src: r.png, label: c.label, w: Math.round(r.width * scale), h: Math.round(r.height * scale), ground: Math.round(r.groundY * scale) });
      }
      const width = 1600;
      const props = PROPS[pet.id] ?? {};
      // 一栏的宽度（页宽减左右留白与栏间距）：像素宠物明显比一栏宽的姿态（吐舌）横跨几栏，按整数倍原样画出，不被缩小；
      // 只宽出十几像素的（睡觉）仍占一栏，左右各探进栏间距一点
      const colW = (width - 2 * 64 - (sheet.columns - 1) * 16) / sheet.columns;
      const spanOf = (/** @type {{ w: number }} */ s) => (!pet.pixel || s.w <= colW + 24 ? 1 : Math.min(sheet.columns, Math.ceil((s.w + 16) / (colW + 16))));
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
.grid { display: grid; grid-template-columns: repeat(${String(sheet.columns)}, minmax(0, 1fr)); gap: 14px 16px; padding: 30px 64px 64px; }
figure { margin: 0; display: flex; flex-direction: column; align-items: stretch; }
figure .stage { display: flex; align-items: flex-end; justify-content: center; height: ${String(Math.max(...shots.map((x) => x.h + (props[x.label] === 'card' ? cardOf(x).below : props[x.label] === 'ledge' ? 34 : 0))) + 12)}px; border-bottom: 1px solid #e6e2db; padding-bottom: 6px; }
figure img { display: block; max-width: ${pet.pixel ? 'none' : '100%'}; height: auto; image-rendering: ${pet.pixel ? 'pixelated' : 'auto'}; }
.fig { position: relative; display: block; }
/* 道具：说明姿态用的场景件，画成页面上的一张卡片（墨线 + 硬投影，与官网同一种层次） */
.fig.has-card { margin-bottom: var(--below); }
.prop-card { position: absolute; left: 50%; top: var(--ground); width: 150px; height: var(--card-h); transform: translateX(-50%); border: 2px solid #16130f; border-radius: 10px; background: #fff; box-shadow: 3px 3px 0 #16130f; z-index: -1; }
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
  const prop = props[s.label];
  const [en, zh] = NAMES[s.label] ?? [s.label, ''];
  const span = spanOf(s);
  return `<figure${span > 1 ? ` style="grid-column: span ${String(span)}"` : ''}><div class="stage"><span class="fig${prop ? ` has-${prop}` : ''}" style="--ground: ${String(s.ground)}px; --card-h: ${String(cardOf(s).height)}px; --below: ${String(cardOf(s).below)}px"><img src="${s.src}" width="${String(s.w)}" height="${String(s.h)}" alt="">${prop ? `<i class="prop-${prop}"></i>` : ''}</span></div><figcaption>${esc(en)}${zh ? `<span>${esc(zh)}</span>` : ''}</figcaption></figure>`;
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

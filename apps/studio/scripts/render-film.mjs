// @ts-check
/**
 * 渲染宣传短片（约 29 秒，1920 × 1080，30 fps；docs/BRAND.md 第 7 节）。画面里的宠物与页面效果全是真的：
 * 布景 film.html 是一篇普通文章，书签精灵与像素变色龙用真实运行时在上面表演，没有一帧是手绘或录屏。
 *
 * 先 `pnpm --filter @pawge/studio build`，再 `node apps/studio/scripts/render-film.mjs [en|zh]`（需要 ffmpeg 与带 Pillow 的 python3）。
 * 中文黑体：设 `PAWGE_FILM_SANS_ZH=<Noto Sans SC 可变字体路径>` 时，渲染时用它顶替苹方（布景正文、宠物气泡、字幕小字），
 * 让片子接近 Mac 上的观感；不设就用本机已装的黑体。`PAWGE_FILM_DRY=1` 只跑布景、不截图，打印技能的起止时刻，用来对排期。
 * 产物：`.github/assets/film-<lang>.webp`（README 用的 800 × 450 循环动图）与 `apps/studio/dist/film/pawge-film-<lang>.mp4`。
 *
 * 三遍：
 * 1. 布景：Playwright 的假时钟逐帧推进（时间完全确定），按排期点播技能，按 2 倍像素截 JPEG；
 * 2. 字幕层：同一条时间轴上的标题、色块与片尾，透明底 PNG；
 * 3. 合成：虚拟镜头在布景帧上推拉，画面在全屏与右侧窗口之间变形，叠上字幕层，ffmpeg 编码。
 * 镜头与字幕的写法按 HyperFrames 的短片规范（hook → reveal → proof → payoff → claim → end card，标题落定后不再动）。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(HERE, '../dist');
const REPO = resolve(HERE, '../../..');
const LANG = process.argv[2] === 'zh' ? 'zh' : 'en';
const W = 1920;
const H = 1080;
const FPS = 30;
const DPR = 2;
/** 两只宠物都站到开场位置之后，再等这么久才开拍（落地、回头、站稳） */
const SETTLE = 1.5;
/** 布景只拍到这一刻（宠物退场、页面复原之后），之后的画面全在字幕层 */
const WORLD_END = 25.0;
const DURATION = 32.6;

/**
 * 排期（成片秒）：[时刻, 宠物序号, 动作, 目标选择器]。动作是技能 id，或 goto（走到某个元素上）、unmount（退场）。
 * 负数时刻在开片前点播，开片第一帧宠物就已经在演。宠物闲下来会自己溜达，所以每段戏前先把它叫回位置。
 * 同一时间只有一段技能能动页面，排期要错开；`PAWGE_FILM_DRY=1` 能看到每段实际的起止。
 */
const CASTS = /** @type {Array<[number, number, string, string]>} */ ([
  // 冷开场：变色龙已经趴在黄色的阅读角上，第一帧就开始变黄
  // 书签精灵在开拍前就爬上右栏卡片的上沿（在近景画面上方，不挤进变色龙的开场）。3.4 秒点播纸飞机：它在卡片左端
  // 折好，全景停稳（4.05）时起飞，斜着滑过整页落到导语上（右栏镜头 6.1 秒才切走），再去导语末尾盖章
  [-5.0, 0, 'goto', '#card-a'],
  [-1.2, 1, 'goto', '#film-nook'],
  [-0.3, 1, 'camouflage', '#film-nook'],
  [3.4, 0, 'paper-plane', '#film-quote'],
  [6.2, 1, 'tongue-pull', '#film-save'],
  [8.4, 0, 'stamp', '#film-lead'],
  // 吐舌收完（约 9.9 秒）后变色龙去倒挂：走到阅读角右端、从侧边往下爬。书签精灵约 13–14.4 秒从阅读角上面走过、
  // 踩着“收藏”上卡片顶去折角，这时变色龙正贴在阅读角侧边，两只不挤在一起
  [10.4, 1, 'tail-hang', '#film-nook'],
  // 盖完章（约 11.0 秒落章）就叫它去右栏的卡片顶上：折角要它站在卡片上折，不然只看见角自己翻起来
  [11.8, 0, 'goto', '#card-a'],
  [12.4, 0, 'fold-corner', '#card-a'],
  // 书签精灵上了卡片顶，就把变色龙叫回阅读角中间（原路爬上来，约 16 秒露头）；倒挂要挂满五秒，等不到最后那次藏身。
  // 书签精灵走到卡片右上角要五秒多（约 18.2 秒折角、18.7 秒折好），其间再叫一次，免得它从阅读角边上溜下去
  [14.2, 1, 'goto', '#film-nook'],
  [16.4, 1, 'goto', '#film-nook'],
  // 折完角才轮到最后一段：变色龙又藏进黄色里。片子以它开头，也以它结尾（随后黄色从阅读角漫出来铺满全屏）
  [18.6, 1, 'camouflage', '#film-nook'],
  [24.0, -1, 'unmount', ''],
]);

/**
 * 右侧窗口的几种形状（左边留给标题）：near 推近右栏的两张卡片（吐舌）；lead 是扁长的一条，框住导语、引文和站在导语上的书签精灵
 * （盖章，不带大标题，宠物不被大字比下去）；side 窄一些、高一些，框右栏两张卡片，上沿要装下站在卡片顶上的书签精灵和它的气泡
 */
const WINDOWS = {
  near: { x: 700, y: 35, w: 1180, h: 1010, r: 24 },
  lead: { x: 660, y: 240, w: 1176, h: 600, r: 24 },
  side: { x: 740, y: 48, w: 1000, h: 983, r: 24 },
  nook: { x: 700, y: 170, w: 1180, h: 740, r: 24 },
};

/** 宠物大小（Pawge 的 setScale）：变色龙一个美术像素 = round(2 × 1.6) = 3 个 CSS 像素 */
const PET_SCALE = 1.6;
const ART_CSS = Math.round(2 * PET_SCALE);

/** 一个 CSS 像素在成片里放大 k 倍（窗口装下 H / zoom 高的布景）。k 取 1/3 的整倍时，变色龙的一个美术像素（3 CSS 像素）正好是整数个成片像素 */
function zoomFor(/** @type {keyof typeof WINDOWS} */ win, /** @type {number} */ k) {
  return (k * H) / WINDOWS[win].h;
}

/**
 * 镜头（成片秒）：t 起用 move 秒推到新机位。win：全屏，或右侧窗口的几种形状（见 WINDOWS），
 * 换镜头时窗口的位置和大小一起过渡；focus：布景里的焦点（选择器 + 偏移，或坐标）；zoom：1 为窗口刚好装下整页的高度。
 * 取景规矩：窗口边缘只落在空白处，不切半个字（右栏镜头框不到左栏大标题的最后一个字母）。
 * top：给了就让截取框的上沿落在布景的这个 y（CSS 像素）上，或某个元素顶边往下若干像素（负数往上），focus 只管横向。
 * @typedef {{ t: number, move: number, win: 'full' | keyof typeof WINDOWS, focus: [string, number, number] | [number, number], top?: number | [string, number], zoom: number }} Shot
 */
const SHOTS = /** @type {Shot[]} */ ([
  // 开场近景（每个美术像素 8 个成片像素）：左边缘落在正文分隔线的右端之外，画面里不露半截线
  { t: 0, move: 0, win: 'full', focus: ['#film-nook', 0.06, -0.55], zoom: 8 / 3 },
  // 拉远到整页 1:1（一个美术像素 3 个成片像素）：纸飞机滑过整页都在画面里；片名排在引文下面的空白里
  { t: 3.3, move: 0.75, win: 'full', focus: [960, 540], zoom: 1 },
  // 推近右栏（每个美术像素 6 个成片像素，世界帧原样不缩放）：“收藏”卡片的上沿到阅读角卡片的底边，变色龙够着按钮
  { t: 6.1, move: 0.6, win: 'near', focus: ['#film-nook', 0, -1.16], zoom: zoomFor('near', 2) },
  // 导语这一条：窗口顶边落在大标题下面的空白里，框住导语、引文和站在导语末尾盖章的书签精灵
  { t: 9.1, move: 0.6, win: 'lead', focus: ['#film-lead', 0.057, -0.19], zoom: zoomFor('lead', 4 / 3) },
  // 折角、再藏一次：右栏两张卡片连同卡片顶上的书签精灵和气泡（每个美术像素 4 个成片像素）
  // 折角（每个美术像素 5 个成片像素）：上沿对齐页面顶边，地址栏整条进画面，像窗口自己的工具栏（再往下就装不下卡片顶上
  // 书签精灵的气泡）；下沿落在阅读角卡片的上边距里，变色龙站在窗口底边那条黄边上，不切卡片上的字
  { t: 13.1, move: 0.6, win: 'side', focus: ['#card-a', 0, 0], top: 0, zoom: zoomFor('side', 5 / 3) },
  // 再藏一次（每个美术像素 6 个成片像素）：扁窗框住变色龙、它头顶的气泡（压在上面那张卡片的下半截上）和整张阅读角卡片，
  // 上沿落在“收藏”按钮上方、卡片正文下面那道空白里
  { t: 18.8, move: 0.6, win: 'nook', focus: ['#film-nook', 0, 0], top: ['#film-save', -14], zoom: zoomFor('nook', 2) },
  // 拉回整页：两只宠物在原位多待一秒，再退场（24 秒），接“页面原样还你”
  { t: 22.4, move: 0.8, win: 'full', focus: [960, 540], zoom: 1 },
]);

/**
 * README 静帧：[名字, 成片秒, 哪一栏]。每张框住一整栏（左栏：眉题、大标题、导语、引文；右栏：两张卡片），
 * 两栏一样是 6:5，README 里并排时一样高。在布景里按 2 倍像素直接截 PNG（不经过 JPEG），最后存成无损 WebP。
 * 两只宠物各一张，都是它们本来的样子：变色龙的舌头黏住按钮（绿色，没在伪装）、书签精灵的印章刚落（下一段的“稍等”还没冒出来）。
 * @type {Array<[string, number, 'main' | 'side']>}
 */
const STILLS = [
  // 舌头 8.0–8.6 秒伸着（中英一样；变色龙先站开再斜着射）。渲染时别同时跑别的重活：机器一忙，宠物走位会慢半拍，这一刻就拍空了
  ['tongue', 8.3, 'side'],
  // 印章落下、书签精灵站在导语上说“读完盖章”的那一刻（印章约 11.0 秒落下，气泡留到 12 秒）
  ['stamp', 11.4, 'main'],
];
/** 静帧上方与左侧的留白（CSS 像素） */
const STILL_PAD = 56;


const COPY = {
  zh: {
    reveal: ['Pawge', '给网页养只宠物'],
    beats: [
      ['拽一下按钮', '像素变色龙 · 吐舌拽按钮'],
      ['读完的段落，\n盖个章', '书签精灵 · 读完盖章'],
      ['折一个书角', '书签精灵 · 折个书签角'],
      ['变成脚下的颜色', '像素变色龙 · 拟态变色'],
    ],
    payoff: ['走的时候，页面原样还你。', (/** @type {number} */ n) => `留在页面上的改动：${String(n)} 处`],
    claim: ['给网页，', '养只宠物。'],
    claimAccent: '宠物',
    cta: 'npm install @pawge/sdk',
    url: 'github.com/muquew/pawge',
  },
  en: {
    reveal: ['Pawge', 'Keep a pet on your page'],
    beats: [
      ['Tugs your buttons', 'Pixel chameleon · Tongue Tug'],
      ['Stamps what you’ve read', 'Bookmark sprite · Read Stamp'],
      ['Dog-ears a corner', 'Bookmark sprite · Dog-ear'],
      ['Hides in plain sight', 'Pixel chameleon · Camouflage'],
    ],
    payoff: ['When it leaves, the page is exactly as it was.', (/** @type {number} */ n) => `Changes left on the page: ${String(n)}`],
    claim: ['Keep a pet', 'on your page.'],
    claimAccent: 'pet',
    cta: 'npm install @pawge/sdk',
    url: 'github.com/muquew/pawge',
  },
}[LANG];

/** 字幕层的时刻（成片秒）：[入, 出] */
const TITLE_T = { reveal: [4.0, 5.95], beats: [[6.45, 8.95], [9.45, 12.95], [13.45, 18.95], [19.45, 22.15]], payoff: [24.3, 25.9], flood: 25.85, claim: [26.15, 28.55], end: 28.65 };
/** 黄色从阅读角漫出来：全景机位下阅读角的中心（CSS 像素，与布景同坐标） */
const FLOOD_AT = [1500, 637];

const SANS_ZH = process.env['PAWGE_FILM_SANS_ZH'];
const DRY = process.env['PAWGE_FILM_DRY'] !== undefined;
/** 试拍时每隔几帧存一张小图（默认半秒一张）；对静帧时刻时可设成 3 */
const DRY_EVERY = Number(process.env['PAWGE_FILM_DRY_EVERY'] ?? '15');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
  const path = url.startsWith('/__fonts/')
    ? join(REPO, 'apps/site/fonts', url.slice(9))
    : url.startsWith('/__sitefonts/')
      ? join(REPO, 'apps/site/public/fonts', url.slice(13))
      : url.startsWith('/__brand/')
        ? join(REPO, 'brand', url.slice(9))
        : url === '/__sanszh' && SANS_ZH
          ? SANS_ZH
          : url === '/__blank'
            ? ''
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
const FONT_FACES = `@font-face{font-family:"Smiley Sans";font-weight:400;font-display:block;src:url(${origin}/__fonts/SmileySans-Oblique.src.woff2) format("woff2")}
@font-face{font-family:"Bricolage Grotesque";font-weight:400 800;font-display:block;src:url(${origin}/__sitefonts/bricolage-latin.woff2) format("woff2")}${
  SANS_ZH ? `\n@font-face{font-family:"PingFang SC";font-weight:100 900;font-display:block;src:url(${origin}/__sanszh) format("truetype")}` : ''
}`;

const work = mkdtempSync(join(tmpdir(), 'pawge-film-'));
const worldDir = join(work, 'world');
const titleDir = join(work, 'titles');
const outDir = join(work, 'out');
for (const d of [worldDir, titleDir, outDir]) mkdirSync(d);
const frames = Math.round(DURATION * FPS);
const worldFrames = Math.round(WORLD_END * FPS);

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
/** @type {Record<string, { x: number, y: number, w: number, h: number }>} */
let rects = {};
try {
  // ── 第 1 遍：布景 ──
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR, timezoneId: 'Asia/Shanghai' });
  const page = await ctx.newPage();
  // 假时钟要先停住：不停的话截图花掉的真实时间也会算进页面时间，节奏就不确定了
  // 时钟定在下午两点：宠物有作息，半夜开拍它们会犯困
  const START = new Date('2026-06-20T06:00:00Z').getTime();
  await page.clock.install({ time: START });
  await page.clock.pauseAt(START + 1000);
  // 随机数也定住（宠物的念头、走位都掷骰子），同一份代码每次拍出来一模一样
  await page.addInitScript(() => {
    let a = 0x9e3779b9;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
  await page.goto(`${origin}/film.html?lang=${LANG}&scale=${String(PET_SCALE)}`);
  await page.addStyleTag({ content: FONT_FACES });
  await page.evaluate(() => globalThis.document.fonts.ready);
  let now = 0;
  const run = async (/** @type {number} */ sec) => {
    const n = Math.round(sec * FPS);
    for (let i = 0; i < n; i++) {
      await page.clock.runFor(1000 / FPS);
      now += 1 / FPS;
    }
  };
  await page.evaluate(() => {
    const f = /** @type {any} */ (globalThis.window.__pawgeFilm);
    if (!f) throw new Error('no film');
    void f.ready.then(() => (f.isReady = true));
  });
  for (let tries = 0; tries < 100; tries++) {
    await run(0.1);
    if (await page.evaluate(() => /** @type {any} */ (globalThis.window.__pawgeFilm).isReady === true)) break;
  }
  // 首次登场的引导气泡（“点我、拖我……”）在宠物落地后挂 6 秒：等它出现又收起再摆位，片子里只出现技能的气泡
  const bubbleCount = () => page.evaluate(() => globalThis.document.querySelector('pawge-stage-host')?.shadowRoot?.querySelectorAll('.pawge-bubble').length ?? 0);
  let hintSeen = false;
  for (let tries = 0; tries < 40; tries++) {
    await run(0.5);
    const n = await bubbleCount();
    if (n > 0) hintSeen = true;
    else if (hintSeen) break;
  }
  // 预热：两只宠物各自走到开场的位置（书签精灵站在导语上、正好在大标题底下，变色龙趴在黄色卡片上）。
  // 宠物有自己的念头，半路可能改主意，所以每秒看一眼，没到就再叫一次
  const SPOTS = ['#film-lead', '#film-nook'];
  let placed = false;
  for (let tries = 0; tries < 60 && !placed; tries++) {
    await run(1);
    placed = await page.evaluate(async (spots) => {
      const f = /** @type {any} */ (globalThis.window.__pawgeFilm);
      const slots = await f.ready;
      let all = true;
      spots.forEach((sel, i) => {
        const r = globalThis.document.querySelector(sel)?.getBoundingClientRect();
        const b = f.runtime.pets.get(slots[i])?.getBounds?.();
        const there = r && b && Math.abs(b.y + b.height - r.top) < 14 && b.x + b.width / 2 > r.left && b.x + b.width / 2 < r.right;
        if (!there) {
          all = false;
          f.runtime.pawge.director.goToElement(sel, { slotId: slots[i] });
        }
      });
      return all;
    }, SPOTS);
  }
  if (!placed) {
    const where = await page.evaluate(async (spots) => {
      const f = /** @type {any} */ (globalThis.window.__pawgeFilm);
      const slots = await f.ready;
      return spots.map((sel, i) => {
        const r = globalThis.document.querySelector(sel)?.getBoundingClientRect();
        const b = f.runtime.pets.get(slots[i])?.getBounds?.();
        return `${sel} [${String(Math.round(r?.left ?? 0))}..${String(Math.round(r?.right ?? 0))}, top ${String(Math.round(r?.top ?? 0))}]  pet ${b ? `x ${String(Math.round(b.x))} w ${String(Math.round(b.width))} bottom ${String(Math.round(b.y + b.height))}` : 'none'}`;
      });
    }, SPOTS);
    throw new Error(`宠物一分钟内没走到开场位置：\n${where.join('\n')}`);
  }
  const W0 = now + SETTLE - (CASTS[0]?.[0] ?? 0);
  console.log(`  placed at world ${now.toFixed(1)}s`);
  await run(W0 + (CASTS[0]?.[0] ?? 0) - now);
  /** 页面里 performance.now() 与这边计时的差（页面在时钟停住前就开始算了） */
  const P0 = (await page.evaluate(() => performance.now() / 1000)) - now;
  rects = await page.evaluate(() => {
    /** @type {Record<string, { x: number, y: number, w: number, h: number }>} */
    const out = {};
    for (const sel of ['#film-title', '#film-lead', '#film-quote', '#film-save', '#film-nook', '#card-a', '.film-side', '.film-kicker', '.film-bar']) {
      const r = globalThis.document.querySelector(sel)?.getBoundingClientRect();
      if (r) out[sel] = { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    return out;
  });
  /**
   * 每张静帧在布景里的截取框：一栏居中、左右留白相等（右栏的留白几乎占满栏间距，又碰不到左栏），高 = 宽 / 1.2。
   * 右栏从眉题上方留白处起；左栏比内容高，让眉题到引文在框里上下居中，但不越过地址栏。
   */
  const kicker = rects['.film-kicker'];
  const side = rects['.film-side'];
  const quote = rects['#film-quote'];
  const bar = rects['.film-bar'];
  if (!kicker || !side || !quote || !bar) throw new Error('no column rects');
  const mainRight = kicker.x + kicker.w;
  const sidePad = side.x - mainRight - 4;
  const stillAt = new Map(
    STILLS.map(([name, v, col]) => {
      const x0 = col === 'main' ? kicker.x - STILL_PAD : side.x - sidePad;
      const x1 = col === 'main' ? mainRight + STILL_PAD : side.x + side.w + sidePad;
      const h0 = (x1 - x0) / 1.2;
      const top = kicker.y - STILL_PAD;
      const middle = (top + quote.y + quote.h + STILL_PAD) / 2;
      const y0 = col === 'main' ? Math.max(bar.y + bar.h, middle - h0 / 2) : top;
      const h = Math.min(H - y0, h0);
      return [Math.round(v * FPS), { name, clip: { x: Math.round(x0), y: Math.round(y0), width: Math.round(x1 - x0), height: Math.round(h) } }];
    }),
  );
  const stillDir = join(work, 'stills');
  mkdirSync(stillDir);
  await page.evaluate(() => {
    const f = /** @type {any} */ (globalThis.window.__pawgeFilm);
    f.before = f.runtime.domSnapshot();
    f.log = [];
    f.runtime.pawge.on('skill', (/** @type {any} */ e) => f.log.push([performance.now() / 1000, e.skillId, e.stage]));
    f.warmLog = f.runtime.skillLog.map((/** @type {any} */ e) => JSON.stringify(e));
  });
  let next = 0;
  for (let i = Math.round(Math.min(0, CASTS[0]?.[0] ?? 0) * FPS); i < worldFrames; i++) {
    const v = i / FPS;
    while (next < CASTS.length && (CASTS[next]?.[0] ?? Infinity) <= v + 1e-6) {
      const [, pet, what, sel] = /** @type {[number, number, string, string]} */ (CASTS[next++]);
      const ok = await page.evaluate(
        async ([pet, what, sel]) => {
          const f = /** @type {any} */ (globalThis.window.__pawgeFilm);
          const slots = await f.ready;
          if (what === 'unmount') return f.runtime.pawge.unmount();
          const el = sel ? globalThis.document.querySelector(String(sel)) : undefined;
          if (what === 'goto') return f.runtime.pawge.director.goToElement(el, { slotId: slots[Number(pet)] });
          return f.runtime.pawge.director.castSkill(what, { slotId: slots[Number(pet)], target: el ?? undefined });
        },
        [pet, what, sel],
      );
      if (ok === false && DRY && Math.abs(v - (CASTS[next - 1]?.[0] ?? 0)) < 1e-6) {
        console.log(
          '  refused:',
          await page.evaluate(
            async ([pet, what, sel]) => {
              const f = /** @type {any} */ (globalThis.window.__pawgeFilm);
              const slots = await f.ready;
              const p = f.runtime.pets.get(slots[Number(pet)]);
              const id = f.runtime.idOf(globalThis.document.querySelector(String(sel)));
              return JSON.stringify([p.getSkillStates?.().find((/** @type {any} */ x) => x.id === what), p.getTargetCandidates?.(what)?.find((/** @type {any} */ c) => c.id === id)]);
            },
            [pet, what, sel],
          ),
        );
      }
      if (ok === false && v - (CASTS[next - 1]?.[0] ?? 0) < 3) {
        next--; // 宠物还在忙（走位、上一段没收尾）：下一帧再点
        break;
      }
      console.log(`  v${v.toFixed(2)}  cast ${what} -> ${String(ok)}`);
    }
    if (DRY && i >= 0 && i % DRY_EVERY === 0) await page.screenshot({ path: join(worldDir, `dry-${(i / FPS).toFixed(1).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 80, scale: 'css' });
    if (!DRY && i >= 0) await page.screenshot({ path: join(worldDir, `${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
    const still = stillAt.get(i);
    if (still) await page.screenshot({ path: join(stillDir, `${still.name}.png`), clip: still.clip });
    await run(1 / FPS);
    if (i % 60 === 0 && i >= 0) process.stdout.write(`world ${String(i)}/${String(worldFrames)}\r`);
  }
  const warm = await page.evaluate(() => /** @type {any} */ (globalThis.window.__pawgeFilm).warmLog);
  if (warm.length > 0) console.log('  warm-up skills:', warm.join(' '));
  const log = await page.evaluate(() => /** @type {any} */ (globalThis.window.__pawgeFilm).log);
  for (const [t, skill, stage] of log) console.log(`  v${(t - P0 - W0).toFixed(2)}  ${String(skill)} ${String(stage)}`);
  const changes = await page.evaluate(() => {
    const f = /** @type {any} */ (globalThis.window.__pawgeFilm);
    return f.runtime.domDiff(f.before).length;
  });
  console.log(`world done, ${String(changes)} DOM changes after unmount`);
  if (changes !== 0) throw new Error('页面没有原样复原，片子里那句“0 处改动”不成立');
  await ctx.close();

  // ── 第 2 遍：字幕层 ──
  if (!DRY) {
    const tctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const tpage = await tctx.newPage();
    await tpage.goto(`${origin}/__blank`);
    await tpage.setContent(titlesHtml(changes));
    await tpage.evaluate(() => globalThis.document.fonts.ready);
    for (let i = 0; i < frames; i++) {
      const v = i / FPS;
      const empty = await tpage.evaluate((t) => /** @type {any} */ (globalThis.window).seek(t), v);
      if (!empty) await tpage.screenshot({ path: join(titleDir, `${String(i).padStart(5, '0')}.png`), omitBackground: true });
      if (i % 60 === 0) process.stdout.write(`titles ${String(i)}/${String(frames)}\r`);
    }
    await tctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (DRY) {
  for (const [sel, r] of Object.entries(rects)) console.log(`  ${sel} x ${String(Math.round(r.x))}..${String(Math.round(r.x + r.w))} y ${String(Math.round(r.y))}..${String(Math.round(r.y + r.h))}`);
  console.log(worldDir);
  console.log(join(work, 'stills'));
  process.exit(0);
}

// ── 第 3 遍：合成 ──
/** @param {number} x */
const inOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
/** @param {Shot} s */
const shotState = (s) => {
  const win = s.win === 'full' ? { x: 0, y: 0, w: W, h: H, r: 0 } : WINDOWS[s.win];
  /** @type {[number, number]} */
  let c;
  if (typeof s.focus[0] === 'string') {
    const r = rects[s.focus[0]];
    if (!r) throw new Error(`no rect ${s.focus[0]}`);
    c = [r.x + r.w * (0.5 + Number(s.focus[1])), r.y + r.h * (0.5 + Number(s.focus[2]))];
  } else c = [Number(s.focus[0]), Number(s.focus[1])];
  if (s.top !== undefined) {
    const r = typeof s.top === 'number' ? null : rects[s.top[0]];
    if (typeof s.top !== 'number' && !r) throw new Error(`no rect ${s.top[0]}`);
    const top = typeof s.top === 'number' ? s.top : (r?.y ?? 0) + s.top[1];
    c[1] = top + H / s.zoom / 2;
  }
  return { ...win, cx: c[0], cy: c[1], zoom: s.zoom };
};
/** @param {number} v */
const stateAt = (v) => {
  let cur = shotState(/** @type {Shot} */ (SHOTS[0]));
  for (const s of SHOTS.slice(1)) {
    if (v < s.t) break;
    const to = shotState(s);
    const k = s.move > 0 ? inOut(Math.min(1, (v - s.t) / s.move)) : 1;
    /** @type {any} */
    const mix = {};
    for (const key of Object.keys(to)) mix[key] = /** @type {any} */ (cur)[key] + (/** @type {any} */ (to)[key] - /** @type {any} */ (cur)[key]) * k;
    cur = mix;
  }
  return cur;
};
const plan = [];
for (let i = 0; i < frames; i++) {
  const v = i / FPS;
  const s = stateAt(v);
  const aspect = s.w / s.h;
  let ch = H / s.zoom;
  let cw = ch * aspect;
  if (cw > W) {
    cw = W;
    ch = cw / aspect;
  }
  const cx = Math.min(W - cw / 2, Math.max(cw / 2, s.cx));
  const cy = Math.min(H - ch / 2, Math.max(ch / 2, s.cy));
  let x0 = (cx - cw / 2) * DPR;
  let y0 = (cy - ch / 2) * DPR;
  // 机位停稳、变色龙的一个美术像素（ART_CSS 个 CSS 像素）正好是整数个成片像素时，截取框的左上角吸到美术像素格上
  // （宠物的原点按美术像素吸附在页面坐标上），像素画的每一格都落在整像素上，不糊边、不忽宽忽窄
  const art = (ART_CSS * s.h) / ch;
  if (Math.abs(art - Math.round(art)) < 1e-6) {
    x0 = Math.round(x0 / (ART_CSS * DPR)) * ART_CSS * DPR;
    y0 = Math.round(y0 / (ART_CSS * DPR)) * ART_CSS * DPR;
  }
  plan.push({
    world: Math.min(i, worldFrames - 1),
    crop: [x0, y0, cw * DPR, ch * DPR].map((n) => Math.round(n)),
    win: [s.x, s.y, s.w, s.h, s.r].map((n) => Math.round(n)),
  });
}
writeFileSync(join(work, 'plan.json'), JSON.stringify(plan));
const PY = `import json, os, sys
from PIL import Image, ImageDraw
work = sys.argv[1]
W, H = 1920, 1080
plan = json.load(open(os.path.join(work, 'plan.json')))
ground = Image.new('RGB', (W, H), (244, 243, 240))
INK = (22, 19, 15)
# 窗口的层次与全站一致：墨线描边 + 向右下的硬投影（不用灰色模糊阴影）
RING, LIFT = 3, 12
masks = {}
def mask(w, h, r):
    k = (w, h, r)
    if k not in masks:
        m = Image.new('L', (w * 2, h * 2), 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, w * 2 - 1, h * 2 - 1), r * 2, fill=255)
        masks[k] = m.resize((w, h), Image.LANCZOS)
    return masks[k]
last = None
for i, p in enumerate(plan):
    if last is None or last[0] != p['world']:
        last = (p['world'], Image.open(os.path.join(work, 'world', '%05d.jpg' % p['world'])).convert('RGB'))
    src = last[1]
    x, y, w, h, r = p['win']
    cx, cy, cw, ch = p['crop']
    view = src.crop((cx, cy, cx + cw, cy + ch)).resize((w, h), Image.LANCZOS)
    if (x, y, w, h) == (0, 0, W, H):
        frame = view
    else:
        frame = ground.copy()
        plate = mask(w + 2 * RING, h + 2 * RING, r + RING)
        frame.paste(INK, (x - RING + LIFT, y - RING + LIFT), plate)
        frame.paste(INK, (x - RING, y - RING), plate)
        frame.paste(view, (x, y), mask(w, h, r))
    t = os.path.join(work, 'titles', '%05d.png' % i)
    if os.path.exists(t):
        over = Image.open(t).convert('RGBA')
        frame = Image.alpha_composite(frame.convert('RGBA'), over).convert('RGB')
    frame.save(os.path.join(work, 'out', '%05d.jpg' % i), quality=93)
    if i % 60 == 0:
        print('composite', i, len(plan), flush=True)
for name in sorted(os.listdir(os.path.join(work, 'stills'))):
    out = os.path.join(sys.argv[2], 'still-%s-%s.webp' % (sys.argv[3], name[:-4]))
    # 无损：像素画的边缘与小字不能有压缩噪点
    Image.open(os.path.join(work, 'stills', name)).convert('RGB').save(out, lossless=True, method=6)
    print(out)
`;
writeFileSync(join(work, 'composite.py'), PY);
execFileSync('python3', ['-I', join(work, 'composite.py'), work, join(REPO, '.github/assets'), LANG], { stdio: 'inherit' });

const mp4Dir = join(DIST, 'film');
mkdirSync(mp4Dir, { recursive: true });
const mp4 = join(mp4Dir, `pawge-film-${LANG}.mp4`);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', join(outDir, '%05d.jpg'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
const webpFrames = join(work, 'webp');
mkdirSync(webpFrames);
execFileSync('ffmpeg', ['-v', 'error', '-i', mp4, '-vf', 'fps=15,scale=800:450:flags=lanczos', join(webpFrames, '%04d.png')]);
const WEBP = `import glob, sys
from PIL import Image
fs = sorted(glob.glob(sys.argv[1] + '/*.png'))
ims = [Image.open(f).convert('RGB') for f in fs]
ims[0].save(sys.argv[2], save_all=True, append_images=ims[1:], duration=67, loop=0, quality=72, method=4)`;
const webp = join(REPO, `.github/assets/film-${LANG}.webp`);
execFileSync('python3', ['-I', '-c', WEBP, webpFrames, webp]);
if (process.env['PAWGE_KEEP_FILM'] === undefined) rmSync(work, { recursive: true, force: true });
else console.log(work);
console.log(mp4);
console.log(webp);

/**
 * 字幕层：标题按字（中文）或按词（英文）模糊淡入，落定后不再动；退场整行模糊淡出。色块与片尾也在这一层。
 * @param {number} changeCount 布景里量到的页面改动数（应为 0）
 */
function titlesHtml(changeCount) {
  const words = (/** @type {string} */ s) => (LANG === 'zh' ? [...s] : s.split(/(?<= )/));
  const esc = (/** @type {string} */ s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
  /** 一行可逐字入场的标题；accent 内的字加荧光笔（浅底）或换成荧光黄（墨底） */
  const line = (/** @type {string} */ cls, /** @type {string} */ text, /** @type {number} */ tIn, /** @type {number} */ tOut, accent = '') => {
    const a0 = accent ? text.indexOf(accent) : -1;
    let pos = 0;
    const spans = words(text)
      .map((w, i) => {
        const on = a0 >= 0 && pos >= a0 && pos < a0 + accent.length;
        pos += w.length;
        if (w === '\n') return '<br>';
        return `<span class="w${on ? ' accent' : ''}" data-i="${String(i)}">${esc(w)}</span>`;
      })
      .join('');
    return `<div class="line ${cls}" data-in="${String(tIn)}" data-out="${String(tOut)}">${spans}</div>`;
  };
  const [r0, r1] = TITLE_T.reveal;
  const beats = COPY.beats
    .map(([big, small], i) => {
      const [a, b] = /** @type {[number, number]} */ (TITLE_T.beats[i]);
      return `<div class="panel">${line('big', String(big), a, b)}${line('small', String(small), a + 0.35, b)}</div>`;
    })
    .join('');
  const [p0, p1] = TITLE_T.payoff;
  // 片名和收尾那句都排在引文下面（这两个镜头都是 1:1 的整页），跟着布景的实际排版走
  const q = rects['#film-quote'];
  const payoffTop = q ? q.y + q.h + 56 : 800;
  const [c0, c1] = TITLE_T.claim;
  const zh = LANG === 'zh';
  /** 标题字：中文得意黑（只有一个字重），英文 Bricolage Grotesque 700，与官网一致（字重收一档、字距放松，字腔不糊） */
  const display = zh ? '400 1em/1.12 "Smiley Sans", "Bricolage Grotesque", sans-serif' : '700 1em/1.04 "Bricolage Grotesque", sans-serif';
  return `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><style>
${FONT_FACES}
* { box-sizing: border-box; margin: 0; }
html, body { width: ${String(W)}px; height: ${String(H)}px; background: transparent; overflow: hidden; }
body { position: relative; color: #16130f; font-family: "Bricolage Grotesque", "PingFang SC", "Noto Sans CJK SC", "WenQuanYi Zen Hei", sans-serif; -webkit-font-smoothing: antialiased; }
.line { visibility: hidden; }
.w { display: inline-block; white-space: pre; will-change: filter, opacity; }
.big { font: ${display}; letter-spacing: ${zh ? '0' : '-0.022em'}; font-variation-settings: "opsz" 96; }
.big .accent { background: linear-gradient(transparent 52%, #ffe14a 52%, #ffe14a 92%, transparent 92%); }
.small { margin-top: 30px; font: 600 26px/1.35 "Bricolage Grotesque", "PingFang SC", "Noto Sans CJK SC", sans-serif; color: #736c62; }
.panel { position: absolute; left: 112px; width: 520px; top: 50%; transform: translateY(-50%); }
.reveal { position: absolute; left: 160px; top: ${String(Math.round(payoffTop))}px; display: flex; align-items: baseline; gap: 40px; }
.panel .big { font-size: ${zh ? '84px' : '78px'}; }
.reveal .big { font: 750 124px/1 "Bricolage Grotesque", sans-serif; letter-spacing: -0.03em; font-variation-settings: "opsz" 96; }
.reveal .small { font: ${display}; font-size: ${zh ? '54px' : '46px'}; letter-spacing: ${zh ? '0' : '-0.016em'}; color: #16130f; margin-top: 0; }
.payoff { position: absolute; left: 160px; top: ${String(Math.round(payoffTop))}px; width: 1600px; }
.payoff .big { font-size: ${zh ? '88px' : '70px'}; }
.payoff .small { font-size: 28px; color: #48423b; }
.flood { position: absolute; inset: 0; background: #ffe14a; clip-path: circle(0px at ${String(FLOOD_AT[0])}px ${String(FLOOD_AT[1])}px); }
.claim { position: absolute; left: 160px; top: 50%; transform: translateY(-50%); color: #16130f; }
.claim .big { font-size: ${zh ? '176px' : '160px'}; line-height: ${zh ? '1.1' : '1.02'}; }
.claim .accent { background: linear-gradient(transparent 56%, #ffffff 56%, #ffffff 90%, transparent 90%); }
.end { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; color: #16130f; }
.lockup { display: flex; align-items: center; gap: 44px; }
.lockup img { width: 210px; height: 210px; }
.mark { font: 750 196px/1 "Bricolage Grotesque", sans-serif; letter-spacing: -0.03em; font-variation-settings: "opsz" 96; }
.cta { margin-top: 70px; padding: 20px 36px; border-radius: 16px; background: #16130f; color: #ffffff; font: 500 40px/1 ui-monospace, "SF Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace; }
.cta b { color: #ffe14a; font-weight: 500; }
.url { margin-top: 30px; font: 600 30px/1 "Bricolage Grotesque", sans-serif; color: #5c4f12; }
</style></head><body>
<div class="reveal">${line('big', String(COPY.reveal[0]), r0, r1)}${line('small', String(COPY.reveal[1]), r0 + 0.3, r1)}</div>
${beats}
<div class="payoff">${line('big', String(COPY.payoff[0]), p0, p1)}${line('small', /** @type {(n: number) => string} */ (COPY.payoff[1])(changeCount), p0 + 0.5, p1)}</div>
<div class="flood" id="flood"></div>
<div class="claim">${COPY.claim.map((text, i) => line('big', String(text), c0 + i * 0.25, c1, String(text).includes(COPY.claimAccent) ? COPY.claimAccent : '')).join('')}</div>
<div class="end" id="end"><div class="lockup"><img id="logo" src="${origin}/__brand/pawge-logo-ink.svg" alt=""><div class="mark" id="mark">${'Pawge'
    .split('')
    .map((ch) => `<span class="w">${ch}</span>`)
    .join('')}</div></div><div class="cta" id="cta">${esc(COPY.cta).replace('@pawge/sdk', '<b>@pawge/sdk</b>')}</div><div class="url" id="url">${esc(COPY.url)}</div></div>
<script>
const FLOOD = ${String(TITLE_T.flood)}, END = ${String(TITLE_T.end)};
const STAGGER = ${LANG === 'zh' ? '0.045' : '0.075'};
const clamp = (x) => Math.max(0, Math.min(1, x));
const expoOut = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
const inOut = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
/** 闭式弹簧（阻尼比约 0.6），任何一帧都能单独算出 */
const spring = (x) => (x <= 0 ? 0 : 1 - Math.exp(-6.5 * x) * Math.cos(9 * x));
function word(el, t, tIn, tOut, i) {
  const a = clamp((t - tIn - i * STAGGER) / 0.16);
  const b = clamp((t - tOut) / 0.2);
  const o = expoOut(a) * (1 - b);
  el.style.opacity = String(o);
  el.style.filter = o > 0.999 ? 'none' : 'blur(' + ((1 - expoOut(a)) * 8 + b * 8).toFixed(2) + 'px)';
}
window.seek = (t) => {
  let empty = true;
  for (const line of document.querySelectorAll('.line')) {
    const tIn = Number(line.dataset.in), tOut = Number(line.dataset.out);
    const on = t >= tIn && t < tOut + 0.2;
    line.style.visibility = on ? 'visible' : 'hidden';
    if (!on) continue;
    empty = false;
    line.querySelectorAll('.w').forEach((w, i) => word(w, t, tIn, tOut, i));
  }
  const flood = document.getElementById('flood');
  const f = inOut(clamp((t - FLOOD) / 0.55));
  flood.style.clipPath = 'circle(' + (f * 2300).toFixed(1) + 'px at ${String(FLOOD_AT[0])}px ${String(FLOOD_AT[1])}px)';
  if (f > 0) empty = false;
  const end = document.getElementById('end');
  end.style.visibility = t >= END ? 'visible' : 'hidden';
  if (t >= END) {
    empty = false;
    const k = t - END;
    const logo = document.getElementById('logo');
    const s = spring(k / 0.9);
    logo.style.transform = 'scale(' + (0.4 + 0.6 * s).toFixed(4) + ') rotate(' + ((1 - s) * -14).toFixed(2) + 'deg)';
    logo.style.opacity = String(clamp(k / 0.15));
    document.querySelectorAll('#mark .w').forEach((w, i) => word(w, t, END + 0.35, 1e9, i * 1.6));
    for (const [id, d] of [['cta', 1.0], ['url', 1.25]]) {
      const el = document.getElementById(id);
      const a = expoOut(clamp((k - d) / 0.4));
      el.style.opacity = String(a);
      el.style.filter = a > 0.999 ? 'none' : 'blur(' + ((1 - a) * 8).toFixed(2) + 'px)';
    }
  }
  return empty;
};
</script></body></html>`;
}

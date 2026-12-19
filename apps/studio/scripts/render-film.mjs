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
const WORLD_END = 22.0;
const DURATION = 29.6;

/**
 * 排期（成片秒）：[时刻, 宠物序号, 动作, 目标选择器]。动作是技能 id，或 goto（走到某个元素上）、unmount（退场）。
 * 负数时刻在开片前点播，开片第一帧宠物就已经在演。宠物闲下来会自己溜达，所以每段戏前先把它叫回位置。
 * 同一时间只有一段技能能动页面，排期要错开；`PAWGE_FILM_DRY=1` 能看到每段实际的起止。
 */
const CASTS = /** @type {Array<[number, number, string, string]>} */ ([
  [-0.3, 0, 'pluck-glyph', '#film-title'],
  [4.4, 1, 'goto', '#film-nook'],
  [4.6, 0, 'goto', '#film-quote'],
  [6.2, 1, 'tongue-pull', '#film-save'],
  // 中文版的标题短、导语窄，书签精灵第一次常走不到引文上：盖章前再叫一次（英文版不需要，加了反而改掉它已经拍好的走位）
  ...(LANG === 'zh' ? /** @type {Array<[number, number, string, string]>} */ ([[7.8, 0, 'goto', '#film-quote']]) : []),
  [9.2, 0, 'stamp', '#film-lead'],
  [9.6, 1, 'goto', '#film-nook'],
  [13.0, 1, 'camouflage', '#film-nook'],
  [14.6, 0, 'fold-corner', '#card-a'],
  [21.0, -1, 'unmount', ''],
]);

/**
 * 镜头（成片秒）：t 起用 move 秒推到新机位。win：全屏或右侧窗口；focus：布景里的焦点（选择器 + 偏移，或坐标）；
 * zoom：1 为窗口刚好装下整页的高度。
 * @typedef {{ t: number, move: number, win: 'full' | 'split', focus: [string, number, number] | [number, number], zoom: number }} Shot
 */
const SHOTS = /** @type {Shot[]} */ ([
  { t: 0, move: 0, win: 'full', focus: ['#film-title', -0.05, -0.55], zoom: 1.55 },
  { t: 3.3, move: 0.75, win: 'split', focus: [960, 560], zoom: 1 },
  { t: 6.1, move: 0.6, win: 'split', focus: ['#film-save', 0.55, 0.9], zoom: 1.85 },
  { t: 9.1, move: 0.6, win: 'split', focus: [820, 480], zoom: 1.7 },
  { t: 13.1, move: 0.6, win: 'split', focus: ['#film-nook', -0.1, -0.45], zoom: 1.85 },
  { t: 16.7, move: 0.6, win: 'split', focus: [1560, 330], zoom: 1.5 },
  { t: 19.8, move: 0.8, win: 'full', focus: [960, 540], zoom: 1 },
]);

/**
 * README 静帧：[名字, 成片秒, 中心点（选择器 + 相对它左上角的偏移，CSS 像素）]，每张截布景里 720 × 450 的一块，按 2 倍像素出 1440 × 900。
 * 时刻都在动作最好看的那一下：字在半空、舌头勾住按钮、印章刚落、身子已经变黄。
 * @type {Array<[string, number, [string, number, number]]>}
 */
const STILLS = [
  ['pluck', 1.5, ['#film-title', 300, 10]],
  ['tongue', 7.5, ['#film-save', 180, 110]],
  ['stamp', 12.6, ['#film-lead', 540, 70]],
  ['camouflage', 15.6, ['#film-nook', 260, 85]],
];

/** 右侧窗口（左边留给标题） */
const SPLIT = { x: 660, y: 96, w: 1176, h: 888, r: 28 };

const COPY = {
  zh: {
    reveal: ['Pawge', '给网页养只宠物'],
    beats: [
      ['拽一下按钮', '像素变色龙 · 吐舌拽按钮'],
      ['读完的段落，\n盖个章', '书签精灵 · 读完盖章'],
      ['变成脚下的颜色', '像素变色龙 · 拟态变色'],
      ['折一个书角', '书签精灵 · 折个书签角'],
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
      ['Hides in plain sight', 'Pixel chameleon · Camouflage'],
      ['Dog-ears a corner', 'Bookmark sprite · Dog-ear'],
    ],
    payoff: ['When it leaves, the page is exactly as it was.', (/** @type {number} */ n) => `Changes left on the page: ${String(n)}`],
    claim: ['Keep a pet', 'on your page.'],
    claimAccent: 'pet',
    cta: 'npm install @pawge/sdk',
    url: 'github.com/muquew/pawge',
  },
}[LANG];

/** 字幕层的时刻（成片秒）：[入, 出] */
const TITLE_T = { reveal: [3.75, 5.95], beats: [[6.45, 8.95], [9.45, 12.95], [13.45, 16.45], [16.95, 19.55]], payoff: [21.3, 22.9], flood: 22.85, claim: [23.15, 25.55], end: 25.65 };

const SANS_ZH = process.env['PAWGE_FILM_SANS_ZH'];
const DRY = process.env['PAWGE_FILM_DRY'] !== undefined;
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
  await page.goto(`${origin}/film.html?lang=${LANG}`);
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
    for (const sel of ['#film-title', '#film-lead', '#film-save', '#film-nook', '#card-a']) {
      const r = globalThis.document.querySelector(sel)?.getBoundingClientRect();
      if (r) out[sel] = { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    return out;
  });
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
    if (DRY && i >= 0 && i % 15 === 0) await page.screenshot({ path: join(worldDir, `dry-${(i / FPS).toFixed(1).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 80, scale: 'css' });
    if (!DRY && i >= 0) await page.screenshot({ path: join(worldDir, `${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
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
  console.log(worldDir);
  process.exit(0);
}

// ── 第 3 遍：合成 ──
/** @param {number} x */
const inOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
/** @param {Shot} s */
const shotState = (s) => {
  const win = s.win === 'full' ? { x: 0, y: 0, w: W, h: H, r: 0 } : SPLIT;
  /** @type {[number, number]} */
  let c;
  if (typeof s.focus[0] === 'string') {
    const r = rects[s.focus[0]];
    if (!r) throw new Error(`no rect ${s.focus[0]}`);
    c = [r.x + r.w * (0.5 + Number(s.focus[1])), r.y + r.h * (0.5 + Number(s.focus[2]))];
  } else c = [Number(s.focus[0]), Number(s.focus[1])];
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
  plan.push({
    world: Math.min(i, worldFrames - 1),
    crop: [(cx - cw / 2) * DPR, (cy - ch / 2) * DPR, cw * DPR, ch * DPR].map((n) => Math.round(n)),
    win: [s.x, s.y, s.w, s.h, s.r].map((n) => Math.round(n)),
  });
}
writeFileSync(join(work, 'plan.json'), JSON.stringify(plan));
writeFileSync(
  join(work, 'stills.json'),
  JSON.stringify(
    STILLS.map(([name, v, [sel, dx, dy]]) => {
      const r = rects[sel];
      if (!r) throw new Error(`no rect ${sel}`);
      const cx = Math.min(W - 360, Math.max(360, r.x + dx));
      const cy = Math.min(H - 225, Math.max(225, r.y + dy));
      return { out: join(REPO, `.github/assets/still-${LANG}-${name}.jpg`), world: Math.round(v * FPS), box: [cx - 360, cy - 225, cx + 360, cy + 225].map((n) => Math.round(n * DPR)) };
    }),
  ),
);
const PY = `import json, os, sys
from PIL import Image, ImageDraw, ImageFilter
work = sys.argv[1]
W, H = 1920, 1080
plan = json.load(open(os.path.join(work, 'plan.json')))
ground = Image.new('RGB', (W, H), (244, 243, 240))
masks, shadows = {}, {}
def mask(w, h, r):
    k = (w, h, r)
    if k not in masks:
        m = Image.new('L', (w * 2, h * 2), 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, w * 2 - 1, h * 2 - 1), r * 2, fill=255)
        masks[k] = m.resize((w, h), Image.LANCZOS)
    return masks[k]
def shadow(x, y, w, h, r):
    k = (x, y, w, h, r)
    if k not in shadows:
        q = Image.new('L', (W // 4, H // 4), 0)
        ImageDraw.Draw(q).rounded_rectangle(((x) // 4, (y + 28) // 4, (x + w) // 4, (y + h + 28) // 4), max(1, r // 4), fill=70)
        shadows[k] = q.filter(ImageFilter.GaussianBlur(12)).resize((W, H), Image.BILINEAR)
    return shadows[k]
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
        frame.paste((40, 32, 22), (0, 0), shadow(x, y, w, h, r))
        frame.paste(view, (x, y), mask(w, h, r))
    t = os.path.join(work, 'titles', '%05d.png' % i)
    if os.path.exists(t):
        over = Image.open(t).convert('RGBA')
        frame = Image.alpha_composite(frame.convert('RGBA'), over).convert('RGB')
    frame.save(os.path.join(work, 'out', '%05d.jpg' % i), quality=93)
    if i % 60 == 0:
        print('composite', i, len(plan), flush=True)
for s in json.load(open(os.path.join(work, 'stills.json'))):
    Image.open(os.path.join(work, 'world', '%05d.jpg' % s['world'])).crop(tuple(s['box'])).save(s['out'], quality=88)
    print(s['out'])
`;
writeFileSync(join(work, 'composite.py'), PY);
execFileSync('python3', ['-I', join(work, 'composite.py'), work], { stdio: 'inherit' });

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
  const [c0, c1] = TITLE_T.claim;
  const zh = LANG === 'zh';
  /** 标题字：中文得意黑（只有一个字重），英文 Bricolage Grotesque 800，与官网一致 */
  const display = zh ? '400 1em/1.12 "Smiley Sans", "Bricolage Grotesque", sans-serif' : '800 1em/1.02 "Bricolage Grotesque", sans-serif';
  return `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><style>
${FONT_FACES}
* { box-sizing: border-box; margin: 0; }
html, body { width: ${String(W)}px; height: ${String(H)}px; background: transparent; overflow: hidden; }
body { position: relative; color: #16130f; font-family: "Bricolage Grotesque", "PingFang SC", "Noto Sans CJK SC", "WenQuanYi Zen Hei", sans-serif; -webkit-font-smoothing: antialiased; }
.line { visibility: hidden; }
.w { display: inline-block; white-space: pre; will-change: filter, opacity; }
.big { font: ${display}; letter-spacing: ${zh ? '-0.01em' : '-0.035em'}; font-variation-settings: "opsz" 96; }
.big .accent { background: linear-gradient(transparent 52%, #ffe14a 52%, #ffe14a 92%, transparent 92%); }
.small { margin-top: 30px; font: 600 26px/1.35 "Bricolage Grotesque", "PingFang SC", "Noto Sans CJK SC", sans-serif; color: #736c62; }
.panel, .reveal { position: absolute; left: 112px; width: 520px; top: 50%; transform: translateY(-50%); }
.panel .big { font-size: ${zh ? '84px' : '78px'}; }
.reveal .big { font: 800 150px/1 "Bricolage Grotesque", sans-serif; letter-spacing: -0.045em; font-variation-settings: "opsz" 96; }
.reveal .small { font: ${display}; font-size: ${zh ? '54px' : '46px'}; letter-spacing: ${zh ? '0' : '-0.025em'}; color: #16130f; margin-top: 26px; }
.payoff { position: absolute; left: 160px; top: 712px; width: 1600px; }
.payoff .big { font-size: ${zh ? '88px' : '70px'}; }
.payoff .small { font-size: 28px; color: #48423b; }
.flood { position: absolute; inset: 0; background: #16130f; clip-path: circle(0px at 1248px 540px); }
.claim { position: absolute; left: 160px; top: 50%; transform: translateY(-50%); color: #ffffff; }
.claim .big { font-size: ${zh ? '176px' : '160px'}; line-height: ${zh ? '1.1' : '1'}; }
.claim .accent { background: none; color: #ffe14a; }
.end { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; color: #ffffff; }
.lockup { display: flex; align-items: center; gap: 44px; }
.lockup img { width: 210px; height: 210px; }
.mark { font: 800 196px/1 "Bricolage Grotesque", sans-serif; letter-spacing: -0.05em; font-variation-settings: "opsz" 96; }
.cta { margin-top: 70px; padding: 20px 36px; border-radius: 16px; background: rgb(255 255 255 / 0.08); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.14); font: 500 40px/1 ui-monospace, "SF Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace; }
.cta b { color: #ffe14a; font-weight: 500; }
.url { margin-top: 28px; font: 600 30px/1 "Bricolage Grotesque", sans-serif; color: #aaa398; }
</style></head><body>
<div class="reveal">${line('big', String(COPY.reveal[0]), r0, r1)}${line('small', String(COPY.reveal[1]), r0 + 0.3, r1)}</div>
${beats}
<div class="payoff">${line('big', String(COPY.payoff[0]), p0, p1)}${line('small', /** @type {(n: number) => string} */ (COPY.payoff[1])(changeCount), p0 + 0.5, p1)}</div>
<div class="flood" id="flood"></div>
<div class="claim">${COPY.claim.map((text, i) => line('big', String(text), c0 + i * 0.25, c1, String(text).includes(COPY.claimAccent) ? COPY.claimAccent : '')).join('')}</div>
<div class="end" id="end"><div class="lockup"><img id="logo" src="${origin}/__brand/pawge-logo.svg" alt=""><div class="mark" id="mark">${'Pawge'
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
  flood.style.clipPath = 'circle(' + (f * 2300).toFixed(1) + 'px at 1248px 540px)';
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

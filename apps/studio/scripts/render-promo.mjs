// @ts-check
/**
 * 渲染门面宣传图（README 头图与三张矢量插画，docs/ART_DIRECTION.md 第 5 节）：
 * 宠物取自真实躯体后端（portrait.html），页面、纸张、荧光笔、印章等全部是矢量。
 * 先 `pnpm --filter @pawge/studio build` 与 `pnpm --filter @pawge/site build`（标题宋体子集由官网构建生成），
 * 再 `node apps/studio/scripts/render-promo.mjs`。
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(HERE, '../dist');
const REPO = resolve(HERE, '../../..');
const LOGO = await readFile(join(REPO, 'brand/pawge-logo-coral.svg'), 'utf8');
/** 标题字体与官网相同（docs/SITE_DESIGN.md 第 7 节）：拉丁用 Source Serif 4 Display Black，中文用思源宋体 Heavy 子集 */
const fontData = async (/** @type {string} */ rel) => {
  try {
    return (await readFile(join(REPO, 'apps/site/public/fonts', rel))).toString('base64');
  } catch {
    throw new Error(`缺少 apps/site/public/fonts/${rel}：先运行 pnpm --filter @pawge/site build`);
  }
};
const FONTS = `@font-face{font-family:"Pawge Serif Latin";font-weight:900;src:url(data:font/woff2;base64,${await fontData('source-serif-display-black-latin.woff2')}) format("woff2")}
@font-face{font-family:"Pawge Serif ZH";font-weight:900;src:url(data:font/woff2;base64,${await fontData('display-zh.woff2')}) format("woff2")}`;
const SERIF = '"Pawge Serif Latin","Pawge Serif ZH",serif';

/** 宣传图用到的宠物立绘：名字 → portrait.html 查询参数（size 为站高 CSS 像素，dpr 决定清晰度） */
const PETS = /** @type {Record<string, Record<string, string | number>>} */ ({
  sit: { subject: 'bookmark', backend: 'rig', size: 150, turn: 0.5, pose: 'sit', expression: 'happy', t: 1.5, dpr: 4 },
  wave: { subject: 'bookmark', backend: 'rig', size: 150, turn: 0.5, pose: 'wave', expression: 'joy', t: 0.9, dpr: 4 },
  read: { subject: 'bookmark', backend: 'rig', size: 150, turn: 0.5, pose: 'read', expression: 'focused', t: 1.2, dpr: 4 },
  cham: { subject: 'chameleon', backend: 'pixel', size: 128, dpr: 1, turn: 0.5, expression: 'curious', pose: 'look', t: 1 },
  shot: { subject: 'chameleon', backend: 'pixel', size: 128, dpr: 1, turn: 0.5, facing: -1, pose: 'x-tongueShot', t: 0.45 },
});

/** 与官网同一套令牌（apps/site/src/styles/site.css） */
const THEMES = {
  light: { bg: '#ffffff', glowA: 'rgb(232 85 62 / 0.10)', glowB: 'rgb(247 246 244 / 1)', ink: '#1c1a19', soft: '#6b6560', card: '#ffffff', bar: '#f7f6f4', line: '#e7e4e0', accent: '#e8553e', deep: '#c0412b', mark: 'rgb(255 199 60 / 0.55)', shadow: 'rgb(0 0 0 / 0.18)', cover: 'linear-gradient(180deg,#ffd9b8,#ffc1a1 45%,#f7a58c)', btn: '#1c1a19', btnInk: '#ffffff' },
  dark: { bg: '#0f0e0d', glowA: 'rgb(255 122 99 / 0.10)', glowB: 'rgb(22 21 20 / 1)', ink: '#f5f3f0', soft: '#a39d97', card: '#1a1918', bar: '#161514', line: '#2a2826', accent: '#ff7a63', deep: '#ff8f7a', mark: 'rgb(255 199 60 / 0.35)', shadow: 'rgb(0 0 0 / 0.6)', cover: 'linear-gradient(180deg,#b9806a,#a5644f 50%,#8c4e3e)', btn: '#f5f3f0', btnInk: '#0f0e0d' },
};

const SANS = '"Inter","HarmonyOS Sans SC","PingFang SC","Noto Sans SC",sans-serif';

/** @param {keyof typeof THEMES} theme */
function css(theme) {
  const c = THEMES[theme];
  return `${FONTS}
  *{box-sizing:border-box;margin:0}
  body{width:var(--w);height:var(--h);overflow:hidden;background:${c.bg};color:${c.ink};font-family:${SANS};position:relative;-webkit-font-smoothing:antialiased}
  .glow{position:absolute;border-radius:50%;filter:blur(30px);background:radial-gradient(closest-side,${c.glowA},transparent 70%),radial-gradient(closest-side at 30% 60%,${c.glowB},transparent 70%)}
  .pet{position:absolute;display:block}
  .px{image-rendering:pixelated}
  .win{position:absolute;background:${c.card};border-radius:16px;border:1px solid ${c.line};overflow:hidden;box-shadow:0 2px 4px rgb(60 40 30 / .05),0 16px 36px -12px rgb(60 40 30 / .18),0 50px 100px -40px ${c.shadow}}
  .bar{height:36px;border-bottom:1px solid ${c.line};background:${c.bar};display:flex;align-items:center;gap:6px;padding:0 14px}
  .bar i{width:9px;height:9px;border-radius:50%;background:${c.line}}
  .url{margin:0 auto;font:500 10.5px/1 ${SANS};color:${c.soft};background:${c.card};border:1px solid ${c.line};border-radius:6px;padding:6px 0;width:46%;text-align:center}
  .body{position:absolute;inset:36px 0 0 0;padding:28px 32px}
  .kick{font:700 9.5px/1 ${SANS};letter-spacing:.14em;text-transform:uppercase;color:${c.deep};margin-bottom:8px}
  .title{font:900 30px/1.1 ${SERIF};letter-spacing:-.02em;margin-bottom:12px}
  .text{font:400 13px/1.85 ${SANS};color:${c.ink};margin-bottom:10px}
  .text.dim{color:${c.soft}}
  mark{color:inherit;background:linear-gradient(100deg,transparent .15em,${c.mark} .25em,${c.mark} calc(100% - .3em),transparent calc(100% - .15em)) 0 62%/100% .62em no-repeat;padding:0 .1em}
  .cover{position:absolute;border-radius:12px;overflow:hidden;background:${c.cover}}
  .cover .sun{position:absolute;left:62%;top:24%;width:34px;height:34px;border-radius:50%;background:#fff4dc;box-shadow:0 0 30px 10px rgb(255 244 220 / .6)}
  .cover .h1{position:absolute;left:-20%;bottom:-40%;width:90%;height:90%;border-radius:50%;background:#e9826c}
  .cover .h2{position:absolute;right:-25%;bottom:-40%;width:95%;height:80%;border-radius:50%;background:#d8664f}
  .card{position:absolute;border:1px solid ${c.line};border-radius:12px;background:${c.bar};padding:14px 16px;font:600 12.5px/1.35 ${SANS}}
  .card small{display:block;font:400 11.5px/1.6 ${SANS};color:${c.soft};margin-top:6px}
  .btn{display:inline-block;margin-top:10px;font:600 10.5px/1 ${SANS};padding:6px 11px;border-radius:999px;background:${c.btn};color:${c.btnInk}}
  .wm{font:800 34px/1 ${SANS};letter-spacing:-.03em}
  .tag{font:900 60px/1.02 ${SERIF};letter-spacing:-.025em}
  .tag em{font-style:normal}
  .zh{font:900 22px/1.4 ${SERIF};color:${c.soft};text-spacing-trim:trim-both}
  .facts{font:500 13px/1 ${SANS};color:${c.soft};display:flex;gap:18px}
  .facts b{color:${c.ink};font-weight:650}
  svg{position:absolute;overflow:visible}`;
}

/** 双圈印章，外圈带缺墨（与 kit-skills 的盖章同一造型） */
const stamp = (x, y, r, rot, label, color) => `<svg style="left:${x - r}px;top:${y - r}px" width="${r * 2}" height="${r * 2}"><g transform="rotate(${rot} ${r} ${r})" fill="none" stroke="${color}" opacity=".92">
  <circle cx="${r}" cy="${r}" r="${r - 2}" stroke-width="${r * 0.07}" stroke-dasharray="${r * 1.9} ${r * 0.1} ${r * 2.4} ${r * 0.16} ${r * 9}"/>
  <circle cx="${r}" cy="${r}" r="${r * 0.76}" stroke-width="${r * 0.03}"/>
  <text x="${r}" y="${r + r * 0.15}" text-anchor="middle" fill="${color}" stroke="none" font-family="Inter" font-weight="800" font-size="${r * 0.4}" letter-spacing="${r * 0.03}">${label}</text></g></svg>`;

/** 一扇浏览器窗口：x, y, w, h 为 CSS 像素；inner 为正文 HTML */
const win = (x, y, w, h, url, inner) => `<div class="win" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><div class="bar"><i></i><i></i><i></i><div class="url">${url}</div></div><div class="body">${inner}</div></div>`;

/** @typedef {Record<string, {src: string, w: number, h: number}>} Pets */

/** README 头图：左侧品牌与标语，右侧一扇真网页，书签精灵坐在窗口上沿，变色龙爬在窗口左下角 @param {Pets} P @param {keyof typeof THEMES} theme */
function banner(P, theme) {
  const c = THEMES[theme];
  const k = 0.62;
  const s = { src: P.sit.src, w: P.sit.w * k, h: P.sit.h * k };
  // 像素画按整数倍缩放：128 站高的立绘半尺寸显示，2 倍像素比下每个美术像素恰好 2 个物理像素
  const ch = { src: P.cham.src, w: P.cham.w / 2, h: P.cham.h / 2 };
  const W = { x: 690, y: 170, w: 520, h: 360 };
  return `<div class="glow" style="left:560px;top:40px;width:800px;height:620px"></div>
  <div style="position:absolute;left:84px;top:150px;display:flex;align-items:center;gap:14px"><div style="width:52px;height:52px">${LOGO.replace('<svg ', '<svg width="52" height="52" ')}</div><span class="wm">Pawge</span></div>
  <div class="tag" style="position:absolute;left:82px;top:236px">Turn any webpage<br><em>into its little world.</em></div>
  <div class="zh" style="position:absolute;left:84px;top:384px">把整张网页，变成它的小世界。</div>
  <div class="facts" style="position:absolute;left:84px;top:440px"><span><b>Open source</b></span><span>One script tag</span><span>Zero network requests</span><span>React · Vue · Svelte</span></div>
  ${win(W.x, W.y, W.w, W.h, 'your-site.com/blog/the-life-of-a-page', `
    <div style="width:290px"><div class="kick">Essay · 3 min read</div><div class="title">The life of a page</div>
    <div class="text">Every open book holds a little unread time. <mark>A bookmark remembers where you stopped,</mark> and which sentence you lingered on.</div>
    <div class="text dim">Some sentences are meant for one breath; others ask you to stop and say them again.</div></div>
    <div class="cover" style="left:350px;top:28px;width:136px;height:120px"><span class="sun"></span><span class="h1"></span><span class="h2"></span></div>
    <div class="card" style="left:350px;top:160px;width:136px">Paper remembers its folds<br><span class="btn">Save</span></div>`)}
  ${stamp(W.x + 268, W.y + 318, 26, -14, 'READ', c.accent)}
  <img class="pet" src="${s.src}" style="left:${W.x + W.w - 150 - s.w / 2}px;top:${W.y - s.h + 24}px;width:${s.w}px">
  <img class="pet px" src="${ch.src}" style="left:${W.x - ch.w * 0.42}px;top:${W.y + W.h - ch.h + 6}px;width:${ch.w}px">`;
}

/** 三张插画：荧光笔、盖章、舌头叼字；画面不放说明文字，说明写在 README @param {Pets} P @param {keyof typeof THEMES} theme @param {string} kind */
function scene(P, theme, kind) {
  const c = THEMES[theme];
  const W = { x: 90, y: 70, w: 620, h: 420 };
  const glow = `<div class="glow" style="left:60px;top:30px;width:680px;height:520px"></div>`;
  if (kind === 'highlight') {
    const r = { src: P.read.src, w: P.read.w * 0.72, h: P.read.h * 0.72 };
    return glow + win(W.x, W.y, W.w, W.h, 'your-site.com/notes/slow-reading', `
      <div style="width:330px"><div class="kick">Notes · 6 min read</div><div class="title">On slow reading</div>
      <div class="text">Some pages deserve a second look. <mark>Read a line twice, fold a corner,</mark> leave a little mark that says you were here.</div>
      <div class="text">Three books a season is plenty. <mark>Write down the line that stopped you.</mark></div>
      <div class="text dim">A finished chapter beats ten open tabs.</div></div>
      <div class="card" style="left:392px;top:190px;width:196px">Keep a reading list<small>The line that stopped you is the one worth keeping.</small><span class="btn">Save for later</span></div>`) +
      `<img class="pet" src="${r.src}" style="left:${W.x + 32 + 392 + 140 - r.w / 2}px;top:${W.y + 36 + 190 - r.h + 34}px;width:${r.w}px">`;
  }
  if (kind === 'stamp') {
    const w = { src: P.wave.src, w: P.wave.w * 0.72, h: P.wave.h * 0.72 };
    return glow + win(W.x, W.y, W.w, W.h, 'your-site.com/notes/this-week', `
      <div class="kick">This week</div><div class="title">Finish one thing</div>
      <div class="text" style="width:520px">A finished chapter beats ten open tabs. Stamp it and move on.</div>
      <div class="card" style="left:32px;top:178px;width:250px;height:150px">Chapter 7 · The lighthouse<small>Read on the train, twice. The ending is worth it.</small><span class="btn">Mark as read</span></div>
      <div class="card" style="left:300px;top:178px;width:250px;height:150px">Chapter 8 · Low tide<small>Next up. Bring a pencil.</small></div>`) +
      stamp(W.x + 236, W.y + 36 + 300, 40, -12, 'DONE', c.accent) +
      `<img class="pet" src="${w.src}" style="left:${W.x + 32 + 300 + 190 - w.w / 2}px;top:${W.y + 36 + 178 - w.h + 6}px;width:${w.w}px">`;
  }
  const s = { src: P.shot.src, w: P.shot.w / 2, h: P.shot.h / 2 };
  return glow + win(W.x, W.y, W.w, W.h, 'your-site.com', `
    <div class="kick">Hello there</div>
    <div style="font:800 76px/1 'Inter Display',Inter,sans-serif;letter-spacing:-.04em;margin-top:18px">Hello, w<span style="display:inline-block;width:.6em"></span>rld</div>
    <div class="text dim" style="margin-top:22px;width:420px">A tiny chameleon lives on this page. Keep an eye on your letters.</div>`) +
    `<svg style="left:0;top:0" width="800" height="560"><path d="M${W.x + 270} ${W.y + 150} Q ${W.x + 420} ${W.y + 60} ${W.x + W.w - s.w - 50} ${W.y + W.h - s.h * 0.55}" fill="none" stroke="${c.accent}" stroke-width="2.5" stroke-dasharray="2 9" stroke-linecap="round" opacity=".6"/></svg>` +
    `<div style="position:absolute;left:${W.x + W.w - s.w - 84}px;top:${W.y + W.h - s.h * 0.55 - 44}px;font:800 56px/1 'Inter Display',Inter,sans-serif;color:${c.accent};transform:rotate(-18deg)">o</div>` +
    `<img class="pet px" src="${s.src}" style="left:${W.x + W.w - s.w - 30}px;top:${W.y + W.h - s.h + 4}px;width:${s.w}px">`;
}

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
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  /** @type {Record<string, {src: string, w: number, h: number}>} */
  const P = {};
  for (const [name, params] of Object.entries(PETS)) {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    await page.goto(`http://127.0.0.1:${String(port)}/portrait.html?${qs.toString()}`);
    const r = await page.evaluate(() => globalThis.window.__pawgePortrait);
    if (!r) throw new Error(`no portrait ${name}`);
    const dpr = Number(params.dpr ?? 2);
    P[name] = { src: r.png, w: r.width / dpr, h: r.height / dpr };
  }
  const jobs = /** @type {Array<[string, number, number, (t: keyof typeof THEMES) => string, keyof typeof THEMES]>} */ ([
    ['.github/assets/banner-light.png', 2560, 1280, (t) => banner(P, t), 'light'],
    ['.github/assets/banner-dark.png', 2560, 1280, (t) => banner(P, t), 'dark'],
    ['.github/assets/promo-highlight.png', 1600, 1120, (t) => scene(P, t, 'highlight'), 'light'],
    ['.github/assets/promo-stamp.png', 1600, 1120, (t) => scene(P, t, 'stamp'), 'light'],
    ['.github/assets/promo-tongue.png', 1600, 1120, (t) => scene(P, t, 'tongue'), 'light'],
  ]);
  // 版面按一半尺寸排，2 倍像素比截图：文字与矢量更锐利
  const shot = await browser.newPage({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 2 });
  for (const [out, w0, h0, body, theme] of jobs) {
    const w = w0 / 2;
    const h = h0 / 2;
    await shot.setViewportSize({ width: w, height: h });
    await shot.setContent(`<!doctype html><meta charset="utf-8"><style>:root{--w:${String(w)}px;--h:${String(h)}px}${css(theme)}</style><body>${body(theme)}</body>`);
    await shot.evaluate(() => globalThis.document.fonts.ready);
    await shot.screenshot({ path: join(REPO, out) });
    console.log(`${out}  ${String(w0)}×${String(h0)}`);
  }
} finally {
  await browser.close();
  server.close();
}

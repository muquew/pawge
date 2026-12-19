// @ts-check
/**
 * 渲染门面宣传图（docs/BRAND.md 第 7 节）：README 头图（深浅两版）与 Pet Studio 截图。
 * 头图右边是短片里截出的真实静帧，不画假页面，所以先跑 `node apps/studio/scripts/render-film.mjs en`；
 * 另需 `pnpm --filter @pawge/studio build` 与 `pnpm --filter @pawge/site build`（标题宋体子集由官网构建生成），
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
/** Studio 截图拍在宠物入场后的第几秒（假时钟 + 固定随机种子，每次拍出来一样） */
const STUDIO_AT_SEC = 9;

/** 与官网同一套令牌（apps/site/src/styles/site.css） */
const THEMES = {
  light: { bg: '#ffffff', ink: '#1c1a19', soft: '#6b6560', line: '#e7e4e0', shadow: 'rgb(60 40 30 / 0.20)' },
  dark: { bg: '#0f0e0d', ink: '#f5f3f0', soft: '#a39d97', line: '#2a2826', shadow: 'rgb(0 0 0 / 0.65)' },
};

const SANS = '"Inter","HarmonyOS Sans SC","PingFang SC","Noto Sans SC",sans-serif';

/** @param {keyof typeof THEMES} theme */
function css(theme) {
  const c = THEMES[theme];
  return `${FONTS}
  *{box-sizing:border-box;margin:0}
  body{width:var(--w);height:var(--h);overflow:hidden;background:${c.bg};color:${c.ink};font-family:${SANS};position:relative;-webkit-font-smoothing:antialiased}
  .wm{font:800 34px/1 ${SANS};letter-spacing:-.03em}
  .tag{font:900 60px/1.02 ${SERIF};letter-spacing:-.025em}
  .tag em{font-style:normal}
  .zh{font:900 22px/1.4 ${SERIF};color:${c.soft};text-spacing-trim:trim-both}
  .shot{position:absolute;display:block;border-radius:14px;outline:1px solid ${c.line};box-shadow:0 2px 4px rgb(60 40 30 / .06),0 18px 40px -14px ${c.shadow},0 60px 110px -50px ${c.shadow}}
  .cap{position:absolute;font:600 12px/1 ${SANS};letter-spacing:.01em}`;
}

/** 静帧（由 render-film.mjs 从短片的布景帧里截出，是真实页面上的真实效果）→ data URL */
const still = async (/** @type {string} */ name) => {
  try {
    return `data:image/jpeg;base64,${(await readFile(join(REPO, `.github/assets/${name}.jpg`))).toString('base64')}`;
  } catch {
    throw new Error(`缺少 .github/assets/${name}.jpg：先运行 node apps/studio/scripts/render-film.mjs en`);
  }
};

/**
 * README 头图：左边品牌与标语，右边两张叠放的短片静帧（揪字颠球在前、吐舌拽按钮在后），不画假页面。
 * @param {{ front: string, back: string }} S @param {keyof typeof THEMES} theme
 */
function banner(S, theme) {
  const c = THEMES[theme];
  return `<div style="position:absolute;left:84px;top:170px;display:flex;align-items:center;gap:14px"><div style="width:52px;height:52px">${LOGO.replace('<svg ', '<svg width="52" height="52" ')}</div><span class="wm">Pawge</span></div>
  <div class="tag" style="position:absolute;left:82px;top:256px">Turn any webpage<br><em>into its little world.</em></div>
  <div class="zh" style="position:absolute;left:84px;top:404px">把整张网页，变成它的小世界。</div>
  <img class="shot" src="${S.back}" style="left:900px;top:40px;width:340px" alt="">
  <img class="shot" src="${S.front}" style="left:620px;top:230px;width:430px" alt="">
  <div class="cap" style="left:620px;top:${230 + 269 + 14}px;color:${c.soft}">Letter Juggle · Bookmark sprite</div>
  <div class="cap" style="left:1066px;top:${40 + 213 + 14}px;color:${c.soft}">Tongue Tug · Pixel chameleon</div>`;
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
  const S = { front: await still('still-en-pluck'), back: await still('still-en-tongue') };
  const jobs = /** @type {Array<[string, number, number, (t: keyof typeof THEMES) => string, keyof typeof THEMES]>} */ ([
    ['.github/assets/banner-light.png', 2560, 1280, (t) => banner(S, t), 'light'],
    ['.github/assets/banner-dark.png', 2560, 1280, (t) => banner(S, t), 'dark'],
  ]);
  // 版面按一半尺寸排，2 倍像素比截图：文字更锐利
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
  // Pet Studio：拓扑试验场上放一只书签精灵、一只变色龙，等它们落地走几步再拍；时钟定在下午（宠物有作息），随机数定种子
  const studio = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const START = new Date('2026-06-20T06:00:00Z').getTime();
  await studio.clock.install({ time: START });
  await studio.clock.pauseAt(START + 1000);
  await studio.addInitScript(() => {
    let a = 0x9e3779b9;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
  await studio.goto(`http://127.0.0.1:${String(port)}/index.html?kinds=bookmark,chameleon`);
  for (let i = 0; i < STUDIO_AT_SEC * 30; i++) await studio.clock.runFor(1000 / 30);
  await studio.screenshot({ path: join(REPO, '.github/assets/studio.png') });
  console.log('.github/assets/studio.png  2560×1600');
} finally {
  await browser.close();
  server.close();
}

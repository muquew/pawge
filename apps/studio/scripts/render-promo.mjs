// @ts-check
/**
 * 渲染门面宣传图（README 头图与三张矢量插画，docs/ART_DIRECTION.md 第 5 节）：
 * 宠物取自真实躯体后端（portrait.html），页面、纸张、荧光笔、印章等全部是矢量。
 * 先 `pnpm --filter @pawge/studio build`，再 `node apps/studio/scripts/render-promo.mjs`。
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

/** 宣传图用到的宠物立绘：名字 → portrait.html 查询参数 */
const PETS = /** @type {Record<string, Record<string, string | number>>} */ ({
  sit: { subject: 'bookmark', backend: 'rig', size: 300, turn: 0.5, pose: 'sit', expression: 'happy', t: 1.5, dpr: 3 },
  wave: { subject: 'bookmark', backend: 'rig', size: 300, turn: 0.5, pose: 'wave', expression: 'joy', t: 0.9, dpr: 3 },
  read: { subject: 'bookmark', backend: 'rig', size: 300, turn: 0.5, pose: 'read', expression: 'focused', t: 1.2, dpr: 3 },
  front: { subject: 'bookmark', backend: 'rig', size: 300, turn: 0, expression: 'happy', dpr: 3 },
  cham: { subject: 'chameleon', backend: 'pixel', size: 224, dpr: 1, turn: 0.5, facing: -1, expression: 'curious', pose: 'look', t: 1 },
  shot: { subject: 'chameleon', backend: 'pixel', size: 256, dpr: 1, turn: 0.5, facing: -1, pose: 'x-tongueShot', t: 0.45 },
});

const THEMES = {
  light: { bg: '#fff9f2', dot: '#3c36331a', ink: '#3c3633', soft: '#6b5f58', win: '#fffdf9', bar: '#fbefe4', line: '#e9d5c4', text: '#d9c3b1', accent: '#ea6b58', chip: '#fffdf9', mark: '#ffd96a', shadow: '#3c363326' },
  dark: { bg: '#221e1c', dot: '#f6ece414', ink: '#f6ece4', soft: '#b9aca4', win: '#2b2624', bar: '#332c29', line: '#463c37', text: '#5a4d46', accent: '#f07a67', chip: '#2b2624', mark: '#e8b93c', shadow: '#00000066' },
};

/** @param {keyof typeof THEMES} theme */
function css(theme) {
  const c = THEMES[theme];
  return `
  *{box-sizing:border-box;margin:0}
  body{width:var(--w);height:var(--h);overflow:hidden;background:${c.bg} radial-gradient(${c.dot} 1.2px,transparent 1.3px) 0 0/22px 22px;color:${c.ink};
    font-family:"Inter","HarmonyOS Sans SC","PingFang SC","WenQuanYi Zen Hei",sans-serif;position:relative}
  .pet{position:absolute;display:block}
  .px{image-rendering:pixelated}
  .win{position:absolute;background:${c.win};border:1.5px solid ${c.line};border-radius:18px;box-shadow:0 30px 60px -30px ${c.shadow},0 2px 0 ${c.line}}
  .bar{height:64px;border-bottom:1.5px solid ${c.line};background:${c.bar};border-radius:17px 17px 0 0;display:flex;align-items:center;gap:12px;padding:0 24px}
  .bar i{width:15px;height:15px;border-radius:50%;background:${c.line}} .bar i:first-child{background:${c.accent}}
  .url{margin-left:18px;flex:1;height:38px;border-radius:19px;background:${c.win};border:1.5px solid ${c.line};font:500 20px/35px Inter,sans-serif;color:${c.soft};padding-left:20px}
  .ln{position:absolute;height:12px;border-radius:6px;background:${c.text}}
  .h{height:22px;border-radius:11px;background:${c.text}}
  .card{position:absolute;border:1.5px solid ${c.line};border-radius:14px;background:${c.win}}
  .btn{position:absolute;height:26px;border-radius:13px;background:${c.accent};color:#fff;font:700 13px/26px Inter,sans-serif;padding:0 14px}
  svg{position:absolute;overflow:visible}
  .ink{fill:none;stroke:${c.accent};stroke-linecap:round;stroke-linejoin:round}
  .wm{font:800 76px/1 Inter,sans-serif;letter-spacing:-0.02em}
  .tag{font:800 96px/1.04 "Inter Display",Inter,sans-serif;letter-spacing:-0.035em}
  .tag em{font-style:normal;color:${c.accent}}
  .zh{font:500 30px/1.4 "HarmonyOS Sans SC","PingFang SC","WenQuanYi Zen Hei",sans-serif;color:${c.soft};letter-spacing:0.06em}
  .chips{display:flex;flex-wrap:wrap;gap:12px;max-width:820px}
  .chips span{font:600 22px/1 Inter,sans-serif;padding:13px 20px;border-radius:999px;border:1.5px solid ${c.line};background:${c.chip}}
  .chips span:first-child{background:${c.accent};border-color:${c.accent};color:#fff}`;
}

/** 荧光笔斜切笔触（与 kit-skills 的 highlight 同一造型） */
const marker = (x, y, w, h, color) => `<svg style="left:${x}px;top:${y}px" width="${w}" height="${h}"><path d="M4 ${h * 0.2} L${w} 0 L${w - 6} ${h} L0 ${h * 0.92} Z" fill="${color}" opacity=".8"/><path d="M${w - 18} 1 L${w} 0 L${w - 6} ${h} L${w - 22} ${h - 1} Z" fill="${color}" opacity=".55"/></svg>`;
/** 双圈印章，外圈带缺墨 */
const stamp = (x, y, r, rot, label, color) => `<svg style="left:${x - r}px;top:${y - r}px" width="${r * 2}" height="${r * 2}"><g transform="rotate(${rot} ${r} ${r})" fill="none" stroke="${color}">
  <circle cx="${r}" cy="${r}" r="${r - 4}" stroke-width="${r * 0.08}" stroke-dasharray="${r * 1.9} ${r * 0.12} ${r * 2.4} ${r * 0.18} ${r * 9}"/>
  <circle cx="${r}" cy="${r}" r="${r * 0.74}" stroke-width="${r * 0.035}"/>
  <text x="${r}" y="${r + r * 0.15}" text-anchor="middle" fill="${color}" stroke="none" font-family="Inter" font-weight="800" font-size="${r * 0.42}" letter-spacing="${r * 0.02}">${label}</text>
  <circle cx="${r * 1.86}" cy="${r * 0.34}" r="${r * 0.04}" fill="${color}" stroke="none"/><circle cx="${r * 0.16}" cy="${r * 1.62}" r="${r * 0.03}" fill="${color}" stroke="none"/></g></svg>`;
/** 折角：右上角翻起的三角 */
const dogear = (x, y, s, c) => `<svg style="left:${x - s}px;top:${y}px" width="${s}" height="${s}"><path d="M0 0 L${s} ${s} L0 ${s} Z" fill="${c.bar}" stroke="${c.line}" stroke-width="1.5" stroke-linejoin="round"/><path d="M0 0 L${s} 0 L${s} ${s} Z" fill="${c.bg}"/></svg>`;

/** @param {Record<string, {src: string, w: number, h: number}>} P @param {keyof typeof THEMES} theme */
function banner(P, theme) {
  const c = THEMES[theme];
  const s = P.sit, ch = P.cham;
  const sitW = s.w * 1.05, sitH = s.h * 1.05;
  return `<div style="position:absolute;left:150px;top:250px;display:flex;align-items:center;gap:26px"><div style="width:112px;height:112px">${LOGO.replace('<svg ', '<svg width="112" height="112" ')}</div><span class="wm">Pawge</span></div>
  <div class="tag" style="position:absolute;left:146px;top:418px">Turn any webpage<br><em>into its little world.</em></div>
  <div class="zh" style="position:absolute;left:150px;top:660px">把整张网页，变成它的小世界。</div>
  <div class="chips" style="position:absolute;left:150px;top:740px"><span>Open source</span><span>One script tag</span><span>Zero network requests</span><span>React · Vue · Svelte</span><span>Browser extension</span></div>
  <div class="win" style="left:1400px;top:420px;width:1000px;height:640px"><div class="bar"><i></i><i></i><i></i><div class="url">your-site.com/blog</div></div>
    <div class="h" style="position:absolute;left:50px;top:110px;width:440px;height:26px;border-radius:13px"></div>
    <div class="ln" style="left:50px;top:170px;width:700px;height:14px"></div><div class="ln" style="left:50px;top:204px;width:580px;height:14px"></div><div class="ln" style="left:50px;top:238px;width:660px;height:14px"></div><div class="ln" style="left:50px;top:272px;width:430px;height:14px"></div>
    ${marker(40, 194, 480, 34, c.mark)}
    <div class="card" style="left:50px;top:330px;width:420px;height:260px"><div class="ln" style="left:30px;top:38px;width:280px;height:14px"></div><div class="ln" style="left:30px;top:70px;width:200px;height:14px"></div><div class="ln" style="left:30px;top:102px;width:240px;height:14px"></div><div class="btn" style="left:30px;top:196px;height:36px;line-height:36px;font-size:17px;border-radius:18px;padding:0 20px">Save</div></div>
    <div class="card" style="left:500px;top:330px;width:450px;height:260px;border-top-right-radius:0"><div class="ln" style="left:30px;top:38px;width:280px;height:14px"></div><div class="ln" style="left:30px;top:70px;width:210px;height:14px"></div><div class="ln" style="left:30px;top:102px;width:250px;height:14px"></div></div>
    ${dogear(950, 330, 60, c)}
  </div>
  ${stamp(2230, 640, 96, -14, 'READ', c.accent)}
  <img class="pet" src="${s.src}" style="left:${1930 - sitW / 2}px;top:${440 - sitH * 0.86}px;width:${sitW}px">
  <div style="position:absolute;left:${2330 - ch.w * 0.45}px;top:1040px;width:${ch.w * 0.9}px;height:26px;border-radius:50%;background:${c.shadow};filter:blur(6px)"></div>
  <img class="pet px" src="${ch.src}" style="left:${2330 - ch.w / 2}px;top:${1058 - ch.h}px;width:${ch.w}px">`;
}

/** 三张插画：荧光笔、盖章、舌头叼字，画面里不放文字说明，说明写在 README */
/** @param {Record<string, {src: string, w: number, h: number}>} P @param {keyof typeof THEMES} theme @param {string} kind */
function scene(P, theme, kind) {
  const c = THEMES[theme];
  const page = (extra) => `<div class="win" style="left:150px;top:150px;width:1300px;height:820px"><div class="bar"><i></i><i></i><i></i><div class="url">your-site.com/notes</div></div>
    <div class="h" style="position:absolute;left:60px;top:110px;width:520px;height:30px;border-radius:15px"></div>
    ${[0, 1, 2, 3, 4, 5].map((i) => `<div class="ln" style="left:60px;top:${190 + i * 40}px;width:${[900, 780, 860, 640, 820, 520][i]}px;height:14px"></div>`).join('')}
    ${extra}</div>`;
  if (kind === 'highlight') {
    const r = P.read;
    return page(`${marker(50, 222, 640, 42, c.mark)}${marker(50, 302, 430, 42, c.mark)}
      <div class="card" style="left:60px;top:480px;width:540px;height:250px"><div class="ln" style="left:30px;top:40px;width:400px"></div><div class="ln" style="left:30px;top:76px;width:300px"></div></div>
      <div class="card" style="left:640px;top:480px;width:600px;height:250px"><div class="ln" style="left:30px;top:40px;width:420px"></div><div class="ln" style="left:30px;top:76px;width:260px"></div></div>`) +
      `<img class="pet" src="${r.src}" style="left:${1060 - r.w * 0.7}px;top:${700 - r.h * 1.4 * 0.97}px;width:${r.w * 1.4}px">`;
  }
  if (kind === 'stamp') {
    const w = P.wave;
    return page(`<div class="card" style="left:60px;top:480px;width:1180px;height:270px;border-top-right-radius:0"><div class="ln" style="left:34px;top:46px;width:520px;height:14px"></div><div class="ln" style="left:34px;top:86px;width:420px;height:14px"></div><div class="btn" style="left:34px;top:190px;height:34px;line-height:34px;font-size:16px;border-radius:17px;padding:0 20px">Approve</div></div>
      ${dogear(1240, 480, 74, c)}`) +
      stamp(900, 790, 120, -12, 'DONE', c.accent) +
      `<img class="pet" src="${w.src}" style="left:${1180 - w.w * 0.7}px;top:${634 - w.h * 1.4 * 0.97}px;width:${w.w * 1.4}px">`;
  }
  const s = P.shot;
  return page(`<div style="position:absolute;left:60px;top:470px;font:800 120px/1 'Inter Display',Inter,sans-serif;letter-spacing:-0.03em;color:${c.ink}">Hello, w<span style="display:inline-block;width:0.62em"></span>rld</div>`) +
    `<svg style="left:0;top:0" width="1600" height="1120"><path d="M520 640 Q 760 520 ${1360 - s.w / 2 - 50} ${992 - s.h * 0.62}" fill="none" stroke="${c.accent}" stroke-width="5" stroke-dasharray="4 16" stroke-linecap="round" opacity=".7"/></svg>` +
    `<div style="position:absolute;left:${1360 - s.w / 2 - 120}px;top:${992 - s.h * 0.62 - 70}px;font:800 120px/1 'Inter Display',Inter,sans-serif;color:${c.accent};transform:rotate(-18deg)">o</div>` +
    `<div style="position:absolute;left:${1360 - s.w * 0.42}px;top:968px;width:${s.w * 0.84}px;height:30px;border-radius:50%;background:${c.shadow};filter:blur(7px)"></div>` +
    `<img class="pet px" src="${s.src}" style="left:${1360 - s.w / 2}px;top:${992 - s.h}px;width:${s.w}px">`;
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
  const shot = await browser.newPage({ viewport: { width: 2560, height: 1280 }, deviceScaleFactor: 1 });
  for (const [out, w, h, body, theme] of jobs) {
    await shot.setViewportSize({ width: w, height: h });
    await shot.setContent(`<!doctype html><meta charset="utf-8"><style>:root{--w:${String(w)}px;--h:${String(h)}px}${css(theme)}</style><body>${body(theme)}</body>`);
    await shot.evaluate(() => globalThis.document.fonts.ready);
    await shot.screenshot({ path: join(REPO, out) });
    console.log(`${out}  ${String(w)}×${String(h)}`);
  }
} finally {
  await browser.close();
  server.close();
}

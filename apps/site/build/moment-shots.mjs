// @ts-check
/* global document, window, Element -- what runs inside the filmed page */
/**
 * The two little films on the home page, of a real pet on a real page: it folds a corner where you stopped reading, and
 * covers its eyes while you type a password. Nothing is staged with a skill button: the script tells the page its tab was
 * hidden and then shown again (it does not really switch tabs), or types in the password field, and waits for the pet.
 * Run by hand after the pet's art or lines change (needs ffmpeg; leave the machine otherwise idle, or the pet stutters):
 *
 *   pnpm --filter @pawge/sdk build && node apps/site/build/moment-shots.mjs [--sheet <dir>]
 *
 * Writes public/images/moments/<fold|cover>-<lang>.{webm,mp4,webp}, 480 × 300 at twice the size: the film twice, for
 * browsers that play only one of the two kinds, and its last frame as the still that stands in for it. With --sheet every
 * frame is kept in that directory. ONLY=fold-zh films just that one.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const site = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const sdk = readFileSync(resolve(site, '../../packages/sdk/dist/pawge.iife.js'), 'utf8');
const out = join(site, 'public/images/moments');
const sheetAt = process.argv.indexOf('--sheet');
const sheet = sheetAt > 0 ? process.argv[sheetAt + 1] : undefined;
const only = process.env['ONLY'];

const STYLE = `
  :root { --paper: #fff; --back: #ffd9cc; --ink: #16130f; --ink-2: #48423b; --ink-3: #736c62; }
  * { box-sizing: border-box; margin: 0; }
  html { color-scheme: light; }
  body { background: var(--back); color: var(--ink); font: 15px/1.65 "Inter", "Noto Sans SC", sans-serif; }
  .card { position: absolute; background: var(--paper); border: 2.5px solid var(--ink); border-radius: 14px; }
  .read { left: 292px; width: 416px; top: 300px; height: 230px; padding: 26px 84px 26px 32px; color: var(--ink-2); }
  .read strong { display: block; margin-bottom: 8px; color: var(--ink); font-size: 19px; line-height: 1.4; }
  .other { left: 40px; width: 200px; top: 340px; height: 190px; }
  .sign { left: 360px; width: 280px; top: 290px; padding: 14px 22px 16px; }
  .sign label { display: block; font-size: 13px; color: var(--ink-3); }
  .sign input { display: block; width: 100%; height: 38px; margin-top: 6px; padding: 0 12px; border: 2px solid var(--ink); border-radius: 9px; background: transparent; color: var(--ink); font: inherit; }
  .sign input:focus { outline: 2px solid #2a5bff; outline-offset: 1px; }
  .sign button { display: block; width: 100%; height: 38px; margin-top: 12px; border: 2px solid var(--ink); border-radius: 9px; background: transparent; color: var(--ink); font: 600 14px/1 "Inter", "Noto Sans SC", sans-serif; }
`;
const WORDS = {
  zh: {
    title: '一本书的下午',
    text: '翻到第四十二页，雨停了。窗台上的猫伸了个懒腰，换了一面继续晒太阳，好像这场雨从来没有下过。',
    password: '密码',
    go: '登录',
    fold: '上次读到这儿',
    cover: '我不看，我不看',
  },
  en: {
    title: 'An afternoon with a book',
    text: 'On page forty-two the rain stopped. The cat on the windowsill stretched, turned over and went back to sunning itself, as if it had never rained.',
    password: 'Password',
    go: 'Sign in',
    fold: 'You stopped here.',
    cover: "I'm not looking, I promise.",
  },
};
/** The picture: the middle of the page, with the pet's card in it and the floor far below, out of the picture */
const CLIPS = { fold: { x: 262, y: 162, width: 480, height: 300 }, cover: { x: 262, y: 151, width: 480, height: 300 } };
/** How much of it is kept, ms before and after its line appears. Under five seconds in all: it plays by itself */
const CUT = /** @type {const} */ ({ fold: [2400, 1700], cover: [1700, 1900] });
const FPS = 30;

/** @param {'fold' | 'cover'} scene @param {'zh' | 'en'} lang */
const html = (scene, lang) => {
  const w = WORDS[lang];
  return `<!doctype html><html lang="${lang === 'zh' ? 'zh-CN' : 'en'}"><meta charset="utf-8"><title>${w.title}</title><style>${STYLE}</style>
${scene === 'fold'
    ? `<p class="card other"></p><p class="card read" data-pawge-avoid><strong>${w.title}</strong>${w.text}</p>`
    : `<form class="card sign"><label>${w.password}<input type="password" autocomplete="off"></label><button type="button">${w.go}</button></form>`}
<script src="/pawge.js" data-pets="bookmark" data-locale="${lang === 'zh' ? 'zh-CN' : 'en'}" defer></script></html>`;
};

/** Wherever it is about three in the afternoon right now: at night the pet would be asleep. (A faked clock stops it from reacting.) */
const east = ((15 - new Date().getUTCHours() + 11 + 24) % 24) - 11;
const AFTERNOON = `Etc/GMT${east > 0 ? '-' : '+'}${String(Math.abs(east))}`;

const browser = await chromium.launch();
mkdirSync(out, { recursive: true });

/** @param {'fold' | 'cover'} scene @param {'zh' | 'en'} lang */
async function film(scene, lang) {
  const clip = CLIPS[scene];
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 }, deviceScaleFactor: 2, colorScheme: 'light', locale: lang === 'zh' ? 'zh-CN' : 'en-US', timezoneId: AFTERNOON });
  await page.addInitScript(() => {
    const attach = Element.prototype.attachShadow;
    /** @type {any} */ (window).__roots = [];
    Element.prototype.attachShadow = function (/** @type {ShadowRootInit} */ init) {
      const root = attach.call(this, { ...init, mode: 'open' });
      /** @type {any} */ (window).__roots.push(root);
      return root;
    };
  });
  await page.route('**/*', (route) => route.request().url().endsWith('/pawge.js')
    ? route.fulfill({ contentType: 'text/javascript', body: sdk })
    : route.fulfill({ contentType: 'text/html', body: html(scene, lang) }));
  await page.goto('https://pawge.example/');
  /** What it says inside the picture */
  const saying = () => page.evaluate((c) => /** @type {any} */ (window).__roots.flatMap((/** @type {ShadowRoot} */ r) => [...r.querySelectorAll('.pawge-bubble')].filter((b) => {
    const at = b.getBoundingClientRect();
    return at.left > c.x && at.right < c.x + c.width && at.top > c.y;
  }).map((b) => b.textContent)).join(' '), clip);
  try {
    await page.waitForTimeout(14_000);
    /** @type {Promise<unknown>} */
    let hands = Promise.resolve();
    if (scene === 'fold') {
      const visible = (/** @type {boolean} */ on) => page.evaluate((v) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => !v });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (v ? 'visible' : 'hidden') });
        document.dispatchEvent(new Event('visibilitychange'));
      }, on);
      // so far it sat on the other card, out of the picture: it never folds the card it is standing on
      await page.evaluate(() => document.querySelector('.read')?.removeAttribute('data-pawge-avoid'));
      await page.waitForTimeout(1500);
      await visible(false);
      await page.waitForTimeout(16_500);
      await visible(true);
    } else {
      hands = page.waitForTimeout(700).then(() => page.locator('input').click()).then(() => page.keyboard.type('raincoat42', { delay: 130 }));
    }
    /** @type {{ at: number, png: Buffer }[]} */
    const frames = [];
    const from = Date.now();
    let said = 0;
    while (!said || Date.now() - said < CUT[scene][1]) {
      if (!said && Date.now() - from > 25_000) return false;
      const at = Date.now();
      frames.push({ at, png: await page.screenshot({ clip, caret: 'initial' }) });
      if (!said && (await saying()).includes(WORDS[lang][scene])) said = at;
    }
    await hands;
    const kept = frames.filter((f) => f.at >= said - CUT[scene][0]);
    if (kept.length < 40) throw new Error(`${scene}-${lang}: only ${String(kept.length)} frames, too few to look alive`);
    develop(`${scene}-${lang}`, kept);
    return true;
  } finally {
    await page.close();
  }
}

/** Frames came as fast as the machine gave them: each lasts until the next one, and the film runs evenly
 * @param {string} name @param {{ at: number, png: Buffer }[]} frames */
function develop(name, frames) {
  const dir = sheet ? join(sheet, name) : mkdtempSync(join(tmpdir(), 'pawge-moment-'));
  mkdirSync(dir, { recursive: true });
  const list = frames.map((f, i) => {
    const file = `${String(i).padStart(3, '0')}.png`;
    writeFileSync(join(dir, file), f.png);
    return `file ${file}\nduration ${String(((frames[i + 1]?.at ?? f.at + 40) - f.at) / 1000)}`;
  });
  writeFileSync(join(dir, 'list.txt'), `${list.join('\n')}\n`);
  const ffmpeg = (/** @type {string[]} */ ...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd: dir, stdio: 'inherit' });
  const all = ['-f', 'concat', '-i', 'list.txt', '-an', '-r', String(FPS), '-pix_fmt', 'yuv420p', '-vf', 'scale=out_color_matrix=bt709', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
  const to = join(out, name);
  ffmpeg(...all, '-c:v', 'libvpx-vp9', '-crf', '40', '-b:v', '0', '-row-mt', '1', `${to}.webm`);
  ffmpeg(...all, '-c:v', 'libx264', '-crf', '24', '-preset', 'veryslow', '-movflags', '+faststart', `${to}.mp4`);
  ffmpeg('-i', `${String(frames.length - 1).padStart(3, '0')}.png`, '-c:v', 'libwebp', '-quality', '90', `${to}.webp`);
  if (!sheet) rmSync(dir, { recursive: true });
}

const jobs = /** @type {const} */ (['fold', 'cover']).flatMap((scene) => /** @type {const} */ (['zh', 'en']).map((lang) => /** @type {const} */ ([scene, lang])));
for (const [scene, lang] of jobs) {
  const name = `${scene}-${lang}`;
  if (only && !name.includes(only)) continue;
  // it picks one of two lines each time: try again until it says the one in the caption
  let done = false;
  for (let i = 0; i < 8 && !done; i++) done = await film(scene, lang);
  if (!done) throw new Error(`${name}: the pet never got to it`);
  console.log(name);
}
await browser.close();

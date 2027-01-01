// @ts-check
/* global document, window, Element -- what runs inside the filmed page */
/**
 * The two little films on the home page, of real pets on a real page: one wakes up when it is tapped at night, one covers
 * its eyes while a password is typed. Every pet wakes up when it is tapped, and none of them looks while a password is
 * typed (the sheepdog lies down instead). STARS says who is in them; for the sheepdog, which is
 * drawn with WebGL, the browser below needs the flags that render-promo.mjs in apps/studio/scripts has. Nothing is staged with a skill button: the script taps, or types in the password field, and waits for the pet.
 * Run by hand after the pets' art or lines change (needs ffmpeg; leave the machine otherwise idle, or the pet stutters):
 *
 *   pnpm --filter @pawge/sdk build && node apps/site/build/moment-shots.mjs [--sheet <dir>]
 *
 * Writes public/images/moments/<wake|cover>-<lang>.{webm,mp4,webp}, 480 × 300 at twice the size: the film twice, for
 * browsers that play only one of the two kinds, and its last frame as the still that stands in for it. With --sheet every
 * frame is kept in that directory. ONLY=wake-zh films just that one.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const site = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
/** The one-line code's script, and next to it a file for each pet */
const sdk = resolve(site, '../../packages/sdk/dist');
const out = join(site, 'public/images/moments');
const sheetAt = process.argv.indexOf('--sheet');
const sheet = sheetAt > 0 ? process.argv[sheetAt + 1] : undefined;
const only = process.env['ONLY'];

/** @typedef {'wake' | 'cover'} Scene @typedef {'zh' | 'en'} Lang */
/** Who is in it, by the pet's id: two different ones */
const STARS = { wake: 'chameleon', cover: 'bookmark' };
/** The hour on its clock: pets go by the page's time, and at two in the morning they sleep */
const HOURS = { wake: 2, cover: 15 };

const STYLE = `
  :root { --paper: #fff; --back: #ffd9cc; --ink: #16130f; --ink-2: #48423b; --ink-3: #736c62; }
  :root.wake { --back: #3a3a5c; }
  * { box-sizing: border-box; margin: 0; }
  html { color-scheme: light; }
  body { background: var(--back); color: var(--ink); font: 15px/1.65 "Inter", "Noto Sans SC", sans-serif; }
  .card { position: absolute; background: var(--paper); border: 2.5px solid var(--ink); border-radius: 14px; }
  .read { left: 312px; width: 376px; top: 330px; height: 200px; padding: 22px 28px; text-wrap: balance; background: #ffe14a; color: #2f2a24; }
  .read strong { display: block; margin-bottom: 6px; color: var(--ink); font-size: 19px; line-height: 1.4; }
  .sign { left: 360px; width: 280px; top: 290px; padding: 12px 22px 13px; }
  .sign label { display: block; font-size: 13px; color: var(--ink-3); }
  .sign input { display: block; width: 100%; height: 34px; margin-top: 6px; padding: 0 12px; border: 2px solid var(--ink); border-radius: 9px; background: transparent; color: var(--ink); font: inherit; }
  .sign input:focus { outline: 2px solid #2a5bff; outline-offset: 1px; }
  .sign button { display: block; width: 100%; height: 34px; margin-top: 9px; border: 2px solid var(--ink); border-radius: 9px; background: transparent; color: var(--ink); font: 600 14px/1 "Inter", "Noto Sans SC", sans-serif; }
  .hand { position: fixed; z-index: 2147483647; left: 0; top: 0; width: 26px; height: 38px; fill: #fff; stroke: #16130f; stroke-width: 2.5; stroke-linejoin: round; pointer-events: none; transform: translate(-60px, 0); }
`;
const WORDS = {
  zh: {
    title: '明天要带的',
    text: '雨伞、工牌、充电器。昨天忘的就是充电器。',
    password: '密码',
    go: '登录',
    wake: '我没睡！我在伪装！',
    cover: '我不看，我不看',
  },
  en: {
    title: 'Pack for tomorrow',
    text: 'Umbrella, badge, charger. Yesterday it was the charger I forgot.',
    password: 'Password',
    go: 'Sign in',
    wake: "I wasn't asleep! I was camouflaged!",
    cover: "I'm not looking, I promise.",
  },
};
/** The picture: the middle of the page, with the pet's card in it and the floor far below, out of the picture */
const CLIPS = { wake: { x: 260, y: 160, width: 480, height: 300 }, cover: { x: 262, y: 135, width: 480, height: 300 } };
/** How much of it is kept, ms before and after its line appears. Under five seconds in all: it plays by itself */
const CUT = /** @type {const} */ ({ wake: [2600, 1500], cover: [1700, 1900] });
const FPS = 30;

/** @param {Scene} scene @param {Lang} lang */
const html = (scene, lang) => {
  const w = WORDS[lang];
  return `<!doctype html><html lang="${lang === 'zh' ? 'zh-CN' : 'en'}" class="${scene}"><meta charset="utf-8"><title>${w.title}</title><style>${STYLE}</style>
${scene === 'wake'
    ? `<p class="card read"><strong>${w.title}</strong>${w.text}</p><svg class="hand" data-pawge-ignore viewBox="-2 -2 24 34"><path d="M0 0V23L6 18L10.5 27.5L15.5 25L11 16H19Z"/></svg>`
    : `<form class="card sign"><label>${w.password}<input type="password" autocomplete="off"></label><button type="button">${w.go}</button></form>`}
<script src="/pawge.iife.js" data-pets="${STARS[scene]}" data-locale="${lang === 'zh' ? 'zh-CN' : 'en'}" defer></script></html>`;
};

/** A place where it is about this late right now. (A faked clock stops the pet from reacting.) @param {number} hour */
const placeWhere = (hour) => {
  const east = ((hour - new Date().getUTCHours() + 11 + 24) % 24) - 11;
  return `Etc/GMT${east > 0 ? '-' : '+'}${String(Math.abs(east))}`;
};

const browser = await chromium.launch();
mkdirSync(out, { recursive: true });

/** @param {Scene} scene @param {Lang} lang */
async function film(scene, lang) {
  const clip = CLIPS[scene];
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 }, deviceScaleFactor: 2, colorScheme: 'light', locale: lang === 'zh' ? 'zh-CN' : 'en-US', timezoneId: placeWhere(HOURS[scene]) });
  await page.addInitScript(() => {
    const attach = Element.prototype.attachShadow;
    /** @type {any} */ (window).__roots = [];
    Element.prototype.attachShadow = function (/** @type {ShadowRootInit} */ init) {
      const root = attach.call(this, { ...init, mode: 'open' });
      /** @type {any} */ (window).__roots.push(root);
      return root;
    };
  });
  await page.route('**/*', (route) => {
    const file = new URL(route.request().url()).pathname.slice(1);
    return file.endsWith('.js') ? route.fulfill({ contentType: 'text/javascript', body: readFileSync(join(sdk, file), 'utf8') }) : route.fulfill({ contentType: 'text/html', body: html(scene, lang) });
  });
  await page.goto('https://pawge.example/');
  /** What it says inside the picture */
  const saying = () => page.evaluate((c) => /** @type {any} */ (window).__roots.flatMap((/** @type {ShadowRoot} */ r) => [...r.querySelectorAll('.pawge-bubble')].filter((b) => {
    const at = b.getBoundingClientRect();
    return at.left > c.x && at.right < c.x + c.width && at.top > c.y;
  }).map((b) => b.textContent)).join(' '), clip);
  /** Where it is: the middle of the box that takes the clicks meant for it */
  const pet = () => page.evaluate(() => {
    const box = /** @type {any} */ (window).__roots.flatMap((/** @type {ShadowRoot} */ r) => [...r.querySelectorAll('.pawge-slot, .pawge-slot *')]).map((/** @type {Element} */ e) => e.getBoundingClientRect()).find((/** @type {DOMRect} */ b) => b.width > 20 && b.width < 200 && b.height > 20 && b.height < 200);
    return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
  });
  try {
    if (scene === 'wake') {
      // It says hello first and is up for a while; then it goes to sleep, and slowly takes the colour of what it lies on
      const asleep = () => /** @type {any} */ (window).Pawge?.instance?.getStatus().slots[0]?.action === 'sleep';
      if (!(await page.waitForFunction(asleep, undefined, { timeout: 150_000, polling: 500 }).catch(() => null))) return false;
      await page.waitForTimeout(25_000);
    } else await page.waitForTimeout(14_000);
    /** @type {Promise<unknown>} */
    let hands = Promise.resolve();
    if (scene === 'wake') {
      const at = await pet();
      if (!at || at.x < clip.x + 40 || at.x > clip.x + clip.width - 120 || at.y > 330) return false;
      const move = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ size) => page.evaluate(([px, py, k]) => {
        /** @type {SVGElement} */ (document.querySelector('.hand')).style.transform = `translate(${String(px)}px, ${String(py)}px) scale(${String(k)})`;
      }, [x, y, size]);
      const tip = { x: at.x + 6, y: at.y - 6 };
      const glide = async (/** @type {{ x: number, y: number }} */ a, /** @type {{ x: number, y: number }} */ b, /** @type {number} */ steps) => {
        for (let i = 0; i <= steps; i++) {
          const k = 1 - (1 - i / steps) ** 3;
          const [x, y] = [a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k];
          await Promise.all([move(x, y, 1), page.mouse.move(x, y)]);
          await page.waitForTimeout(28);
        }
      };
      hands = (async () => {
        await page.waitForTimeout(500);
        await glide({ x: at.x + 190, y: at.y + 150 }, tip, 22);
        await page.waitForTimeout(350);
        await Promise.all([move(tip.x, tip.y, 0.82), page.mouse.down()]);
        await page.waitForTimeout(90);
        await Promise.all([move(tip.x, tip.y, 1), page.mouse.up()]);
        // out of the picture's way
        await page.waitForTimeout(450);
        await glide(tip, { x: at.x + 92, y: at.y + 74 }, 18);
      })();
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

const jobs = /** @type {const} */ (['wake', 'cover']).flatMap((scene) => /** @type {const} */ (['zh', 'en']).map((lang) => /** @type {const} */ ([scene, lang])));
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

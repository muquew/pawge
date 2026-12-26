// @ts-check
/* global document, window, Element -- what runs inside the photographed page */
/**
 * The two pictures on the home page, of the real Bookmark Sprite on a real page: it folds a corner where you stopped
 * reading, and covers its eyes while you type a password. Nothing is staged with a skill button: the script tells the
 * page its tab was hidden and then shown again (it does not really switch tabs), or types in the password field, and
 * waits for the pet. Run by hand after the pet's art or lines change:
 *
 *   pnpm --filter @pawge/sdk build && node apps/site/build/moment-shots.mjs [--sheet <dir>]
 *
 * Writes public/images/moments/<fold|cover>-<lang>-<light|dark>.png, 560 × 320 at twice the size. With --sheet it also
 * keeps every frame of the burst in that directory, to see which moment to take when the timing changes.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
  :root { --paper: #fff; --back: #f4f3f0; --ink: #16130f; --ink-2: #48423b; --ink-3: #736c62; --rule: #cfc9bf; --hint: #e6e2db; }
  @media (prefers-color-scheme: dark) { :root { --paper: #332f28; --back: #171512; --ink: #f3f0ea; --ink-2: #c9c2b7; --ink-3: #9b9488; --rule: #4d483f; --hint: #48423a; } }
  * { box-sizing: border-box; margin: 0; }
  html { color-scheme: light dark; }
  body { background: var(--back); color: var(--ink); font: 15px/1.65 "Inter", "Noto Sans SC", sans-serif; }
  .card { position: absolute; background: var(--paper); border: 1px solid var(--rule); border-radius: 14px; }
  .read { left: 292px; width: 416px; top: 300px; height: 230px; padding: 26px 84px 26px 32px; color: var(--ink-2); }
  .read strong { display: block; margin-bottom: 8px; color: var(--ink); font-size: 19px; line-height: 1.4; }
  .other { left: 60px; width: 200px; top: 340px; height: 190px; }
  .sign { left: 360px; width: 280px; top: 290px; padding: 20px 22px; }
  .sign label { display: block; font-size: 13px; color: var(--ink-3); }
  .sign input { display: block; width: 100%; height: 38px; margin-top: 6px; padding: 0 12px; border: 1px solid var(--rule); border-radius: 9px; background: transparent; color: var(--ink); font: inherit; }
  .sign input:focus { outline: 2px solid #2a5bff; outline-offset: 0; border-color: transparent; }
  .sign button { display: block; width: 100%; height: 38px; margin-top: 14px; border: 0; border-radius: 9px; background: var(--hint); color: var(--ink-2); font: 600 14px/1 "Inter", "Noto Sans SC", sans-serif; }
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
const CLIP = { x: 220, y: 140, width: 560, height: 320 };
/** Which frame of the burst shows the moment best, ms after its line appears */
const AT = { fold: 1200, cover: 500 };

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

/** @param {'fold' | 'cover'} scene @param {'zh' | 'en'} lang @param {'light' | 'dark'} colorScheme */
async function shoot(scene, lang, colorScheme) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 }, deviceScaleFactor: 2, colorScheme, locale: lang === 'zh' ? 'zh-CN' : 'en-US', timezoneId: AFTERNOON });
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
  }).map((b) => b.textContent)).join(' '), CLIP);
  try {
    await page.waitForTimeout(14_000);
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
      await page.locator('input').click();
      await page.keyboard.type('raincoat42', { delay: 90 });
    }
    const line = WORDS[lang][scene];
    const from = Date.now();
    while (!(await saying()).includes(line)) {
      if (Date.now() - from > 25_000) return false;
      await page.waitForTimeout(60);
    }
    const said = Date.now();
    let best = null;
    while (Date.now() - said < 4600) {
      const at = Date.now() - said;
      const png = await page.screenshot({ clip: CLIP, caret: 'initial' });
      if (sheet) writeFileSync(join(sheet, `${scene}-${lang}-${colorScheme}-${String(at).padStart(4, '0')}.png`), png);
      if (!best && at >= AT[scene]) best = png;
      await page.waitForTimeout(120);
    }
    if (!best) return false;
    writeFileSync(join(out, `${scene}-${lang}-${colorScheme}.png`), best);
    return true;
  } finally {
    await page.close();
  }
}

if (sheet) mkdirSync(sheet, { recursive: true });
const jobs = /** @type {const} */ (['fold', 'cover']).flatMap((scene) => /** @type {const} */ (['zh', 'en']).flatMap((lang) => /** @type {const} */ (['light', 'dark']).map((scheme) => /** @type {const} */ ([scene, lang, scheme]))));
for (const [scene, lang, scheme] of jobs) {
  const name = `${scene}-${lang}-${scheme}`;
  if (only && !name.includes(only)) continue;
  // it picks one of two lines each time: try again until it says the one in the caption
  let done = false;
  for (let i = 0; i < 8 && !done; i++) done = await shoot(scene, lang, scheme);
  if (!done) throw new Error(`${name}: the pet never got to it`);
  console.log(`${name}.png`);
}
await browser.close();

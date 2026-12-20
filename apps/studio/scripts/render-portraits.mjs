// @ts-check
/**
 * Pet portraits for the site and README, taken from the real puppets (nothing is drawn by hand):
 * `pnpm --filter @pawge/studio build`, then `node apps/studio/scripts/render-portraits.mjs`.
 * Reads window.__pawgePortrait from portrait.html and writes one PNG per job.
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

/** Job list: output path (relative to the repo root) → query. Pixel art renders at 1 image px per art px (dpr 1, size = heightPx); the site scales it up with image-rendering: pixelated. */
const B = { subject: 'bookmark', backend: 'vector', size: 240, turn: 0.5 };
const C = { subject: 'chameleon', backend: 'pixel', size: 64, dpr: 1, turn: 0.5, pad: 2 };
const JOBS = /** @type {Array<[string, Record<string, string | number>]>} */ ([
  ['apps/site/public/images/pets/bookmark.png', { ...B, size: 320, expression: 'happy' }],
  ['apps/site/public/images/pets/bookmark-walk.png', { ...B, pose: 'walk', expression: 'happy', t: 0.55 }],
  ['apps/site/public/images/pets/bookmark-read.png', { ...B, pose: 'read', expression: 'focused', t: 1.2 }],
  ['apps/site/public/images/pets/bookmark-yawn.png', { ...B, pose: 'x-yawn', expression: 'sleepy', t: 0.5 }],
  ['apps/site/public/images/pets/bookmark-plane.png', { ...B, pose: 'x-plane', expression: 'joy', t: 0.6 }],
  ['apps/site/public/images/pets/bookmark-flip.png', { ...B, pose: 'x-flip', expression: 'joy', t: 0.35 }],
  ['apps/site/public/images/pets/bookmark-clip.png', { ...B, pose: 'x-adjustClip', expression: 'x-proud', t: 0.8 }],
  ['apps/site/public/images/pets/chameleon.png', { ...C, expression: 'neutral', t: 0.6 }],
  ['apps/site/public/images/pets/chameleon-walk.png', { ...C, pose: 'walk', t: 0.4 }],
  ['apps/site/public/images/pets/chameleon-camo.png', { ...C, pose: 'x-camoFreeze', expression: 'x-sneaky', t: 0.42, camo: 'ffe14a' }],
  ['apps/site/public/images/pets/chameleon-shy.png', { ...C, pose: 'idle', expression: 'shy', t: 1.2 }],
  ['apps/site/public/images/pets/chameleon-catch.png', { ...C, pose: 'x-tongueShot', expression: 'focused', t: 0.7, tongue: 30, rise: 0.25 }],
  ['apps/site/public/images/pets/chameleon-hang.png', { ...C, pose: 'x-tailHang', t: 1.2 }],
  ['apps/site/public/images/pets/chameleon-sleep.png', { ...C, pose: 'sleep', expression: 'sleepy', t: 2 }],
  ['.github/assets/pet-bookmark.png', { ...B, size: 300, expression: 'happy' }],
  ['.github/assets/pet-chameleon.png', { ...C, size: 192, dpr: 1 }],
]);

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
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  for (const [out, params] of JOBS) {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    await page.goto(`http://127.0.0.1:${String(port)}/portrait.html?${qs.toString()}`);
    const r = await page.evaluate(() => globalThis.window.__pawgePortrait);
    if (!r) throw new Error(`no portrait for ${out}`);
    const file = join(REPO, out);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(r.png.split(',')[1] ?? '', 'base64'));
    console.log(`${out}  ${String(r.width)}×${String(r.height)}`);
  }
} finally {
  await browser.close();
  server.close();
}

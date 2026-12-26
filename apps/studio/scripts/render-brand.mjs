// @ts-check
/**
 * Rasterises the brand mark into every PNG the repo ships: brand sizes, the site favicon and the extension icons.
 * 16 and 32 px use the optical-size cut (brand/favicon.svg: no paws, pill eyes and page edge snapped to the pixel grid,
 * every edge on a 6.25-unit step so it lands on whole pixels at both sizes); everything larger uses the main mark (brand/pawge-logo.svg). Run after editing either SVG:
 * `node apps/studio/scripts/render-brand.mjs`.
 */
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MAIN = await readFile(join(REPO, 'brand/pawge-logo.svg'), 'utf8');
const SMALL = await readFile(join(REPO, 'brand/favicon.svg'), 'utf8');

/** @type {Array<[string, number]>} */
const OUT = [
  ['brand/pawge-logo-512.png', 512],
  ['brand/pawge-logo-180.png', 180],
  ['brand/favicon-32x32.png', 32],
  ['brand/favicon-16x16.png', 16],
  ['apps/site/public/favicon-32x32.png', 32],
  ['apps/extension/build/icons/icon-16.png', 16],
  ['apps/extension/build/icons/icon-32.png', 32],
  ['apps/extension/build/icons/icon-48.png', 48],
  ['apps/extension/build/icons/icon-128.png', 128],
];

/** SVG copies served by apps that cannot reach brand/ at runtime (site public dir, Studio as an npm package) */
const COPIES = [
  ['brand/pawge-logo.svg', 'apps/site/public/logo.svg'],
  ['brand/pawge-logo-ink.svg', 'apps/site/public/logo-ink.svg'],
  ['brand/favicon.svg', 'apps/site/public/favicon.svg'],
  ['brand/pawge-logo.svg', 'apps/studio/src/assets/pawge-logo.svg'],
];
for (const [from, to] of COPIES) {
  await copyFile(join(REPO, from), join(REPO, to));
  console.log(to);
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const [out, size] of OUT) {
    await page.setViewportSize({ width: size, height: size });
    const sized = (size <= 32 ? SMALL : MAIN).replace('<svg ', `<svg width="${String(size)}" height="${String(size)}" `);
    await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block}</style>${sized}`);
    await writeFile(join(REPO, out), await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }));
    console.log(out);
  }
} finally {
  await browser.close();
}

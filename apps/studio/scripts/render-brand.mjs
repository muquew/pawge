// @ts-check
/**
 * Rasterises the brand mark (brand/pawge-logo.svg) into every PNG the repo ships: brand sizes, the site favicon
 * and the extension icons. Run after editing the SVG: `node apps/studio/scripts/render-brand.mjs`.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SVG = await readFile(join(REPO, 'brand/pawge-logo.svg'), 'utf8');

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

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const [out, size] of OUT) {
    await page.setViewportSize({ width: size, height: size });
    const sized = SVG.replace('<svg ', `<svg width="${String(size)}" height="${String(size)}" `);
    await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block}</style>${sized}`);
    await writeFile(join(REPO, out), await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }));
    console.log(out);
  }
} finally {
  await browser.close();
}

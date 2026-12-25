// @ts-check
/**
 * The popup pictures on the extension page, as a visitor first meets the popup: the pet has not been called to this page
 * yet, so the button and the switch that the install steps name are both there. Run by hand after the popup changes:
 *
 *   pnpm --filter @pawge/extension build && node apps/site/build/extension-shots.mjs
 *
 * Writes public/images/extension-popup-<lang>-<light|dark>.png at twice the popup's size.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const site = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const extension = resolve(site, '../extension/dist/chromium');

for (const [lang, locale] of /** @type {const} */ ([['zh', 'zh-CN'], ['en', 'en-US']])) {
  for (const colorScheme of /** @type {const} */ (['light', 'dark'])) {
    const profile = await mkdtemp(join(tmpdir(), 'pawge-popup-'));
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      locale,
      colorScheme,
      deviceScaleFactor: 2,
      viewport: { width: 348, height: 900 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, `--lang=${locale}`],
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const page = await context.newPage();
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/popup/popup.html`);
    await page.locator('[data-key="summon"]').waitFor();
    await page.waitForTimeout(800);
    const height = Math.ceil((await page.locator('body').boundingBox())?.height ?? 0);
    await page.screenshot({ path: join(site, `public/images/extension-popup-${lang}-${colorScheme}.png`), clip: { x: 0, y: 0, width: 348, height } });
    console.log(`extension-popup-${lang}-${colorScheme}.png  348 × ${String(height)}`);
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
}

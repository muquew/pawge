import { test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
void AxeBuilder;
test('diag2 bare goto', async ({ page }) => {
  const ev: string[] = [];
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) ev.push(`nav ${f.url()}`); });
  page.on('request', (r) => ev.push(`req ${r.url()}`));
  page.on('console', (m) => ev.push(`console ${m.text().slice(0, 200)}`));
  try { await page.goto('/zh/docs/start/', { timeout: 10000 }); ev.push('OK'); } catch (e) { ev.push(`ERR ${String(e).split('\n')[0]}`); }
  console.log(`DIAG2 ${test.info().project.name} ${JSON.stringify(ev)}`);
});
test('diag2 absolute goto', async ({ page }) => {
  const ev: string[] = [];
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) ev.push(`nav ${f.url()}`); });
  try { await page.goto('http://127.0.0.1:4190/zh/docs/start/', { timeout: 10000, waitUntil: 'commit' }); ev.push('COMMIT'); await page.waitForLoadState('load', { timeout: 10000 }); ev.push('LOAD'); } catch (e) { ev.push(`ERR ${String(e).split('\n')[0]}`); }
  await page.waitForTimeout(1000);
  ev.push(`url=${page.url()} title=${await page.title().catch(() => '?')}`);
  console.log(`DIAG2 ${test.info().project.name} ${JSON.stringify(ev)}`);
});

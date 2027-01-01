import { expect, test } from '@playwright/test';
import { open, probe } from './probe';

/**
 * 牧羊犬是三维的，要 WebGL2：无头 Firefox 没有，所以这几条单独一个文件，在 Firefox 里换成虚拟显示来跑（playwright.config.mjs）。
 */

test('单标签 IIFE：叫来牧羊犬时，它的模型才从脚本旁边取来；超严苛 CSP 与 Trusted Types 下也一样', async ({ page }) => {
  const models: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/pawge-sheepdog.js')) models.push(new URL(r.url()).pathname);
  });
  const { errors } = await open(page, '/iife.html');
  await expect.poll(() => probe(page), { timeout: 15_000 }).toEqual({ hosts: 1, slots: ['bookmark:true', 'chameleon:true'], mounted: true });
  expect(models).toEqual([]);
  // 站长那边就是把 data-pets 写成 sheepdog；这里换掉那个标签的属性，整页重来一遍
  await page.route('**/iife.html', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replaceAll('data-pets="bookmark,chameleon"', 'data-pets="sheepdog"') });
  });
  await page.reload();
  await expect.poll(() => probe(page), { timeout: 20_000 }).toEqual({ hosts: 1, slots: ['sheepdog:true'], mounted: true });
  expect(models).toEqual(['/pawge-sheepdog.js']);
  expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
  expect(errors).toEqual([]);
});

test('单标签 IIFE：脚本放在别的网站上（unpkg 那样），没写 crossorigin，牧羊犬也取得来', async ({ page, baseURL }) => {
  const asked: string[] = [];
  await page.route('https://cdn.test/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    asked.push(pathname);
    await route.fulfill({ response: await route.fetch({ url: `${String(baseURL)}/${pathname.split('/').at(-1) ?? ''}` }), headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' } });
  });
  await page.route('**/elsewhere.html', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>x</title><p>Hello</p><script src="https://cdn.test/sdk@1/dist/pawge.iife.js" data-pets="sheepdog" defer></script>' }));
  await page.goto('/elsewhere.html');
  await expect.poll(() => page.evaluate(() => (window as unknown as { Pawge?: { instance: { getStatus(): { slots: Array<{ petId: string; healthy: boolean }> } } | null } }).Pawge?.instance?.getStatus().slots.map((s) => `${s.petId}:${String(s.healthy)}`) ?? []), { timeout: 20_000 }).toEqual(['sheepdog:true']);
  expect(asked).toEqual(['/sdk@1/dist/pawge.iife.js', '/sdk@1/dist/pawge-sheepdog.js']);
});

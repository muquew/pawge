import { expect, test } from '@playwright/test';
import { open, probe } from './probe';

/**
 * 牧羊犬是三维的，要 WebGL2：无头 Firefox 没有，所以这几条单独一个文件，在 Firefox 里换成虚拟显示来跑（playwright.config.mjs）。
 */

test('单标签 IIFE：写了哪只，才从脚本旁边取哪只；超严苛 CSP 与 Trusted Types 下也一样', async ({ page }) => {
  const pets: string[] = [];
  page.on('request', (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.startsWith('/pawge-')) pets.push(pathname);
  });
  const { errors } = await open(page, '/iife.html');
  await expect.poll(() => probe(page), { timeout: 15_000 }).toEqual({ hosts: 1, slots: ['bookmark:true', 'chameleon:true'], mounted: true });
  expect(pets.sort()).toEqual(['/pawge-bookmark.js', '/pawge-chameleon.js']);
  pets.length = 0;
  // 站长那边就是把 data-pets 写成 sheepdog；这里换掉那个标签的属性，整页重来一遍
  await page.route('**/iife.html', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replaceAll('data-pets="bookmark,chameleon"', 'data-pets="sheepdog"') });
  });
  await page.reload();
  await expect.poll(() => probe(page), { timeout: 20_000 }).toEqual({ hosts: 1, slots: ['sheepdog:true'], mounted: true });
  expect(pets).toEqual(['/pawge-sheepdog.js']);
  expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
  expect(errors).toEqual([]);
});

test('单标签 IIFE：脚本放在别的网站上（unpkg 那样），没写 crossorigin，宠物也取得来，取的是同一个版本的', async ({ page, baseURL }) => {
  const asked: string[] = [];
  await page.route('https://cdn.test/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    asked.push(pathname);
    // 另发一次请求，不用 route.fetch：Firefox 会把原来的 Host（cdn.test）一起带过去，预览服务器不认，回 403
    const file = await page.request.get(`${String(baseURL)}/${pathname.split('/').at(-1) ?? ''}`);
    await route.fulfill({ body: await file.body(), headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' } });
  });
  await page.route('**/elsewhere.html', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>x</title><p>Hello</p><script src="https://cdn.test/@pawge/sdk@1/dist/pawge.iife.js" data-pets="bookmark,sheepdog" defer></script>' }));
  await page.goto('/elsewhere.html');
  await expect.poll(() => page.evaluate(() => (window as unknown as { Pawge?: { instance: { getStatus(): { slots: Array<{ petId: string; healthy: boolean }> } } | null } }).Pawge?.instance?.getStatus().slots.map((s) => `${s.petId}:${String(s.healthy)}`) ?? []), { timeout: 20_000 }).toEqual(['bookmark:true', 'sheepdog:true']);
  // 网址里写的是 @1：隔一会儿再问，@1 可能已经是新的一版，宠物的文件就和先来的这份对不上了
  const version = await page.evaluate(() => (window as unknown as { Pawge: { version: string } }).Pawge.version);
  expect(asked.sort()).toEqual(['/@pawge/sdk@1/dist/pawge.iife.js', ...['bookmark', 'sheepdog'].map((pet) => `/@pawge/sdk@${version}/dist/pawge-${pet}.js`)].sort());
});

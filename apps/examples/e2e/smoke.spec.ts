import { expect, test, type Page } from '@playwright/test';
import { OFFICIAL_PET_NAMES } from '@pawge/sdk/cards';

/**
 * 全形态接入冒烟（实施计划 P5.1，蓝图 7.5、7.6）：每种接入形态一页，三引擎各跑一遍。
 * 断言：两只官方宠物都挂上且健康、页面上只有一个舞台、零 CSP 违规、零页面错误；
 * 框架页卸载组件后舞台消失、重新挂载后恢复（引用计数）；React 页在 StrictMode 下仍只有一个舞台。
 */

interface Probe {
  readonly hosts: number;
  readonly slots: ReadonlyArray<string>;
  readonly mounted: boolean | null;
}

async function open(page: Page, path: string): Promise<{ errors: string[]; csp: string[] }> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // Firefox 会按 img-src 'none' 拦下浏览器自己发起的 /favicon.ico 请求并报错：那是浏览器界面行为，不是页面或 Pawge 的资源
    if (m.type() === 'error' && !/favicon\.ico/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      if (!e.blockedURI.endsWith('/favicon.ico')) w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  await page.goto(path);
  await page.waitForFunction(() => window.__example !== undefined);
  return { errors, csp: [] };
}

function probe(page: Page): Promise<Probe> {
  return page.evaluate(() => {
    const p = window.__example?.instance() ?? null;
    const st = p?.getStatus();
    return {
      hosts: document.querySelectorAll('pawge-stage-host').length,
      slots: st ? st.slots.map((s) => `${s.petId}:${String(s.healthy)}`) : [],
      mounted: st ? st.mounted : null,
    };
  });
}

const BOTH = ['bookmark:true', 'chameleon:true'];

for (const [name, path, togglable] of [
  ['ESM 入口', '/esm.html', true],
  ['单标签 IIFE（超严苛 CSP + Trusted Types）', '/iife.html', false],
  ['React（StrictMode）', '/react.html', true],
  ['Vue', '/vue.html', true],
  ['Svelte', '/svelte.html', true],
  ['Web Component', '/element.html', true],
] as const) {
  test(`${name}：两只官方宠物挂载、单舞台、零违规零错误${togglable ? '；卸载组件后舞台消失、重新挂载后恢复' : ''}`, async ({ page }) => {
    const { errors } = await open(page, path);
    await expect.poll(() => probe(page), { timeout: 15_000 }).toEqual({ hosts: 1, slots: BOTH, mounted: true });
    await page.waitForTimeout(1500);
    expect(await probe(page)).toEqual({ hosts: 1, slots: BOTH, mounted: true });
    if (togglable) {
      // 直接派发 click：宠物可能正站在开关上，真实指针会按到宠物（这正是设计），而这里要验的是组件卸载
      await page.locator('#toggle').dispatchEvent('click');
      await expect.poll(() => page.evaluate(() => document.querySelectorAll('pawge-stage-host').length), { timeout: 10_000 }).toBe(0);
      await page.locator('#toggle').dispatchEvent('click');
      await expect.poll(() => probe(page), { timeout: 15_000 }).toEqual({ hosts: 1, slots: BOTH, mounted: true });
    }
    expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('单标签 IIFE：window.Pawge 暴露版本、官方宠物与 ready；只请求页面自身的文件', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (!r.url().endsWith('/favicon.ico')) requests.push(r.url());
  });
  await open(page, '/iife.html');
  const api = await page.evaluate(async () => {
    const g = (window as unknown as { Pawge?: { version: string; officialPets: string[]; ready: Promise<unknown> } }).Pawge;
    const ready = g ? await g.ready : null;
    return { version: g?.version ?? null, pets: g?.officialPets ?? [], ready: ready !== null };
  });
  expect(api).toEqual({ version: expect.stringMatching(/^\d+\.\d+\.\d+/) as unknown, pets: OFFICIAL_PET_NAMES, ready: true });
  const origin = new URL(page.url()).origin;
  for (const url of requests) expect(url.startsWith(`${origin}/`), url).toBe(true);
  expect(requests.map((u) => new URL(u).pathname).sort()).toEqual(['/iife-probe.js', '/iife.html', '/pawge.iife.js', '/static.css']);
});

test('单标签 IIFE：叫来牧羊犬时，它的模型才从脚本旁边取来；超严苛 CSP 与 Trusted Types 下也一样', async ({ page }) => {
  const models: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/pawge-sheepdog.js')) models.push(new URL(r.url()).pathname);
  });
  const { errors } = await open(page, '/iife.html');
  await expect.poll(() => probe(page), { timeout: 15_000 }).toEqual({ hosts: 1, slots: BOTH, mounted: true });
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

test('ESM 入口：站长经 PawgeDirector 编排（施放、走向元素、说话、事件订阅）', async ({ page }) => {
  const { errors } = await open(page, '/esm.html');
  await expect.poll(() => probe(page), { timeout: 15_000 }).toEqual({ hosts: 1, slots: BOTH, mounted: true });
  const out = await page.evaluate(async () => {
    const p = window.__example?.instance();
    if (!p) throw new Error('no instance');
    const slots = p.getStatus().slots;
    const bookmark = slots.find((s) => s.petId === 'bookmark')?.slotId;
    const events: string[] = [];
    const off = p.on('skill', (e) => events.push(`${e.petId}:${e.skillId}:${e.stage}`));
    // 刚上台的宠物可能还在下落：落地前编排会被拒，稍等重试（与站长的正常用法一致）
    let walked = false;
    for (let i = 0; i < 50 && !walked; i++) {
      walked = p.director.goToElement('#card', { slotId: bookmark });
      if (!walked) await new Promise((r) => setTimeout(r, 100));
    }
    p.director.say('你好', { slotId: bookmark });
    const done = new Promise<void>((resolve) => {
      const stop = p.on('skill', (e) => {
        if (e.skillId === 'stamp' && e.stage !== 'start') {
          stop();
          resolve();
        }
      });
    });
    const cast = p.director.castSkill('stamp', { slotId: bookmark, target: '#card' });
    await Promise.race([done, new Promise((r) => setTimeout(r, 30_000))]);
    off();
    return { walked, cast, events };
  });
  expect(out.walked).toBe(true);
  expect(out.cast).toBe(true);
  expect(out.events).toContain('bookmark:stamp:start');
  expect(out.events.some((e) => e.startsWith('bookmark:stamp:') && e !== 'bookmark:stamp:start')).toBe(true);
  expect(errors).toEqual([]);
});

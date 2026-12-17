import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/**
 * 跨标签页漫游（蓝图 6.2、实施计划 P3.8）：两个标签页各挂一份正式 createPawge（官方五域，Web Locks + IndexedDB），
 * 验证同一时刻只有一个标签页有宠物、非主权页停放槽位、菜单“叫它过来”触发离场与对侧入场、关闭主权页后接管、整页跳转接力。
 */

/**
 * 各引擎在 Playwright 下对后台标签页的可见性处理不同（Firefox 只有前台可见，另两个全部可见）。
 * 这里测的是内核与漫游后端的协议，统一把页面视为可见；隐藏时的让位规则由 storage 的单测覆盖。
 */
async function visibleContext(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    const w = window as unknown as { __hostErrors: string[] };
    w.__hostErrors = [];
    window.addEventListener('error', (e) => w.__hostErrors.push(`error:${e.message}`));
    window.addEventListener('unhandledrejection', (e) => w.__hostErrors.push(`rejection:${String(e.reason)}`));
  });
}

async function openRoam(context: BrowserContext, ns: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`/roam.html?ns=${ns}`);
  await page.waitForFunction(() => window.__pawgeRoam !== undefined);
  await page.evaluate(() => window.__pawgeRoam?.ready);
  return page;
}

function isPrimary(page: Page): Promise<boolean> {
  return page.evaluate(() => window.__pawgeRoam?.pawge.getStatus().presencePrimary ?? false);
}

/** 各槽位容器是否处于停放（data-parked，display: none） */
function parked(page: Page): Promise<boolean[]> {
  return page.evaluate(() => {
    const root = document.querySelector('pawge-stage-host')?.shadowRoot;
    return [...(root?.querySelectorAll('.pawge-slot') ?? [])].map((s) => s.hasAttribute('data-parked') && getComputedStyle(s).display === 'none');
  });
}

function presenceLog(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      window.__pawgeRoam?.pawge
        .getDiagnostics()
        .recentEvents.filter((e) => e.code.startsWith('presence'))
        .map((e) => `${e.code} ${e.detail}`) ?? [],
  );
}

function hostErrors(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __hostErrors: string[] }).__hostErrors);
}

/** 两个标签页都就绪后，等到只剩一个主权页，再等过 3s 请求间隔（打开标签页触发的焦点请求会占用它）；返回 [主权页, 另一页] */
async function settledPair(context: BrowserContext, ns: string): Promise<[Page, Page]> {
  const a = await openRoam(context, ns);
  await expect.poll(() => isPrimary(a)).toBe(true);
  const b = await openRoam(context, ns);
  await expect.poll(async () => Number(await isPrimary(a)) + Number(await isPrimary(b)), { timeout: 6000 }).toBe(1);
  await new Promise((r) => setTimeout(r, 3100));
  return (await isPrimary(a)) ? [a, b] : [b, a];
}

let seq = 0;
const ns = (name: string): string => `${name}${String(Date.now())}${String(++seq)}`;

test.describe('跨标签页漫游（P3.8）', () => {
  test('同一时刻只有一个标签页有宠物：非主权页停放槽位、不在菜单里列宠物项', async ({ context }) => {
    await visibleContext(context);
    const [p, o] = await settledPair(context, ns('one'));
    expect(await parked(p)).toEqual([false]);
    expect(await parked(o)).toEqual([true]);
    await o.keyboard.press('Alt+Shift+M');
    const call = o.getByRole('menuitem', { name: /Call it here|叫它过来/ });
    await expect(call).toBeVisible();
    await expect(o.getByRole('menuitem', { name: /Skills|技能/ })).toHaveCount(0);
    await o.keyboard.press('Escape');
    expect(await hostErrors(p)).toEqual([]);
    expect(await hostErrors(o)).toEqual([]);
  });

  test('菜单“叫它过来”：主权页的宠物从边缘离场，交接包交给请求页，宠物从对侧入场', async ({ context }, info) => {
    await visibleContext(context);
    const [p, o] = await settledPair(context, ns('call'));
    // 同一窗口里两页的窗口中心相同，移交方向恒为 right：先把宠物放到右侧边缘附近，
    // 离场只需走一小段，CI 负载再高也能在 2.5s 内真正走出视口（而不是被超时打包）
    await p.evaluate(() => {
      window.__pawgeStudio?.pets.get('slot-1')?.dropAt(window.innerWidth - 160, window.innerHeight * 0.4);
    });
    // 宠物先落地站稳，离场才有意义
    await new Promise((r) => setTimeout(r, 1500));
    await o.keyboard.press('Alt+Shift+M');
    await o.getByRole('menuitem', { name: /Call it here|叫它过来/ }).click();
    // 离场最多 2.5s，加上移交与入场
    await expect.poll(() => isPrimary(o), { timeout: 6000 }).toBe(true);
    await expect.poll(() => isPrimary(p)).toBe(false);
    expect((await presenceLog(o)).some((l) => l.startsWith('presence.request sent'))).toBe(true);
    const out = await presenceLog(p);
    expect(out.some((l) => l.startsWith('presence.exit 1 → '))).toBe(true);
    // Chromium 下后台标签页照常跑帧，宠物应真正跑出视口而不是等满 2.5s 被打包；
    // 其余引擎只有前台标签页跑帧，离场动画是否可见取决于窗口排布，只断言交接本身
    if (info.project.name === 'chromium') expect(out).toContain('presence.left 1/1');
    await expect.poll(async () => (await presenceLog(o)).some((l) => /^presence\.enter slot-1: (left|right)$/.test(l))).toBe(true);
    await expect.poll(() => parked(p)).toEqual([true]);
    expect(await parked(o)).toEqual([false]);
    // 入场后宠物在新标签页正常生活
    await expect.poll(() => o.evaluate(() => window.__pawgeRoam?.pawge.getStatus().slots[0]?.healthy ?? false)).toBe(true);
    expect(await hostErrors(p)).toEqual([]);
    expect(await hostErrors(o)).toEqual([]);
  });

  test('关闭主权页：另一页接管，取消停放，宠物照常出现', async ({ context }) => {
    await visibleContext(context);
    const [p, o] = await settledPair(context, ns('close'));
    await p.close();
    await expect.poll(() => isPrimary(o), { timeout: 2000 }).toBe(true);
    await expect.poll(() => parked(o)).toEqual([false]);
    expect(await hostErrors(o)).toEqual([]);
  });

  test('同标签页整页跳转：pagehide 写接力，新页面挂载后宠物从同侧边缘续接', async ({ context }) => {
    await visibleContext(context);
    const name = ns('relay');
    const page = await openRoam(context, name);
    await expect.poll(() => isPrimary(page)).toBe(true);
    await new Promise((r) => setTimeout(r, 1500));
    await page.goto(`/roam.html?ns=${name}&hop=1`);
    await page.waitForFunction(() => window.__pawgeRoam !== undefined);
    await page.evaluate(() => window.__pawgeRoam?.ready);
    await expect.poll(() => isPrimary(page), { timeout: 3000 }).toBe(true);
    await expect.poll(async () => (await presenceLog(page)).some((l) => /^presence\.enter slot-1: (left|right)$/.test(l))).toBe(true);
    expect(await hostErrors(page)).toEqual([]);
  });
});

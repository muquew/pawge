import { expect, test, type Page } from '@playwright/test';
import { host, isPrimary, openTab, routeHost } from './harness.js';

/**
 * 同源多标签页灵魂漫游（蓝图 6.2，实施计划 P3.6）：真实浏览器、真实 Web Locks 与 BroadcastChannel。
 */

/** 在观察页上收集测试频道的时间戳 */
async function listen(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __events: Array<{ type: string; tab: string; at: number }> };
    w.__events = [];
    const ch = new BroadcastChannel('pawge_test');
    ch.onmessage = (e: MessageEvent<{ type: string; tab: string; at: number }>) => {
      w.__events.push(e.data);
    };
  });
}

function events(page: Page): Promise<Array<{ type: string; tab: string; at: number }>> {
  return page.evaluate(() => (window as unknown as { __events: Array<{ type: string; tab: string; at: number }> }).__events);
}

test.describe('同源多标签页漫游', () => {
  test('任一时刻只有一个主权页；关闭主权页后排队的标签页 < 50ms 接管', async ({ context }) => {
    await routeHost(context);
    const a = await openTab(context, 'a');
    await expect.poll(() => isPrimary(a)).toBe(true);
    const b = await openTab(context, 'b');
    const c = await openTab(context, 'c');
    await listen(b);
    await listen(c);
    await b.waitForTimeout(200);
    expect([await isPrimary(a), await isPrimary(b), await isPrimary(c)]).toEqual([true, false, false]);

    await a.close();
    await expect.poll(async () => (await isPrimary(b)) !== (await isPrimary(c))).toBe(true);
    const evs = await events(b.isClosed() ? c : b);
    const hide = evs.find((e) => e.type === 'pagehide' && e.tab === 'a');
    const took = evs.find((e) => e.type === 'primary' && e.tab !== 'a');
    expect(hide).toBeDefined();
    expect(took).toBeDefined();
    if (hide && took) expect(took.at - hide.at).toBeLessThan(50);
    expect((await isPrimary(b)) && (await isPrimary(c))).toBe(false);
  });

  test('主权页崩溃（无 pagehide）：浏览器回收锁，排队的标签页随即接管', async ({ context, browserName }) => {
    // 只有 Chromium 的 CDP 能让渲染进程崩溃；另两个引擎由上一条“关闭”用例覆盖接管路径
    test.skip(browserName !== 'chromium', '需要 CDP Page.crash');
    await routeHost(context);
    const a = await openTab(context, 'a');
    await expect.poll(() => isPrimary(a)).toBe(true);
    const b = await openTab(context, 'b');
    await b.waitForTimeout(100);
    expect(await isPrimary(b)).toBe(false);
    const cdp = await context.newCDPSession(a);
    const t0 = Date.now();
    void cdp.send('Page.crash').catch(() => undefined);
    await expect.poll(() => isPrimary(b), { intervals: [5] }).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  test('获得焦点的标签页把宠物叫过来：主权页交出交接包，请求方收到后成为唯一主权', async ({ context }) => {
    await routeHost(context);
    const a = await openTab(context, 'a');
    await expect.poll(() => isPrimary(a)).toBe(true);
    const b = await openTab(context, 'b');
    await b.waitForTimeout(100);
    // 无头浏览器的焦点事件不可靠：直接走与焦点相同的请求入口（菜单“叫它过来”）
    expect(await b.evaluate(() => window.__e2e.presence.requestPrimary())).toBe(true);
    await expect.poll(() => isPrimary(b)).toBe(true);
    expect(await isPrimary(a)).toBe(false);
    const received = await b.evaluate(() => window.__e2e.received);
    expect(received).toHaveLength(1);
    expect(received[0]?.slots[0]?.petId).toBe('dummy-box');
    expect(await a.evaluate(() => window.__e2e.edges)).toHaveLength(1);
    // 3s 内的第二次请求被拒（防止来回瞬移）
    expect(await a.evaluate(() => window.__e2e.presence.requestPrimary())).toBe(true);
    await expect.poll(() => isPrimary(a)).toBe(true);
    expect(await b.evaluate(() => window.__e2e.presence.requestPrimary())).toBe(false);
  });

  test('往返缓存资格：不注册 unload / beforeunload；pagehide 后不持锁、不排队；返回后重新排队', async ({ context }) => {
    // Playwright 下的无头 Chromium 不做往返缓存还原（notRestoredReasons 为 masked），
    // 因此这里断言资格条件本身；pageshow.persisted 的恢复路径由单测（FakeTab）覆盖。
    await routeHost(context);
    const a = await openTab(context, 'a');
    await expect.poll(() => isPrimary(a)).toBe(true);
    const b = await openTab(context, 'b');
    await b.waitForTimeout(100);
    expect(await a.evaluate(() => (window as unknown as { __unloadListeners: number }).__unloadListeners)).toBe(0);
    await a.goto(`${await host()}/away.html`);
    await expect.poll(() => isPrimary(b)).toBe(true);
    const locks = await b.evaluate(async () => {
      const q = await navigator.locks.query();
      return { held: q.held?.length ?? 0, pending: q.pending?.length ?? 0 };
    });
    expect(locks).toEqual({ held: 1, pending: 0 });
    await a.goBack();
    await a.waitForFunction(() => typeof window.__e2e === 'object');
    await b.close();
    await expect.poll(() => isPrimary(a)).toBe(true);
  });

  test('IndexedDB 记忆跨标签页共享：主权页写入，其他标签页读到同一份', async ({ context }) => {
    await routeHost(context);
    const a = await openTab(context, 'a');
    const b = await openTab(context, 'b');
    expect(await a.evaluate(() => window.__e2e.bumpVisits())).toBe(1);
    expect(await b.evaluate(() => window.__e2e.readVisits())).toBe(1);
    expect(await b.evaluate(() => window.__e2e.bumpVisits())).toBe(2);
    expect(await a.evaluate(() => window.__e2e.readVisits())).toBe(2);
  });
});

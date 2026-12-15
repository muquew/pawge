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

/**
 * 引擎差异：Playwright 下 Firefox 只有前台标签页可见，Chromium 与 WebKit 的每个页面都可见。
 * 隐藏的标签页按设计不排队，所以用例先用 bringToFront 把要测的标签页放到前台，再断言主权。
 */
async function front(page: Page): Promise<void> {
  await page.bringToFront();
  await expect.poll(() => page.evaluate(() => document.visibilityState)).toBe('visible');
}

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? Number.NaN;
}

test.describe('同源多标签页漫游', () => {
  test('任一时刻只有一个主权页；关闭主权页后排队的标签页 < 50ms 接管（三轮取中位数）', async ({ context }) => {
    await routeHost(context);
    const tabs: Page[] = [];
    for (const id of ['a', 'b', 'c', 'd']) tabs.push(await openTab(context, id));
    for (const t of tabs) await listen(t);
    const latencies: number[] = [];
    const primaries = async (): Promise<Page[]> => {
      const flags = await Promise.all(tabs.map((t) => isPrimary(t)));
      return tabs.filter((_, i) => flags[i]);
    };
    if (tabs[0]) await front(tabs[0]);
    for (let round = 0; round < 3; round++) {
      await expect.poll(async () => (await primaries()).length, { timeout: 5000 }).toBe(1);
      const [primary] = await primaries();
      if (!primary) break;
      const id = await primary.evaluate(() => window.__e2e.tab);
      tabs.splice(tabs.indexOf(primary), 1);
      const watcher = tabs[0];
      if (!watcher) break;
      await primary.close();
      await expect.poll(async () => (await primaries()).length, { timeout: 5000 }).toBe(1);
      // 等测试频道把本轮的 pagehide 与接管时间戳都送到观察页
      const pick = async (): Promise<number | null> => {
        const evs = await events(watcher);
        const hide = evs.findLast((e) => e.type === 'pagehide' && e.tab === id);
        const took = hide ? evs.find((e) => e.type === 'primary' && e.tab !== id && e.at >= hide.at) : undefined;
        return hide && took ? took.at - hide.at : null;
      };
      await expect.poll(pick).not.toBeNull();
      const latency = await pick();
      if (latency !== null) latencies.push(latency);
    }
    expect(latencies).toHaveLength(3);
    expect(median(latencies), `三轮接管延迟 ${latencies.join(' / ')} ms`).toBeLessThan(50);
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
    // 时延主要是浏览器发现渲染进程死亡的时间，不在本库控制之内；这里只要求“随即”（数秒内）
    await expect.poll(() => isPrimary(b), { intervals: [5], timeout: 5000 }).toBe(true);
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  test('获得焦点的标签页把宠物叫过来：主权页交出交接包，请求方收到后成为唯一主权', async ({ context }) => {
    await routeHost(context);
    const a = await openTab(context, 'a');
    const b = await openTab(context, 'b');
    await front(a);
    await expect.poll(() => isPrimary(a), { timeout: 5000 }).toBe(true);
    await front(b);
    // 无头浏览器的焦点事件不可靠：直接走与焦点相同的请求入口（菜单“叫它过来”）
    expect(await b.evaluate(() => window.__e2e.presence.requestPrimary())).toBe(true);
    await expect.poll(() => isPrimary(b)).toBe(true);
    expect(await isPrimary(a)).toBe(false);
    const received = await b.evaluate(() => window.__e2e.received);
    expect(received).toHaveLength(1);
    expect(received[0]?.slots[0]?.petId).toBe('dummy-box');
    expect(await a.evaluate(() => window.__e2e.edges)).toHaveLength(1);
    // 叫回去；3s 内 b 的第二次请求被拒（防止来回瞬移）
    await front(a);
    expect(await a.evaluate(() => window.__e2e.presence.requestPrimary())).toBe(true);
    await expect.poll(() => isPrimary(a)).toBe(true);
    expect(await b.evaluate(() => window.__e2e.presence.requestPrimary())).toBe(false);
  });

  test('往返缓存资格：不注册 unload / beforeunload；pagehide 后不持锁、不排队；返回后重新排队', async ({ context }) => {
    // Playwright 下的无头 Chromium 不做往返缓存还原（notRestoredReasons 为 masked），
    // 因此这里断言资格条件本身；pageshow.persisted 的恢复路径由单测（FakeTab）覆盖。
    await routeHost(context);
    const a = await openTab(context, 'a');
    const b = await openTab(context, 'b');
    await front(a);
    await expect.poll(() => isPrimary(a), { timeout: 5000 }).toBe(true);
    expect(await a.evaluate(() => (window as unknown as { __unloadListeners: number }).__unloadListeners)).toBe(0);
    await a.goto(`${await host()}/away.html`);
    await front(b);
    await expect.poll(() => isPrimary(b), { timeout: 5000 }).toBe(true);
    const locks = await b.evaluate(async () => {
      const q = await navigator.locks.query();
      return { held: q.held?.length ?? 0, pending: q.pending?.length ?? 0 };
    });
    expect(locks).toEqual({ held: 1, pending: 0 });
    await a.goBack();
    await a.waitForFunction(() => typeof window.__e2e === 'object');
    await b.close();
    await front(a);
    await expect.poll(() => isPrimary(a), { timeout: 5000 }).toBe(true);
  });

  test('IndexedDB 记忆跨标签页共享：一个标签页写入，其他标签页读到同一份', async ({ context }) => {
    await routeHost(context);
    const a = await openTab(context, 'a');
    const b = await openTab(context, 'b');
    expect(await a.evaluate(() => window.__e2e.bumpVisits())).toBe(1);
    expect(await b.evaluate(() => window.__e2e.readVisits())).toBe(1);
    expect(await b.evaluate(() => window.__e2e.bumpVisits())).toBe(2);
    expect(await a.evaluate(() => window.__e2e.readVisits())).toBe(2);
  });
});

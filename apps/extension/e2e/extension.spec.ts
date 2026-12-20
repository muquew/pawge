import { expect, SITE_A, SITE_B, test, until } from './fixtures.js';

test.describe('MV3 扩展（实施计划 P5.2）', () => {
  test('跨域名标签切换：宠物在 127.0.0.1 与 localhost 两个站点之间漫游，同一时刻只在一个标签页', async ({ ext }) => {
    const a = await ext.context.newPage();
    await a.goto(`${SITE_A}/page.html`);
    await until(() => ext.tabStatus(a), (s) => s.page?.state === 'running', 30_000, 'A running');
    expect(await ext.stageHosts(a)).toEqual(['extension']);

    const b = await ext.context.newPage();
    await b.goto(`${SITE_B}/page.html`);
    const sb = await until(() => ext.tabStatus(b), (s) => s.page?.state === 'running', 30_000, 'B running');
    expect(sb.primary).toBe(true);
    const sa = await ext.tabStatus(a);
    expect(sa.page?.state).toBe('elsewhere');
    expect(sa.elsewhere).toBe(true);
    // 交接包跟着主权过来：宠物从边缘入场而不是重新出生
    const diag = await until(() => ext.command(b, { c: 'diagnostics' }), (r) => r.ok && JSON.stringify(r.data).includes('presence.enter'), 15_000, 'B presence.enter');
    expect(diag.tabId).toBe(await ext.tabIdOf(b));

    await a.bringToFront();
    await until(() => ext.tabStatus(a), (s) => s.page?.state === 'running' && s.primary, 30_000, 'A running again');
    expect((await ext.tabStatus(b)).page?.state).toBe('elsewhere');
  });

  test('站长已装 SDK 的页面：扩展握手后静默让位，页面上只有站长的一个舞台', async ({ ext }) => {
    const p = await ext.context.newPage();
    await p.goto(`${SITE_A}/site-sdk.html`);
    await until(() => p.evaluate(() => (window as unknown as { Pawge?: { instance?: { getStatus(): { mounted: boolean } } } }).Pawge?.instance?.getStatus().mounted === true), Boolean, 20_000, 'site mounted');
    const s = await until(() => ext.tabStatus(p), (x) => x.page?.state === 'yielded', 20_000, 'yielded');
    expect(s.primary).toBe(false);
    await p.waitForTimeout(1500);
    expect(await ext.stageHosts(p)).toEqual([null]);
  });

  test('站长 SDK 晚于扩展挂载：扩展舞台在同一次分发里让位，站长舞台照常挂载', async ({ ext }) => {
    const p = await ext.context.newPage();
    await p.goto(`${SITE_A}/site-sdk-late.html`);
    await until(() => ext.stageHosts(p), (h) => h.length === 1 && h[0] === 'extension', 20_000, 'extension stage first');
    await until(() => p.evaluate(() => (window as unknown as { Pawge?: { instance?: { getStatus(): { mounted: boolean } } } }).Pawge?.instance?.getStatus().mounted === true), Boolean, 20_000, 'site mounted');
    expect(await ext.stageHosts(p)).toEqual([null]);
    await until(() => ext.tabStatus(p), (x) => x.page?.state === 'yielded', 10_000, 'yielded');
    await p.waitForTimeout(1000);
    expect(await ext.stageHosts(p)).toEqual([null]);
  });

  test('站点 meta off 与用户规则取更保守者；Popup 改设置即时生效', async ({ ext }) => {
    const off = await ext.context.newPage();
    await off.goto(`${SITE_B}/meta-off.html`);
    await until(() => ext.tabStatus(off), (s) => s.page?.state === 'off' && s.page.reason === 'meta-off', 15_000, 'meta off');
    expect(await ext.stageHosts(off)).toEqual([]);

    const p = await ext.context.newPage();
    await p.goto(`${SITE_A}/page.html`);
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'running', 30_000, 'running');
    const tabId = await ext.tabIdOf(p);

    // Popup：取消静音
    const popup = await ext.context.newPage();
    await popup.goto(`chrome-extension://${ext.extensionId}/popup/popup.html?tab=${String(tabId)}`);
    await expect(popup.getByTestId('status')).toHaveText('宠物正在这一页');
    await popup.getByLabel('静音').uncheck();
    await until(() => ext.tabStatus(p), (s) => s.page?.muted === false, 10_000, 'unmuted');

    // Popup：在本站“一直关掉” → 舞台撤下；改回“出现”恢复
    await popup.getByRole('radio', { name: '一直关掉' }).check();
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'off' && s.page.reason === 'site-rule', 10_000, 'site off');
    await until(() => ext.stageHosts(p), (h) => h.length === 0, 10_000, 'stage removed');
    await popup.getByRole('radio', { name: '出现' }).check();
    await p.bringToFront();
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'running', 30_000, 'running again');
  });
});

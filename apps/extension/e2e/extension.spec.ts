import { OFFICIAL_PET_NAMES } from '@pawge/sdk/cards';
import { expect, SITE_A, SITE_B, test, until } from './fixtures.js';

/** 在小窗里求值的函数用到的那一点 API */
declare const chrome: { readonly storage: { readonly local: { get(keys: null): Promise<Record<string, unknown>> } } };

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

  test('站点 meta off 与用户规则取更保守者；小窗里的本站开关即时生效', async ({ ext }) => {
    const off = await ext.context.newPage();
    await off.goto(`${SITE_B}/meta-off.html`);
    await until(() => ext.tabStatus(off), (s) => s.page?.state === 'off' && s.page.reason === 'meta-off', 15_000, 'meta off');
    expect(await ext.stageHosts(off)).toEqual([]);

    const p = await ext.context.newPage();
    await p.goto(`${SITE_A}/page.html`);
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'running', 30_000, 'running');

    const popup = await ext.popup(p);
    await expect(popup.getByTestId('status')).toHaveText('宠物正在这一页');

    // 关掉本站 → 舞台撤下；关了才问关多久；改回来恢复
    const site = popup.getByRole('switch', { name: '允许宠物来这个网站' });
    await expect(popup.getByRole('radio')).toHaveCount(0);
    await site.uncheck();
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'off' && s.page.reason === 'site-rule', 10_000, 'site off');
    await until(() => ext.stageHosts(p), (h) => h.length === 0, 10_000, 'stage removed');
    await expect(popup.getByTestId('status')).toHaveText('你在这个网站关掉了宠物');
    await popup.getByRole('radio', { name: '关到退出浏览器为止' }).check();
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'off' && s.page.reason === 'session-off', 10_000, 'session off');
    await site.check();
    await expect(popup.getByRole('radio')).toHaveCount(0);
    await p.bringToFront();
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'running', 30_000, 'running again');
  });

  test('上一级域名关着时，在子域名上打开，真的打得开', async ({ ext }) => {
    const p = await ext.context.newPage();
    await p.goto(`${SITE_B.replace('localhost', 'sub.localhost')}/page.html`);
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'running', 30_000, 'running');
    const popup = await ext.popup(p);
    await popup.getByText('更多设置').click();
    await popup.getByText('站点规则').click();
    await popup.getByRole('textbox', { name: '不让宠物去的网站' }).fill('https://LOCALHOST/');
    await popup.getByRole('button', { name: '添加' }).click();
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'off', 10_000, 'off by the parent rule');
    const site = popup.getByRole('switch', { name: '允许宠物来这个网站' });
    await site.check();
    await p.bringToFront();
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'running', 30_000, 'on again');
    await expect(site).toBeChecked();

    // 上一级只是这次关着：在子域名上开也好、改成一直关着也好，上一级的都还关着
    const parent = await ext.context.newPage();
    await parent.goto(`${SITE_B}/page.html`);
    const parentPopup = await ext.popup(parent);
    await expect(parentPopup.getByTestId('status')).toHaveText('你在这个网站关掉了宠物');
    await parentPopup.getByRole('radio', { name: '关到退出浏览器为止' }).check();
    await until(() => ext.tabStatus(parent), (s) => s.page?.reason === 'session-off', 10_000, 'parent off for this session');
    await popup.getByRole('radio', { name: '一直关着' }).check();
    await until(() => ext.tabStatus(p), (s) => s.page?.reason === 'site-rule', 10_000, 'sub off for good');
    expect((await ext.tabStatus(parent)).page?.reason).toBe('session-off');
    await site.check();
    await p.bringToFront();
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'running', 30_000, 'sub on by itself');
    expect((await ext.tabStatus(parent)).page?.reason).toBe('session-off');
  });

  test('在关掉宠物的网站上也能清零、导入记忆，说清了就是真清了', async ({ ext }) => {
    const p = await ext.context.newPage();
    await p.goto(`${SITE_A}/page.html`);
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'running', 30_000, 'running');
    const popup = await ext.popup(p);
    await popup.getByRole('switch', { name: '允许宠物来这个网站' }).uncheck();
    await until(() => ext.stageHosts(p), (h) => h.length === 0, 10_000, 'stage removed');
    // 清掉以后留着一条空的，别的标签页里的旧记忆才写不回来
    const stored = (): Promise<string[]> => popup.evaluate(async () => Object.entries(await chrome.storage.local.get(null))
      .filter(([k, v]) => k.startsWith('pawge:v1:bookmark:') && (v as { payload: unknown }).payload !== null).map(([k]) => k));
    await until(stored, (keys) => keys.length > 0, 10_000, 'something remembered');
    await popup.getByText('更多设置').click();
    await popup.getByText('记忆', { exact: true }).click();
    const saved = popup.waitForEvent('download');
    await popup.getByRole('button', { name: '导出 · 书签精灵' }).click();
    const file = await (await saved).path();
    await popup.getByRole('button', { name: '清零 · 书签精灵' }).click();
    await popup.getByRole('button', { name: '再点一次清零 · 书签精灵' }).click();
    await expect(popup.getByTestId('note')).toHaveText('已清零');
    expect(await stored()).toEqual([]);
    await popup.locator('[data-key="import-file-bookmark"]').setInputFiles(file);
    await expect(popup.getByTestId('note')).toHaveText('已导入');
    expect(await stored()).not.toEqual([]);
  });

  test('导入记忆以后，宠物刚离开的标签页不再留着旧的那份，回去时重新读', async ({ ext }) => {
    const a = await ext.context.newPage();
    await a.goto(`${SITE_A}/page.html`);
    await until(() => ext.tabStatus(a), (s) => s.page?.state === 'running', 30_000, 'A running');
    const b = await ext.context.newPage();
    await b.goto(`${SITE_B}/page.html`);
    await until(() => ext.tabStatus(b), (s) => s.page?.state === 'running', 30_000, 'B running');
    expect((await ext.tabStatus(a)).page?.state).toBe('elsewhere');
    const memory = await ext.command(b, { c: 'export', petId: 'bookmark' });
    expect((await ext.tabStatus(a)).page?.state).toBe('elsewhere');
    expect(await ext.command(b, { c: 'import', petId: 'bookmark', json: memory.data })).toMatchObject({ ok: true, tabId: await ext.tabIdOf(b) });
    expect((await ext.tabStatus(a)).page?.state).toBe('idle');
    await a.bringToFront();
    await until(() => ext.tabStatus(a), (s) => s.page?.state === 'running', 30_000, 'A running again');
  });

  test('在另一个标签页里摸过它、直接关掉那一页：回到原来的标签页，那几下还算数', async ({ ext }) => {
    const affinity = (): Promise<number> => ext.helper.evaluate(async () => {
      const all = await chrome.storage.local.get(null);
      return (all['pawge:v1:bookmark:state'] as { payload?: { drives?: { affinity?: number } } } | undefined)?.payload?.drives?.affinity ?? -1;
    });
    const a = await ext.context.newPage();
    await a.goto(`${SITE_A}/page.html`);
    await until(() => ext.tabStatus(a), (s) => s.page?.state === 'running', 30_000, 'A running');
    const b = await ext.context.newPage();
    await b.goto(`${SITE_B}/page.html`);
    await until(() => ext.tabStatus(b), (s) => s.page?.state === 'running', 30_000, 'B running');
    const before = await until(affinity, (v) => v >= 0, 20_000, 'first save');
    for (let i = 0; i < 6; i++) {
      const pet = (await ext.stage(b)).pets[0];
      if (pet) await b.mouse.click(pet.x, pet.y + pet.h * 0.1);
      await b.waitForTimeout(1200);
    }
    const petted = await until(affinity, (v) => v > before + 0.2, 20_000, 'petting saved');
    // 关掉这一页：没有交接包，原来那页只能自己从盘上读
    await b.close();
    await a.bringToFront();
    await until(() => ext.tabStatus(a), (s) => s.page?.state === 'running', 30_000, 'A running again');
    await a.waitForTimeout(500);
    const c = await ext.context.newPage();
    await c.goto(`${SITE_B}/page.html`);
    await until(() => ext.tabStatus(c), (s) => s.page?.state === 'running', 30_000, 'C running');
    expect(await affinity()).toBeGreaterThan(petted - 0.1);
  });

  test('宠物菜单和小窗改的是同一份设置：谁后改听谁的，两边显示一样', async ({ ext }) => {
    const p = await ext.context.newPage();
    await p.goto(`${SITE_A}/page.html`);
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'running', 30_000, 'running');
    const popup = await ext.popup(p);
    await popup.getByText('更多设置').click();
    const muted = popup.getByRole('switch', { name: '静音' });
    const freq = popup.getByRole('combobox', { name: '活跃度' });
    const effects = popup.getByRole('combobox', { name: '效果深度' });
    await expect(muted).toBeChecked();

    // 菜单里改 → 小窗跟着变
    await ext.menu(p, ['设置', '静音']);
    await ext.menu(p, ['设置', '活跃度', '活跃']);
    await ext.menu(p, ['设置', '效果深度', '仅覆盖层']);
    expect((await ext.tabStatus(p)).page).toMatchObject({ muted: false, domEffects: 'overlay-only' });
    await expect(muted).not.toBeChecked();
    await expect(freq).toHaveValue('lively');
    await expect(effects).toHaveValue('overlay-only');

    // 小窗里再改 → 真的改得动，菜单里勾的也跟着变
    await popup.bringToFront();
    await muted.check();
    await freq.selectOption('rare');
    await effects.selectOption('full');
    await until(() => ext.tabStatus(p), (s) => s.page?.muted === true && s.page.domEffects === 'full', 10_000, 'popup wins');
    await ext.menu(p, ['设置']);
    expect((await ext.stage(p)).menu.find((i) => i.text === '静音')?.checked).toBe(true);
    await p.mouse.click(5, 500);
    await ext.menu(p, ['设置', '活跃度']);
    expect((await ext.stage(p)).menu.filter((i) => i.checked && ['关闭', '偶尔', '正常', '活跃'].includes(i.text)).map((i) => i.text)).toEqual(['偶尔']);
  });

  test('小窗里选上牧羊犬：它的模型这时才取，取来就露面；它的菜单里没有“技能”', async ({ ext }) => {
    const p = await ext.context.newPage();
    const models: string[] = [];
    p.on('request', (r) => {
      if (r.url().endsWith('/runtime/sheepdog.js')) models.push(r.url());
    });
    await p.goto(`${SITE_A}/page.html`);
    await until(() => ext.tabStatus(p), (s) => s.page?.state === 'running', 30_000, 'running');
    expect(models).toEqual([]);

    const popup = await ext.popup(p);
    await popup.getByRole('checkbox', { name: '牧羊犬' }).check();
    await popup.getByRole('checkbox', { name: '书签精灵' }).uncheck();
    await p.bringToFront();
    await until(() => ext.tabStatus(p), (s) => s.page?.slots.length === 1 && s.page.slots[0]?.petId.includes('sheepdog') === true && s.page.state === 'running', 30_000, 'sheepdog');
    await until(() => ext.stage(p), (s) => s.pets.length === 1 && (s.pets[0]?.opacity ?? 0) > 0.9, 30_000, 'on screen');
    // 动态地址会转到扩展自己的地址，取一次记两条
    expect(new Set(models.map((u) => new URL(u).pathname))).toEqual(new Set(['/runtime/sheepdog.js']));
    await ext.menu(p, []);
    const items = (await ext.stage(p)).menu.map((i) => i.text);
    expect(items).toContain('摸摸');
    expect(items).not.toContain('技能');
  });

  test('宠物藏着时小窗照实说，还能把它叫出来：单屏的应用页、菜单里的“暂时隐藏”、一只都没选', async ({ ext }) => {
    const app = await ext.context.newPage();
    await app.goto(`${SITE_A}/app.html`);
    const popup = await ext.popup(app);
    await app.bringToFront();
    const status = popup.getByTestId('status');
    await expect(status).toHaveText('宠物先藏起来了', { timeout: 30_000 });
    expect((await ext.stage(app)).pets.map((x) => x.opacity)).toEqual([0]);
    await popup.getByRole('button', { name: '让它在这个网站出来' }).click();
    await until(() => ext.stage(app), (s) => s.pets.length === 1 && s.pets[0]?.opacity === 1, 15_000, 'pet out on the app page');
    // 过了认定应用页的那两秒也不再藏；这一页没什么能站的地方，它进不进得来都照实说
    await app.waitForTimeout(3000);
    expect((await ext.stage(app)).pets.map((x) => x.opacity)).toEqual([1]);
    await expect(async () => {
      const pet = (await ext.stage(app)).pets[0];
      const inside = pet !== undefined && pet.y < 800 && pet.x > 0 && pet.x < 1280;
      await expect(status).toHaveText(inside ? '宠物正在这一页' : '宠物还在画面外面', { timeout: 100 });
    }).toPass({ timeout: 15_000 });
    await expect(popup.locator('.primary')).toHaveCount(0);

    await ext.menu(app, ['暂时隐藏']);
    await expect(status).toHaveText('你把宠物藏起来了');
    expect((await ext.stage(app)).pets[0]?.w).toBe(0);
    // 藏着的时候多选一只：都还藏着，等人来叫
    await popup.getByRole('checkbox', { name: '像素变色龙' }).check();
    await until(() => ext.tabStatus(app), (s) => s.page?.slots.length === 2, 15_000, 'second pet loaded');
    await expect(status).toHaveText('你把宠物藏起来了');
    expect((await ext.stage(app)).pets.map((x) => x.w)).toEqual([0, 0]);
    // 键盘：按完按钮它就收起来了，焦点回到最上面那句话；多按一下空格，也不会拨到下面的开关
    await popup.bringToFront();
    const site = popup.getByRole('switch', { name: '允许宠物来这个网站' });
    await popup.getByRole('button', { name: '让它出来' }).press('Space');
    await expect(popup.locator('.primary')).toHaveCount(0);
    await expect(status).toBeFocused();
    await popup.keyboard.press('Space');
    await until(() => ext.stage(app), (s) => s.pets.length === 2 && s.pets.every((x) => x.w > 0), 5000, 'both out');
    await popup.getByRole('checkbox', { name: '像素变色龙' }).uncheck();

    // 鼠标连点：按钮一收起来，本站开关就挪到它的位置，后面几下不能点到开关上；停一会儿再点才算
    const page = await ext.context.newPage();
    await page.goto(`${SITE_B}/page.html`);
    await until(() => ext.tabStatus(page), (s) => s.page?.state === 'running', 30_000, 'running');
    await ext.menu(page, ['暂时隐藏']);
    const here = await ext.popup(page);
    const box = await here.getByRole('button', { name: '让它出来' }).boundingBox();
    if (!box) throw new Error('no button');
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    for (const pause of [120, 300, 600]) {
      await here.mouse.click(x, y);
      await here.waitForTimeout(pause);
    }
    await expect(here.getByTestId('status')).toHaveText('宠物正在这一页');
    await expect(here.getByRole('switch', { name: '允许宠物来这个网站' })).toBeChecked();
    await here.waitForTimeout(1100);
    await here.mouse.click(x, y);
    await expect(here.getByTestId('status')).toHaveText('你在这个网站关掉了宠物');
    await expect(site).toBeChecked();

    await popup.getByRole('checkbox', { name: '书签精灵' }).uncheck();
    await expect(status).toHaveText('还没选宠物');
    await expect(popup.locator('.primary')).toHaveCount(0);
  });

  test('进不去的网页：叫过一次就照实说，不再给按钮；露在外面的只有选宠物、一个按钮和去哪儿', async ({ ext }) => {
    const blocked = await ext.context.newPage();
    await blocked.goto('chrome://version/');
    const popup = await ext.popup(blocked);
    await expect(popup.getByTestId('status')).toHaveText('宠物还没来这一页');
    await expect(popup.getByRole('button')).toHaveText(['叫它到这一页']);
    await expect(popup.getByRole('switch')).toHaveCount(1); // 在所有网站出现
    await expect(popup.getByRole('checkbox')).toHaveCount(OFFICIAL_PET_NAMES.length);
    await popup.getByRole('button', { name: '叫它到这一页' }).click();
    await expect(popup.getByTestId('status')).toHaveText('宠物进不了这一页');
    await expect(popup.getByRole('button')).toHaveCount(0);
    // Chromium 的小窗最多 600 高：在这样的网页上，展开“更多设置”也不用滚
    await popup.getByText('更多设置').click();
    expect(await popup.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(600);
  });
});

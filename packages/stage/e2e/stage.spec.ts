import { expect, test } from '@playwright/test';
import { hostEvents, logTypes, openFixture } from './harness.js';

/** 宠物方块中心（夹具初始位置 80,260，60×60） */
const PET = { x: 110, y: 290 };

test.describe('零侵入穿透（蓝图 3.3）', () => {
  test('空白处点击、选字、滚动 100% 到达宿主', async ({ page }) => {
    await openFixture(page);
    await page.click('#btn');
    expect(await hostEvents(page)).toEqual(expect.arrayContaining(['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']));
    const box = await page.locator('#text').boundingBox();
    if (!box) throw new Error('no text box');
    await page.mouse.move(box.x + 2, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 8, { steps: 8 });
    await page.mouse.up();
    expect(await page.evaluate(() => String(document.getSelection()).length)).toBeGreaterThan(5);
    await page.mouse.move(700, 600);
    await page.mouse.wheel(0, 400);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    expect(await logTypes(page)).not.toContain('grabStart');
  });

  test('按在宠物上的序列：宿主零事件，产出 tap', async ({ page }) => {
    await openFixture(page);
    await page.mouse.click(PET.x, PET.y);
    await expect.poll(() => logTypes(page)).toContain('tap');
    expect(await hostEvents(page)).toEqual([]);
  });

  test('右键宠物呼出菜单，原生菜单与宿主 contextmenu 都被吞掉', async ({ page }) => {
    await openFixture(page);
    await page.mouse.click(PET.x, PET.y, { button: 'right' });
    await expect.poll(() => logTypes(page)).toContain('menu');
    expect(await hostEvents(page)).not.toContain('contextmenu');
  });

  test('拖拽横穿跨域 iframe，松手即放开', async ({ page }) => {
    await openFixture(page);
    await page.mouse.move(PET.x, PET.y);
    await page.mouse.down();
    // 穿过 iframe（300..620, 220..420）中部
    await page.mouse.move(450, 320, { steps: 25 });
    await page.mouse.up();
    await expect.poll(() => logTypes(page)).toContain('throwRelease');
    const pet = await page.evaluate(() => ({ ...window.__pawge.pet }));
    expect(pet.x).toBeGreaterThan(300);
    // 松手后宠物不再跟手，舞台复位为完全穿透
    await page.mouse.move(800, 500, { steps: 5 });
    const after = await page.evaluate(() => ({ ...window.__pawge.pet }));
    expect(after).toEqual(pet);
    const capturing = await page.evaluate(() => window.__pawge.stage instanceof Object && document.querySelector('pawge-stage-host')?.shadowRoot?.querySelector('.pawge-viewport')?.hasAttribute('data-capturing'));
    expect(capturing).toBe(false);
    expect(await hostEvents(page)).not.toContain('click');
  });
});

test.describe('触屏仲裁（蓝图 3.3）', () => {
  test.use({ hasTouch: true });

  test('在宠物上拖动不滚页，在空白处正常滚动', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '多点触控拖动需要 CDP Input.dispatchTouchEvent，仅 Chromium 提供');
    await openFixture(page);
    const cdp = await page.context().newCDPSession(page);
    const swipe = async (x: number, y0: number, y1: number): Promise<void> => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
      for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / 10 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await swipe(PET.x, PET.y, PET.y - 150);
    await expect.poll(() => logTypes(page)).toContain('grabStart');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await swipe(800, 600, 200);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
  });

  test('选目标时点中底下是链接的框：选中它，链接不被点开；滚动时框跟着内容走', async ({ page }) => {
    await openFixture(page);
    await page.evaluate(() => {
      const a = document.createElement('a');
      a.id = 'link';
      a.href = '#gone';
      a.textContent = 'A link to pick';
      a.style.cssText = 'position:absolute;left:300px;top:500px;width:160px;height:40px';
      document.body.append(a);
      Object.assign(window, { picked: undefined });
      void window.__pawge.stage.pickTarget([{ id: 'link' as never, rect: { x: 300, y: 500, width: 160, height: 40 }, ok: true }], { timeoutMs: 20_000, signal: new AbortController().signal }).then((id) => Object.assign(window, { picked: id }));
      window.scrollTo(0, 200);
    });
    const box = page.locator('.pawge-target');
    await expect.poll(async () => (await box.boundingBox())?.y).toBe(300);
    await page.touchscreen.tap(380, 320);
    await expect.poll(() => page.evaluate(() => (window as unknown as { picked?: string }).picked)).toBe('link');
    // 补发的 click 晚一点才来
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => location.hash)).toBe('');
  });

  test('选目标的提示不盖着能选的框：下方有框就挪到上方，上下都有就还在下方', async ({ page }) => {
    await openFixture(page);
    const tipTop = (frames: ReadonlyArray<{ readonly y: number; readonly height: number }>): Promise<number> =>
      page.evaluate(async (list) => {
        const ac = new AbortController();
        const done = window.__pawge.stage.pickTarget(list.map((f, i) => ({ id: `t${String(i)}` as never, rect: { x: 0, width: window.innerWidth, ...f }, ok: true as const })), { timeoutMs: 20_000, signal: ac.signal, hint: 'Pick a spot' });
        const host = document.querySelector('pawge-stage-host');
        const top = host?.shadowRoot?.querySelector('.pawge-pick-hint')?.getBoundingClientRect().top ?? -1;
        ac.abort();
        await done;
        return top;
      }, frames);
    const height = await page.evaluate(() => window.innerHeight);
    const usual = await tipTop([{ y: 200, height: 60 }]);
    expect(usual).toBeGreaterThan(height / 2);
    expect(await tipTop([{ y: height - 160, height: 150 }])).toBeLessThan(100);
    expect(await tipTop([{ y: 0, height }])).toBe(usual);
  });

  test('选目标的提示用上整屏的宽：中文一行，英文手机上最多两行、大屏一行，不出窗口；宠物站在下方就让开它', async ({ page }) => {
    const words = { zh: '点一下想让它演的地方，点空白处取消', en: 'Pick a spot for it to perform on, or press a blank place to cancel' };
    for (const [width, lines] of [[360, 2], [390, 2], [768, 1], [1280, 1]] as const) {
      await page.setViewportSize({ width, height: 700 });
      await openFixture(page);
      const tip = (hint: string, avoid: ReadonlyArray<{ readonly x: number; readonly y: number; readonly width: number; readonly height: number }>): Promise<{ x: number; y: number; width: number; height: number; lines: number }> =>
        page.evaluate(async ([text, clear]) => {
          const ac = new AbortController();
          const done = window.__pawge.stage.pickTarget([{ id: 't' as never, rect: { x: 0, y: 200, width: 100, height: 40 }, ok: true as const }], { timeoutMs: 20_000, signal: ac.signal, hint: text, avoid: clear });
          const el = document.querySelector('pawge-stage-host')?.shadowRoot?.querySelector('.pawge-pick-hint');
          if (!el) throw new Error('no hint');
          const r = el.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(el);
          const rows = new Set([...range.getClientRects()].map((q) => Math.round(q.y))).size;
          ac.abort();
          await done;
          return { x: r.x, y: r.y, width: r.width, height: r.height, lines: rows };
        }, [hint, avoid] as const);
      const zh = await tip(words.zh, []);
      const en = await tip(words.en, []);
      expect(zh.lines, `zh ${String(width)}`).toBe(1);
      expect(en.lines, `en ${String(width)}`).toBeLessThanOrEqual(lines);
      for (const r of [zh, en]) {
        expect(r.x).toBeGreaterThanOrEqual(16);
        expect(r.x + r.width).toBeLessThanOrEqual(width - 16);
      }
      expect(en.y).toBeGreaterThan(350);
      const pet = { x: width / 2 - 30, y: 620, width: 60, height: 80 };
      expect((await tip(words.en, [pet])).y).toBeLessThan(100);
      // 上下两头都站着：往里挪，两只都不盖
      const other = { ...pet, y: 0 };
      const between = await tip(words.en, [pet, other]);
      expect(between.y + between.height).toBeLessThanOrEqual(pet.y);
      expect(between.y).toBeGreaterThanOrEqual(other.y + other.height);
    }
  });

  test('长按宠物打开的菜单带着“手指按着”，放在它旁边，整份在窗口里；换到原地的子菜单也不盖住它', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '长按需要 CDP Input.dispatchTouchEvent，仅 Chromium 提供');
    await page.setViewportSize({ width: 390, height: 700 });
    await openFixture(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: PET.x, y: PET.y }] });
    await expect.poll(() => page.evaluate(() => window.__pawge.log.find((e) => e.type === 'menu')?.['held'])).toBe(true);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.evaluate(({ x, y }) => {
      const { stage, pet } = window.__pawge;
      const item = (id: string): { id: string; label: string; onSelect: () => void } => ({ id, label: id, onSelect: () => undefined });
      stage.openMenu(x, y, [...['a', 'b', 'c', 'd'].map(item), { id: 'more', label: 'more', children: ['e', 'f', 'g', 'h', 'i', 'j', 'k'].map(item) }], { theme: 'light', via: 'pointer', keepOff: { x: pet.x, y: pet.y, width: pet.w, height: pet.h } });
    }, PET);
    const menu = page.locator('.pawge-menu:not([hidden])');
    const clear = async (): Promise<void> => {
      const r = await menu.boundingBox();
      if (!r) throw new Error('no menu');
      expect(r.x < 140 && r.x + r.width > 80 && r.y < 320 && r.y + r.height > 260, JSON.stringify(r)).toBe(false);
      expect(r.x >= 0 && r.y >= 0 && r.x + r.width <= 390 && r.y + r.height <= 700, JSON.stringify(r)).toBe(true);
    };
    await clear();
    await page.locator('.pawge-menuitem', { hasText: 'more' }).tap();
    await expect(page.locator('.pawge-menuitem', { hasText: 'k' })).toBeVisible();
    await clear();
  });
});

test.describe('画布、帧率与 CSP（蓝图 3.1、3.4、11.4）', () => {
  test('dpr 切换后画布物理像素按新 dpr 重配', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'deviceScaleFactor 的运行时切换需要 CDP');
    await openFixture(page);
    const before = await page.evaluate(() => window.__pawge.bodyCanvas());
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 2, mobile: false });
    await expect.poll(() => page.evaluate(() => window.__pawge.log.some((e) => e.type === 'viewport' && e['dpr'] === 2))).toBe(true);
    await expect.poll(async () => (await page.evaluate(() => window.__pawge.bodyCanvas()))?.width).toBe((before?.width ?? 0) * 2);
  });

  test('网页给根元素设了缩放（html { zoom }），中途又改：舞台照样铺满窗口，画在哪儿就在哪儿，不跟着再缩一次', async ({ page }) => {
    await openFixture(page);
    const at = (): Promise<number[]> =>
      page.evaluate(() => {
        const layer = document.querySelector('pawge-stage-host')?.shadowRoot?.querySelector('.pawge-viewport');
        if (!layer) throw new Error('no stage');
        const dot = document.createElement('div');
        dot.style.cssText = 'position:absolute;left:300px;top:200px;width:50px;height:40px';
        layer.append(dot);
        const all = [layer, dot].flatMap((el) => {
          const r = el.getBoundingClientRect();
          return [r.x, r.y, r.width, r.height].map((v) => Math.round(v));
        });
        dot.remove();
        return all;
      });
    const right = await at();
    expect(right.slice(4)).toEqual([300, 200, 50, 40]);
    for (const zoom of ['0.8', '1.25', '1']) {
      await page.evaluate((z) => {
        document.documentElement.style.setProperty('zoom', z);
      }, zoom);
      await expect.poll(at, { message: `zoom ${zoom}` }).toEqual(right);
    }
    await page.evaluate(() => {
      document.documentElement.style.setProperty('zoom', '0.8');
    });
    await expect.poll(at).toEqual(right);
    // 按在画出来的宠物身上还是按得中
    await page.mouse.click(PET.x, PET.y);
    await expect.poll(() => logTypes(page)).toContain('tap');
  });

  test('setVisible(false) 后零 rAF，恢复后继续', async ({ page }) => {
    await openFixture(page);
    await page.evaluate(() => {
      window.__pawge.stage.setVisible(false);
    });
    await page.waitForTimeout(100);
    const n0 = await page.evaluate(() => window.__pawge.rafCalls);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.__pawge.rafCalls)).toBe(n0);
    await page.evaluate(() => {
      window.__pawge.stage.setVisible(true);
    });
    await expect.poll(() => page.evaluate(() => window.__pawge.rafCalls)).toBeGreaterThan(n0 + 3);
  });

  test('严格 CSP + Trusted Types 下挂载、交互零违规', async ({ page }) => {
    const { violations } = await openFixture(page, { csp: true });
    await page.mouse.click(PET.x, PET.y, { button: 'right' });
    await expect.poll(() => logTypes(page)).toContain('menu');
    await page.evaluate(() => {
      window.__pawge.stage.openMenu(200, 200, [{ id: 'a', label: 'A', onSelect: () => undefined }], { theme: 'dark', via: 'pointer' });
      window.__pawge.stage.showBubble({ slotId: 'slot-0', anchorX: 110, anchorY: 250, text: 'hi', theme: 'light', durationMs: 1000 }, []);
    });
    await page.mouse.move(PET.x, PET.y);
    await page.mouse.down();
    await page.mouse.move(PET.x + 100, PET.y, { steps: 5 });
    await page.mouse.up();
    expect(await violations()).toEqual([]);
    const sheetMode = await page.evaluate(() => (document.querySelector('pawge-stage-host')?.shadowRoot?.adoptedStyleSheets.length ?? 0) > 0);
    expect(sheetMode).toBe(true);
  });

  test('键盘：快捷键只在焦点不在可编辑区时触发', async ({ page }) => {
    await openFixture(page);
    await page.keyboard.press('Alt+Shift+KeyP');
    await expect.poll(() => logTypes(page)).toContain('hotkey');
  });

  test('从右往左写的网页：中文、英文的气泡句号照样在句末（气泡不跟着网页的方向）', async ({ page }) => {
    await openFixture(page);
    const dirs = await page.evaluate(() => {
      document.documentElement.dir = 'rtl';
      const show = (text: string): string => {
        window.__pawge.stage.showBubble({ slotId: 'slot-0', anchorX: 300, anchorY: 250, text, theme: 'light', durationMs: 0 }, []);
        const host = document.querySelector('pawge-stage-host');
        const el = [...(host?.shadowRoot?.querySelectorAll('.pawge-bubble') ?? [])].at(-1);
        return el ? getComputedStyle(el).direction : 'none';
      };
      return [show('Hello there.'), show('记住这一页。'), show('مرحبا.')];
    });
    expect(dirs).toEqual(['ltr', 'ltr', 'rtl']);
  });
});

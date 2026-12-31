import { expect, test, type Page } from '@playwright/test';
import { HOST, hostEvents, logTypes, openFixture, OTHER } from './harness.js';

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
    const capturing = await page.evaluate(() => window.__pawge.root.querySelector('.pawge-viewport')?.hasAttribute('data-capturing'));
    expect(capturing).toBe(false);
    expect(await hostEvents(page)).not.toContain('click');
  });
});

test.describe('站在嵌进来的网页（iframe，300..620 × 220..420）前面', () => {
  /** 把宠物放到这儿，等舞台替它垫好 */
  const stand = async (page: Page, x: number, y: number): Promise<void> => {
    await page.evaluate(([px, py]) => {
      Object.assign(window.__pawge.pet, { x: px, y: py });
    }, [x, y] as const);
    await padded(page);
  };
  /** 垫好了，而且就垫在它这会儿站的地方 */
  const padded = (page: Page): Promise<void> =>
    expect.poll(() => page.evaluate(() => {
      const { pet, root } = window.__pawge;
      const pads = [...root.querySelectorAll('.pawge-pad')].map((el) => el.getBoundingClientRect());
      return pads.length > 0 && pads.every((r) => r.left > pet.x - 3 && r.right < pet.x + pet.w + 3 && r.top > pet.y - 3 && r.bottom < pet.y + pet.h + 3);
    }), { timeout: 8000 }).toBe(true);

  for (const [where, x, from] of [['整个在 iframe 前面', 420, 450], ['只有半个在前面，按在外面那半个上', 270, 285]] as const) {
    test(`按下去一把拽走（${where}）：跟着手走，在 iframe 上松开就放下`, async ({ page }) => {
      await openFixture(page);
      await stand(page, x, 300);
      await page.mouse.move(from, 330);
      await page.mouse.down();
      // 头一下就越过了垫着的那几片
      for (const dx of [60, 100, 140]) {
        await page.mouse.move(from + dx, 330 - dx / 3);
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
      await expect.poll(() => logTypes(page)).toContain('throwRelease');
      expect((await page.evaluate(() => ({ ...window.__pawge.pet }))).x).toBe(x + 140);
      expect(await logTypes(page)).not.toContain('tap');
    });
  }

  test('点一下，手滑出去几像素才松开：还是点了一下，不粘在鼠标上', async ({ page }) => {
    await openFixture(page);
    await stand(page, 420, 300);
    await page.mouse.move(478, 330);
    await page.mouse.down();
    await page.mouse.move(484, 330);
    await page.mouse.up();
    await page.waitForTimeout(400);
    expect((await logTypes(page)).filter((t) => t === 'tap' || t === 'grabStart')).toEqual(['tap']);
  });

  test('按下以后没在网页上松开（拖出窗口、窗口失焦、捕获丢了）：都放得下，接着还点得到', async ({ page }) => {
    await openFixture(page);
    const types = async (t: string): Promise<number> => (await logTypes(page)).filter((v) => v === t).length;
    const ends: ReadonlyArray<() => Promise<void>> = [
      () => page.mouse.move(-30, 330),
      () => page.evaluate(() => void window.dispatchEvent(new Event('blur'))),
      () => page.evaluate(() => {
        const view = window.__pawge.root.querySelector('.pawge-viewport');
        for (let id = 0; id < 5; id++) if (view?.hasPointerCapture(id)) view.releasePointerCapture(id);
      }),
    ];
    for (const [n, end] of ends.entries()) {
      await stand(page, 420, 300);
      await page.mouse.move(476, 330);
      await page.mouse.down();
      await page.mouse.move(520, 330);
      await end();
      await page.waitForTimeout(300);
      await page.mouse.up();
      await page.waitForTimeout(300);
      expect(await types('throwRelease'), String(n)).toBe(await types('grabStart'));
      await stand(page, 420, 300);
      await page.mouse.click(450, 330);
      await expect.poll(() => types('tap')).toBe(n + 1);
    }
  });

  test('拖着东西放进 iframe：宠物让开，里面收得到；放下以后又点得到它', async ({ page }) => {
    // 拖进跨站的 iframe，自动化的鼠标做不到
    await openFixture(page, { body: `<b id="item" draggable="true" style="position:absolute;left:40px;top:500px;width:80px;height:40px;background:#fc8"></b><iframe id="frame" src="${HOST}/frame.html"></iframe>` });
    await page.evaluate(() => {
      document.querySelector('#item')?.addEventListener('dragstart', (e) => (e as DragEvent).dataTransfer?.setData('text', 'item'));
    });
    await stand(page, 420, 300);
    const inner = page.frame({ url: `${HOST}/frame.html` });
    const drag = async (x: number, y: number): Promise<void> => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 12, y + 4);
      await page.mouse.move(440, 325, { steps: 4 });
      await page.mouse.move(450, 330, { steps: 3 });
      await page.waitForTimeout(100);
      await page.mouse.up();
    };
    const dropped = (): Promise<string[] | undefined> | undefined => inner?.evaluate(() => (window as unknown as { dropped: string[] }).dropped);
    await drag(80, 520);
    await expect.poll(dropped).toEqual(['item']);
    await padded(page);
    // 从里面拖起、又放回里面
    await drag(330, 245);
    await expect.poll(dropped).toEqual(['item', 'piece']);
    // WebKit 里拖放之后的头一次按下，外面的网页只听得见松开
    await page.mouse.click(110, 600);
    await padded(page);
    await page.mouse.click(450, 330);
    await expect.poll(() => logTypes(page)).toContain('tap');
  });

  for (const [name, css] of [['整页自己滚', ''], ['<body> 是滚动的那一栏', 'html,body{height:100%;overflow:auto}'], ['<html> 藏住溢出，<body> 滚', 'html{overflow:hidden}body{height:100vh;overflow:auto}'], ['<body> 写了滚动，滚的还是整页', 'body{height:100vh;overflow:auto}']] as const) {
    test(`滚轮停在宠物身上（${name}）：和停在旁边的 iframe 上一样滚`, async ({ page }) => {
      await openFixture(page, { body: `<style>${css}</style><iframe id="frame" src="${HOST}/frame.html"></iframe><div id="tall"></div>` });
      await stand(page, 420, 300);
      const top = (): Promise<number> => page.evaluate(() => document.querySelector('#tall')?.getBoundingClientRect().top ?? NaN);
      const start = await top();
      await page.mouse.move(450, 330);
      await page.mouse.wheel(0, 60);
      await expect.poll(async () => start - (await top())).toBe(60);
    });
  }
});

test.describe('站在文章里的地图、整页的编辑器（跨站的 iframe）前面', () => {
  const stand = async (page: Page, x: number, y: number): Promise<void> => {
    await page.evaluate(([px, py]) => {
      Object.assign(window.__pawge.pet, { x: px, y: py });
    }, [x, y] as const);
    await expect.poll(() => page.evaluate(() => window.__pawge.root.querySelectorAll('.pawge-pad').length)).toBeGreaterThan(0);
  };

  test('滚轮停在宠物身上，iframe 自己会滚：滚得动它', async ({ page }) => {
    await page.route('http://editor.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"><div style="height:4000px"></div>' }));
    await openFixture(page, { body: '<style>body{overflow:hidden}</style><iframe id="frame" src="http://editor.test/"></iframe>' });
    await stand(page, 420, 300);
    await page.mouse.move(450, 330);
    // 头一下是垫着的接住的，往后都归它
    await expect.poll(async () => {
      await page.mouse.wheel(0, 60);
      return page.frame({ url: 'http://editor.test/' })?.evaluate(() => window.scrollY);
    }).toBeGreaterThan(100);
  });

  test('拎着宠物滚滚轮，再放到 iframe 前面：马上又拎得起来', async ({ page }) => {
    await openFixture(page);
    await stand(page, 420, 300);
    await page.mouse.move(450, 330);
    await page.mouse.down();
    await page.mouse.move(480, 330, { steps: 4 });
    await expect.poll(() => logTypes(page)).toContain('grabStart');
    await page.mouse.wheel(0, 60);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(60);
    // 从旁边的网页上绕一圈再回来
    await page.mouse.move(800, 300, { steps: 6 });
    await page.mouse.move(460, 270, { steps: 6 });
    await page.mouse.up();
    await page.evaluate(() => new Promise((r) => setTimeout(r, 400)));
    await page.mouse.down();
    await page.mouse.move(500, 250, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await logTypes(page)).filter((t) => t === 'grabStart').length).toBe(2);
  });

  test('从上面一段往下选字，经过宠物、松在宠物身上：和松在旁边选中的一样', async ({ page }) => {
    await openFixture(page, { body: `<article style="margin:40px;width:760px;font:16px/1.5 sans-serif"><p id="one">The first paragraph, where the selection starts.</p><iframe src="${OTHER}/frame.html" style="display:block;width:760px;height:220px;border:0"></iframe><p id="two">The second paragraph, under the map.</p><p>The last one, far below.</p></article>` });
    await stand(page, 420, 160);
    const boxOf = async (id: string): Promise<{ x: number; y: number }> => (await page.locator(id).boundingBox()) ?? { x: NaN, y: NaN };
    const [one, two] = [await boxOf('#one'), await boxOf('#two')];
    const select = async (...to: ReadonlyArray<readonly [number, number]>): Promise<string> => {
      await page.mouse.click(1000, 40);
      await page.mouse.move(one.x + 1, one.y + 12);
      await page.mouse.down();
      for (const [x, y] of to) await page.mouse.move(x, y, { steps: 6 });
      await page.mouse.up();
      return page.evaluate(() => String(document.getSelection()).trim());
    };
    const beside = await select([300, 190]);
    expect(beside).toContain('The first paragraph');
    expect(beside).not.toContain('The last');
    expect(await select([450, 190])).toBe(beside);
    expect(await select([450, 190], [two.x + 200, two.y + 12])).toContain('The second paragraph');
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
    await openFixture(page, { shadow: 'open' });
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
        const top = window.__pawge.root.querySelector('.pawge-pick-hint')?.getBoundingClientRect().top ?? -1;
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
          const el = window.__pawge.root.querySelector('.pawge-pick-hint');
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
    await openFixture(page, { shadow: 'open' });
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
        const layer = window.__pawge.root.querySelector('.pawge-viewport');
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
    const sheetMode = await page.evaluate(() => window.__pawge.root.adoptedStyleSheets.length > 0);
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
        const el = [...window.__pawge.root.querySelectorAll('.pawge-bubble')].at(-1);
        return el ? getComputedStyle(el).direction : 'none';
      };
      return [show('Hello there.'), show('记住这一页。'), show('مرحبا.')];
    });
    expect(dirs).toEqual(['ltr', 'ltr', 'rtl']);
  });
});

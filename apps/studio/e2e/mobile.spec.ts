import { expect, test, type CDPSession, type Page } from '@playwright/test';

/**
 * 移动设备回归（蓝图 11.5 “移动端一等公民”，实施计划 P5.5）：只在 mobile-chrome（Pixel 7 / Chromium）
 * 与 mobile-safari（iPhone 15 / WebKit）两个项目里跑。触屏点按、静按弹菜单、拖拽拎起，以及双指缩放下
 * 菜单反向缩放、命中与宠物对齐。
 *
 * 触屏输入：Chromium 经 CDP `Input.dispatchTouchEvent` 发真实（isTrusted）的触摸；WebKit 的 Playwright
 * 只有 `touchscreen.tap`，按住与拖动改为派发 `pointerType: 'touch'` 的合成指针事件（舞台只看指针事件）；
 * 放大后的静按两引擎都用合成指针事件。
 * 双指缩放：Chromium 经 CDP `Emulation.setPageScaleFactor` 真缩放可见区；WebKit 用 Studio 的 visualViewport 模拟。
 */

interface Point {
  x: number;
  y: number;
}

async function open(page: Page, query: string): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __hostErrors: string[] };
    w.__hostErrors = [];
    window.addEventListener('error', (e) => w.__hostErrors.push(`error:${e.message}`));
    window.addEventListener('unhandledrejection', (e) => w.__hostErrors.push(`rejection:${String(e.reason)}`));
  });
  await page.goto(`/${query}`);
  await page.waitForFunction(() => window.__pawgeStudio !== undefined);
  await page.evaluate(() => window.__pawgeStudio?.ready);
}

const hostErrors = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __hostErrors: string[] }).__hostErrors);

/** 宠物躯体中心（布局视口坐标） */
async function petCenter(page: Page): Promise<Point | null> {
  return page.evaluate(() => {
    const pet = [...(window.__pawgeStudio?.pets.values() ?? [])][0];
    const b = pet?.getBounds?.() ?? null;
    return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
  });
}

const petStance = (page: Page): Promise<string | null> =>
  page.evaluate(() => [...(window.__pawgeStudio?.pets.values() ?? [])][0]?.getInspectState?.().stance ?? null);

/** 等宠物站稳在平台上（落地后才好按中它） */
async function grounded(page: Page): Promise<void> {
  await expect.poll(() => petStance(page), { timeout: 15_000 }).toBe('grounded');
}

/** 一根手指：按下、（可选）移动、按住若干毫秒、抬起 */
class Finger {
  readonly #page: Page;
  readonly #cdp: CDPSession | null;
  #id = 40;

  private constructor(page: Page, cdp: CDPSession | null) {
    this.#page = page;
    this.#cdp = cdp;
  }

  static async for(page: Page, browserName: string): Promise<Finger> {
    return new Finger(page, browserName === 'chromium' ? await page.context().newCDPSession(page) : null);
  }

  /** 只派发合成指针事件的手指（坐标即 clientX / clientY） */
  static synthetic(page: Page): Finger {
    return new Finger(page, null);
  }

  async down(p: Point): Promise<void> {
    this.#id++;
    if (this.#cdp) await this.#cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: this.#id }] });
    else await this.#synthetic('pointerdown', p);
  }

  async move(p: Point): Promise<void> {
    if (this.#cdp) await this.#cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y, id: this.#id }] });
    else await this.#synthetic('pointermove', p);
  }

  async up(p: Point): Promise<void> {
    if (this.#cdp) await this.#cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await this.#synthetic('pointerup', p);
  }


  #synthetic(type: string, p: Point): Promise<void> {
    return this.#page.evaluate(
      ({ type, x, y, id }) => {
        const target = document.elementFromPoint(x, y) ?? document.documentElement;
        const init: PointerEventInit = { pointerId: id, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, composed: true, cancelable: true };
        target.dispatchEvent(new PointerEvent(type, init));
      },
      { type, x: p.x, y: p.y, id: this.#id },
    );
  }
}

const menuItems = (page: Page) => page.getByRole('menuitem');

/** 静按宠物直到菜单出现；宠物可能在走动，没按中就重试 */
async function longPressMenu(page: Page, finger: Finger): Promise<Point> {
  for (let attempt = 0; attempt < 5; attempt++) {
    await grounded(page);
    const c = await petCenter(page);
    if (!c) throw new Error('pet not on stage');
    const v = c;
    await finger.down(v);
    await page.waitForTimeout(700);
    await finger.up(v);
    try {
      await expect(menuItems(page).first()).toBeVisible({ timeout: 1000 });
      return v;
    } catch {
      await page.waitForTimeout(300);
    }
  }
  throw new Error('long-press never opened the menu');
}

test.describe('移动设备：触屏手势与双指缩放（蓝图 11.5）', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(!isMobile, '只在移动设备项目里跑');
  });

  test('挂载：零报错、单舞台，躯体画布远小于视口（不分配全视口画布）', async ({ page }) => {
    await open(page, '?kinds=bookmark');
    await grounded(page);
    const info = await page.evaluate(() => {
      const body = window.__pawgeStudio?.surfaces().find((s) => s.layer === 'body')?.rect ?? null;
      return { body, w: window.innerWidth, h: window.innerHeight, stages: document.querySelectorAll('pawge-stage-host').length };
    });
    expect(info.stages).toBe(1);
    expect(info.body).not.toBeNull();
    if (info.body) expect(info.body.width * info.body.height).toBeLessThan(info.w * info.h * 0.5);
    expect(await hostErrors(page)).toEqual([]);
  });

  test('触屏静按宠物弹出菜单，Escape 关闭；短按不弹菜单', async ({ page, browserName }) => {
    await open(page, '?kinds=bookmark');
    const finger = await Finger.for(page, browserName);
    await grounded(page);
    const c = (await petCenter(page)) ?? { x: 0, y: 0 };
    await finger.down(c);
    await page.waitForTimeout(120);
    await finger.up(c);
    await page.waitForTimeout(600);
    await expect(menuItems(page)).toHaveCount(0);
    await longPressMenu(page, finger);
    await page.keyboard.press('Escape');
    await expect(menuItems(page)).toHaveCount(0);
    expect(await hostErrors(page)).toEqual([]);
  });

  test('触屏拖动宠物：拎起、跟手，松手后落回平台', async ({ page, browserName }) => {
    await open(page, '?kinds=bookmark');
    const finger = await Finger.for(page, browserName);
    let lifted = false;
    for (let attempt = 0; attempt < 5 && !lifted; attempt++) {
      await grounded(page);
      const c = await petCenter(page);
      if (!c) throw new Error('pet not on stage');
      const v = c;
      await finger.down(v);
      for (let i = 1; i <= 6; i++) await finger.move({ x: v.x + i * 6, y: v.y - i * 10 });
      try {
        await expect.poll(() => petStance(page), { timeout: 800 }).toBe('dragged');
        lifted = true;
        const before = await petCenter(page);
        const target = { x: v.x + 36, y: v.y - 90 };
        await finger.move(target);
        await page.waitForTimeout(150);
        const after = await petCenter(page);
        // 跟手：宠物随手指上移
        if (before && after) expect(after.y).toBeLessThan(before.y);
        await finger.up(target);
      } catch {
        await finger.up(v);
        await page.waitForTimeout(300);
      }
    }
    expect(lifted).toBe(true);
    await expect.poll(() => petStance(page), { timeout: 8000 }).not.toBe('dragged');
    await grounded(page);
    expect(await hostErrors(page)).toEqual([]);
  });

  test('双指放大后：菜单按 1 / 缩放倍率反向缩放、视觉尺寸不变，静按命中仍对准宠物', async ({ page, browserName }) => {
    await open(page, '?kinds=bookmark');
    const finger = await Finger.for(page, browserName);
    // 先量一次未缩放时菜单项的视觉高度
    await longPressMenu(page, finger);
    const visualHeight = (): Promise<number> =>
      menuItems(page)
        .first()
        .evaluate((el) => {
          // 屏幕上的尺寸 = 布局尺寸 × 缩放倍率。真缩放（Chromium 页面缩放）与 Studio 的模拟缩放都一样：
          // 菜单按 1 / 倍率缩小布局，再被（真的或假定的）放大还原，视觉尺寸应与未缩放时一致
          return el.getBoundingClientRect().height * (window.visualViewport?.scale ?? 1);
        });
    const plain = await visualHeight();
    await page.keyboard.press('Escape');

    if (browserName === 'chromium') {
      // 真的放大可见区（与双指缩放同一条页面缩放通路；无头模式下合成的捏合手势不生效）
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
    } else {
      // 受控 range 输入：直接改 value 再派发事件会被 React 的值跟踪吞掉，用 Playwright 的 fill（与 bench.spec 一致）；
      // 手机上面板默认收起、“模拟”一段也默认收起，先都展开
      const panel = page.locator('.studio-panel .sp-head button.icon');
      if ((await panel.getAttribute('aria-expanded')) !== 'true') await panel.click();
      const fold = page.locator('.studio-panel button.sp-fold', { hasText: '模拟' });
      if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.click();
      await page.locator('#studio-pinch').fill('2');
    }
    await expect.poll(() => page.evaluate(() => window.__pawgeStudio?.stage()?.viewport.pinchScale ?? 1), { timeout: 5000 }).toBeGreaterThan(1.5);

    // 宠物要在可见区里才按得到：把它放到可见区中央的平台上方（与真机上用户放大后再找宠物等价）
    await page.evaluate(() => {
      const vp = window.__pawgeStudio?.stage()?.viewport;
      const pet = [...(window.__pawgeStudio?.pets.values() ?? [])][0];
      if (vp && pet) pet.dropAt(vp.visible.x + vp.visible.width / 2, vp.visible.y + vp.visible.height * 0.3);
    });
    // 放大后用合成指针事件按（clientX / clientY 即布局坐标）：要验的是舞台在缩放下的命中与浮层对齐，
    // 而不是 CDP 触摸坐标在页面缩放下的换算
    await longPressMenu(page, Finger.synthetic(page));
    const zoomed = await visualHeight();
    expect(Math.abs(zoomed - plain) / plain, `菜单项视觉高度：未缩放 ${plain.toFixed(1)}，放大后 ${zoomed.toFixed(1)}`).toBeLessThan(0.15);
    await page.keyboard.press('Escape');
    expect(await hostErrors(page)).toEqual([]);
  });
});

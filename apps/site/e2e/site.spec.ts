import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * 官方站点验收（实施计划 P5.3，蓝图 9.5）：
 * 全部页面零 CSP 违规、零页面错误；axe 零严重问题；禁用 JS 时文档完整可读；
 * 宠物在严格 CSP + Trusted Types 下挂载；首访按浏览器语言跳转；图鉴页技能可点播；试验场弹窗与敏感框。
 */

const LANGS = ['zh', 'en'] as const;
const PATHS = ['', 'pets/', 'pets/bookmark/', 'pets/chameleon/', 'docs/start/', 'docs/reference/', 'docs/create/', 'extension/', 'privacy/', 'playground/', 'changelog/'] as const;
const PAGES = LANGS.flatMap((l) => PATHS.map((p) => `/${l}/${p}`));

interface Watch {
  readonly errors: string[];
  csp(): Promise<string[]>;
}

async function watch(page: Page): Promise<Watch> {
  const errors: string[] = [];
  // 离开一页时，WebKit 会把旧文档里被取消的加载记成一条脚本错误（“Cannot load blob:… due to access control checks.”）：
  // 比如书签精灵正在用 createImageBitmap(Blob) 解码图集时就换了页。那是浏览器拆旧文档，不是站点出错，
  // 所以只在“主框架已发出导航请求、新文档还没提交”这段时间里放过这一种消息，其余照记
  let leaving = false;
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) leaving = true;
  });
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) leaving = false;
  });
  page.on('pageerror', (e) => {
    if (!(leaving && e.message.endsWith(' due to access control checks.'))) errors.push(e.message);
  });
  page.on('console', (m) => {
    // Firefox 会按 CSP 拦下浏览器自己发起的 /favicon.ico 请求：那是浏览器界面行为，不是站点资源
    if (m.type() === 'error' && !/favicon\.ico/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      if (!e.blockedURI.endsWith('/favicon.ico')) w.__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${String(e.lineNumber)}`);
    });
  });
  return { errors, csp: () => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp) };
}

const stageCount = (page: Page): Promise<number> => page.evaluate(() => document.querySelectorAll('pawge-stage-host').length);

test.describe('每一页', () => {
  for (const path of PAGES) {
    test(`${path}：零 CSP 违规、零错误、宠物上台`, async ({ page }) => {
      const w = await watch(page);
      await page.goto(path);
      await expect(page.locator('h1').first()).toBeVisible();
      await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
      await page.waitForTimeout(800);
      expect(await w.csp()).toEqual([]);
      expect(w.errors).toEqual([]);
    });
  }

  test('axe：全部页面零严重 / 关键问题（WCAG 2.2 AA）', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'axe 规则与引擎无关，只在 Chromium 跑一遍');
    test.setTimeout(240_000);
    const found: string[] = [];
    for (const path of [...PAGES, '/zh/playground/frame/', '/']) {
      await page.goto(path === '/' ? '/zh/' : path);
      const r = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        // 宠物舞台不进入可访问性树（蓝图 11.4），浮层与菜单由各自的契约测试覆盖
        .exclude('pawge-stage-host')
        .analyze();
      for (const v of r.violations) {
        if (v.impact === 'serious' || v.impact === 'critical') found.push(`${path} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      }
    }
    expect(found).toEqual([]);
  });

  test('深色模式下 axe 对比度同样达标', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑');
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: 'dark' });
    const found: string[] = [];
    for (const path of PAGES) {
      await page.goto(path);
      const r = await new AxeBuilder({ page }).withRules(['color-contrast']).exclude('pawge-stage-host').analyze();
      for (const v of r.violations) found.push(`${path} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    }
    expect(found).toEqual([]);
  });
});

test.describe('禁用 JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const path of PAGES.filter((p) => !p.endsWith('/playground/'))) {
    test(`${path}：正文完整可读`, async ({ page }) => {
      test.setTimeout(20_000);
      await page.goto(path);
      await expect(page.locator('h1').first()).toBeVisible();
      await expect(page.locator('nav.site-nav a')).toHaveCount(3);
      const text = (await page.locator('main').innerText()).replace(/\s+/g, '');
      expect(text.length).toBeGreaterThan(150);
      expect(await stageCount(page)).toBe(0);
      // 只给有 JS 才能用的控件不出现
      for (const el of await page.locator('.js-only, #pet-controls').all()) await expect(el).toBeHidden();
    });
  }

  test('文档页的表格与代码块在无 JS 时就是完整的 HTML', async ({ page }) => {
    await page.goto('/zh/docs/reference/');
    await expect(page.locator('#ref-maxPets')).toContainText('4');
    await expect(page.locator('#ref-ERR_SLOT_LIMIT')).toBeVisible();
    await expect(page.locator('#ref-data-pawge-sensitive')).toBeVisible();
    await page.goto('/en/docs/start/');
    await expect(page.locator('pre code').first()).toContainText('pawge.iife.js');
  });
});

test.describe('首访语言跳转', () => {
  test.use({ locale: 'en-US' });

  test('英文浏览器进 /en/，点过“中文”后再访问根路径进 /zh/', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/en\/$/);
    await page.locator('a[data-lang-switch="zh"]').click();
    await expect(page).toHaveURL(/\/zh\/$/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/zh\/$/);
  });

  test('无 JS 时根路径给出两个语言入口', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('a[href="/zh/"]')).toBeVisible();
    await expect(page.locator('a[href="/en/"]')).toBeVisible();
    await ctx.close();
  });
});

test('中文浏览器首访进 /zh/', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/zh\/$/);
});

test('/docs/ 带到“快速开始”，不是打不开的页面', async ({ page }) => {
  await page.goto('/en/docs/');
  await expect(page).toHaveURL(/\/en\/docs\/start\/$/);
  await expect(page.locator('h1')).toContainText('Get started');
});

test('首页控制栏：切换效果深度与宠物，换页后沿用', async ({ page }) => {
  const w = await watch(page);
  await page.goto('/zh/');
  await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
  const form = page.locator('#pet-controls');
  await expect(form).toBeVisible();
  // Pets walk along the bottom edge of the viewport: keep the settings mid-screen so a pet never takes the click
  await form.evaluate((el) => {
    el.scrollIntoView({ block: 'center' });
  });
  // 设置默认收起
  await expect(form.locator('select[name="domEffects"]')).toBeHidden();
  await form.locator('summary').click();
  await form.locator('select[name="domEffects"]').selectOption('overlay-only');
  await form.locator('input[name="pet"][value="chameleon"]').uncheck();
  // 每次改动都异步落到宠物上再写入本机：等两次改动都落盘
  const stored = (): Promise<{ pets: string[]; domEffects: string } | null> =>
    page.evaluate(() => JSON.parse(localStorage.getItem('pawge-site:prefs') ?? 'null') as { pets: string[]; domEffects: string } | null);
  await expect.poll(stored, { timeout: 10_000 }).toMatchObject({ pets: ['bookmark'], domEffects: 'overlay-only' });
  await expect(page.locator('#controls-status')).not.toBeEmpty();
  await page.goto('/zh/docs/start/');
  await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
  // 单宠页不受首页选择影响：变色龙页仍然请出变色龙
  await page.goto('/zh/pets/chameleon/');
  await expect(page.locator('button[data-skill]').first()).toBeVisible();
  expect(await w.csp()).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('首页刚打开、开场的纸飞机还在飞时点“纸飞机”：按钮马上亮，飞完那一趟再给访客飞一趟', async ({ page }) => {
  await page.goto('/zh/');
  await page.setViewportSize({ width: 1280, height: 1300 });
  const button = page.locator('button[data-skill="paper-plane"]');
  await expect(page.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 15_000 });
  await page.waitForTimeout(2600);
  await button.click();
  await expect(button).toHaveAttribute('aria-busy', 'true', { timeout: 300 });
  await expect(page.locator('#skill-status')).toHaveText(/开始表演/, { timeout: 12_000 });
  await expect(page.locator('#skill-status')).toHaveText(/表演完成/, { timeout: 15_000 });
  await expect(button).not.toHaveAttribute('aria-busy', 'true');
});

test('首页刚打开就点书签精灵的把戏：演的是点的那个，开场的纸飞机不来打断', async ({ page }) => {
  await page.goto('/zh/');
  await page.setViewportSize({ width: 1280, height: 1300 });
  const status = page.locator('#skill-status');
  const heard: string[] = [];
  await page.exposeFunction('heardStatus', (text: string) => heard.push(text));
  await status.evaluate((el) => {
    new MutationObserver(() => {
      void (window as unknown as { heardStatus: (text: string) => Promise<void> }).heardStatus(el.textContent);
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });
  const button = page.locator('button[data-skill="stamp"]');
  await expect(button).toBeEnabled({ timeout: 15_000 });
  await button.click();
  await expect(status).toHaveText(/表演完成/, { timeout: 20_000 });
  expect(heard.filter((text) => text.includes('打断'))).toEqual([]);
});

test('宠物还没加载好就点：“更多”照样展开，单宠页的“演示”先亮起来，宠物到了马上演', async ({ page }) => {
  // 手机网慢：页面先出来，宠物的脚本压着不放
  let letGo = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/zh/', { waitUntil: 'commit' });
  const more = page.locator('#tricks-bookmark button[data-more]');
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#tricks-bookmark button[data-skill]:visible')).toHaveCount(6);

  await page.goto('/zh/pets/bookmark/', { waitUntil: 'commit' });
  const play = page.locator('button.play[data-skill="stamp"]');
  const other = page.locator('button.play[data-skill="paper-plane"]');
  await other.click();
  await play.click();
  await expect(play).toHaveAttribute('aria-busy', 'true');
  await expect(other).not.toHaveAttribute('aria-busy', 'true');
  letGo();
  await expect(page.locator('#skill-status')).toHaveText('表演完成：读完盖章', { timeout: 25_000 });
  await expect(play).not.toHaveAttribute('aria-busy', 'true');
});

test('手机上点了把戏、又滚回按钮再点一次：接着演完，不会停在“被打断”', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto('/zh/');
  await expect(page.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
  const stamp = page.locator('#tricks-bookmark button[data-skill="stamp"]');
  const status = page.locator('#skill-status');
  const press = async (): Promise<void> => {
    await stamp.evaluate((el) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    await stamp.click();
  };
  await expect(stamp).toBeEnabled({ timeout: 20_000 });
  await press();
  await expect(status).toHaveText('开始表演：读完盖章', { timeout: 15_000 });
  await page.waitForTimeout(700);
  await press();
  await expect(status).toHaveText('表演完成：读完盖章', { timeout: 25_000 });
  await context.close();
});

test('首页把戏：每只宠物先露三个，“更多”就地展开、再点收起', async ({ page }) => {
  await page.goto('/zh/');
  for (const pet of ['bookmark', 'chameleon'] as const) {
    const list = page.locator(`#tricks-${pet}`);
    await expect(list.locator('button[data-skill]:visible')).toHaveCount(3);
    const more = list.locator('button[data-more]');
    await expect(more).toBeVisible();
    const total = await list.locator('button[data-skill]').count();
    expect(total).toBeGreaterThan(3);
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(list.locator('button[data-skill]:visible')).toHaveCount(total);
    await expect(more).toHaveText('收起');
    await more.click();
    await expect(list.locator('button[data-skill]:visible')).toHaveCount(3);
    await expect(more).toHaveText('更多');
  }
});

for (const pet of ['bookmark', 'chameleon'] as const) {
  test(`图鉴 ${pet}：演示按钮点播技能，状态区播报`, async ({ page }) => {
    const w = await watch(page);
    await page.goto(`/zh/pets/${pet}/`);
    await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
    const status = page.locator('#skill-status');
    const buttons = page.locator('button[data-skill]');
    await expect(buttons.first()).toBeVisible();
    // 宠物刚上台可能在打招呼：给它几次机会接单
    await expect
      .poll(
        async () => {
          await buttons.first().click();
          return (await status.textContent()) ?? '';
        },
        { timeout: 20_000, intervals: [1500] },
      )
      .toMatch(/开始表演|表演完成|表演被打断/);
    expect(await w.csp()).toEqual([]);
    expect(w.errors).toEqual([]);
  });
}

for (const pet of ['bookmark', 'chameleon'] as const) {
  test(`图鉴 ${pet}：每一个演示都真的演起来，并演完`, async ({ page }) => {
    test.setTimeout(240_000);
    const w = await watch(page);
    await page.goto(`/zh/pets/${pet}/`);
    await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
    const status = page.locator('#skill-status');
    const buttons = page.locator('button[data-skill]:visible');
    await expect(buttons.first()).toBeEnabled();
    const ids = await buttons.evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset['skill'] ?? ''));
    expect(ids.length).toBeGreaterThanOrEqual(5);
    for (const id of ids) {
      const button = page.locator(`button[data-skill="${id}"]:visible`);
      await button.scrollIntoViewIfNeeded();
      // 正在打招呼、刚演完上一个：再点一次就接单；演起来之后不再点
      await expect
        .poll(
          async () => {
            if (/开始表演/.test((await status.textContent()) ?? '')) return true;
            await button.click();
            await page.waitForTimeout(900);
            return /开始表演/.test((await status.textContent()) ?? '');
          },
          { timeout: 25_000, intervals: [600], message: `${id} 没有开始表演` },
        )
        .toBe(true);
      await expect(status, `${id} 没有演完`).toHaveText(/表演完成/, { timeout: 30_000 });
    }
    expect(w.errors).toEqual([]);
  });
}

/** 用鼠标右键点开书签精灵的菜单；返回找菜单项的几个小工具 */
async function openPetMenu(page: Page, path = '/zh/pets/bookmark/'): Promise<{
  /** 菜单项（或宠物身上）的框；没有、看不见、不在窗口里返回 null */
  box(sel: string, text?: string): Promise<{ x: number; y: number; width: number; height: number } | null>;
  /** 菜单项的中点；没有就抛错 */
  mid(label: string): Promise<{ x: number; y: number }>;
  /** 再开一次 */
  open(): Promise<void>;
}> {
  // 舞台的 Shadow 是 closed 的（上线时的默认），从页面里拿不到；只在测试里记下它，模式不变
  await page.addInitScript(() => {
    const attach: (this: Element, init: ShadowRootInit) => ShadowRoot = Reflect.get(Element.prototype, 'attachShadow');
    Element.prototype.attachShadow = function (init) {
      const root = attach.call(this, init);
      if (this.localName === 'pawge-stage-host') (window as unknown as { __stage: ShadowRoot }).__stage = root;
      return root;
    };
  });
  await page.goto(path);
  await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
  expect(await page.evaluate(() => document.querySelector('pawge-stage-host')?.shadowRoot ?? null)).toBeNull();
  const box = (sel: string, text?: string): Promise<{ x: number; y: number; width: number; height: number } | null> =>
    page.evaluate(
      ([css, label]) => {
        const all = [...(window as unknown as { __stage: ShadowRoot }).__stage.querySelectorAll<HTMLElement>(css)];
        const r = all.find((e) => (label === null || e.textContent.includes(label)) && e.getBoundingClientRect().width > 0)?.getBoundingClientRect();
        return r && r.y >= 0 && r.bottom <= innerHeight ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      },
      [sel, text ?? null] as const,
    );
  // 整个身子都在窗口里的那一只：首页有两只，第一只可能正好滚到了窗口外面
  const petInView = (): Promise<{ x: number; y: number; width: number; height: number } | null> =>
    page.evaluate(() => {
      const all = [...(window as unknown as { __stage: ShadowRoot }).__stage.querySelectorAll<HTMLElement>('.pawge-slot > canvas')].map((c) => c.getBoundingClientRect());
      const r = all.find((q) => q.width > 0 && q.x >= 0 && q.y >= 0 && q.right <= innerWidth && q.bottom <= innerHeight);
      return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    });
  // 宠物会走动：右键到打开菜单为止
  const open = (): Promise<void> => expect
    .poll(
      async () => {
        const pet = await petInView();
        if (pet) await page.mouse.click(pet.x + pet.width / 2, pet.y + pet.height * 0.55, { button: 'right' });
        return (await box('.pawge-menuitem', '暂时隐藏')) !== null;
      },
      { timeout: 20_000, intervals: [500] },
    )
    .toBe(true);
  await open();
  return {
    box,
    open,
    async mid(label) {
      const b = await box('.pawge-menuitem', label);
      if (!b) throw new Error(`菜单里没有“${label}”`);
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    },
  };
}

const petHidden = (page: Page): Promise<boolean | undefined> => page.evaluate(() => (window as unknown as { __stage: ShadowRoot }).__stage.querySelector('.pawge-viewport')?.hasAttribute('data-hidden'));

for (const lang of LANGS) {
  test(`图鉴 ${lang}：手机宽度下演示卡片里的字不叠在一起，也不出框`, async ({ page }) => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const pet of ['bookmark', 'chameleon']) {
        await page.goto(`/${lang}/pets/${pet}/`);
        await page.evaluate(() => document.fonts.ready);
        const bad = await page.evaluate(() => {
          const out: string[] = [];
          for (const scene of document.querySelectorAll<HTMLElement>('.scene')) {
            const words: { text: string; node: Node; at: DOMRect; box: DOMRect }[] = [];
            const walk = document.createTreeWalker(scene.querySelector('.scene-page') ?? scene, NodeFilter.SHOW_TEXT);
            for (let n = walk.nextNode(); n; n = walk.nextNode()) {
              // 印章是盖上去的，本来就压着
              if (!n.textContent?.trim() || n.parentElement?.closest('.fx-stamp')) continue;
              const r = document.createRange();
              r.selectNodeContents(n);
              const box = (n.parentElement?.closest('.demo-card, .demo-swatch, button, pre, .demo-page') ?? scene).getBoundingClientRect();
              for (const at of r.getClientRects()) words.push({ text: n.textContent.trim().slice(0, 20), node: n, at, box });
            }
            for (const w of words) {
              if (w.at.bottom > w.box.bottom + 1 || w.at.right > w.box.right + 1 || w.at.top < w.box.top - 1) out.push(`${w.text} 出框`);
              for (const o of words) {
                const wide = Math.min(w.at.right, o.at.right) - Math.max(w.at.left, o.at.left);
                const tall = Math.min(w.at.bottom, o.at.bottom) - Math.max(w.at.top, o.at.top);
                if (o.node !== w.node && wide > 3 && tall > 5) out.push(`${w.text} 压着 ${o.text}`);
              }
            }
          }
          return out;
        });
        expect(bad, `${pet} ${String(width)}px`).toEqual([]);
      }
    }
  });
}

test('右键宠物，用鼠标点菜单：子菜单打得开、不盖住这一层，“暂时隐藏”真的把宠物收起来', async ({ page }) => {
  const menu = await openPetMenu(page);
  const skills = await menu.mid('技能');
  await page.mouse.click(skills.x, skills.y);
  await expect.poll(() => menu.box('.pawge-menuitem', '纸飞机')).not.toBeNull();
  const [main, sub, hide] = [await menu.box('.pawge-menu'), await menu.box('.pawge-menu', '纸飞机'), await menu.mid('暂时隐藏')];
  if (!main || !sub) throw new Error('菜单不见了');
  expect(Math.min(main.x + main.width, sub.x + sub.width) - Math.max(main.x, sub.x)).toBeLessThanOrEqual(8);
  // 鼠标一路划下去点：划过别的条目，点到的还是它
  await page.mouse.move(hide.x, hide.y, { steps: 12 });
  await page.mouse.click(hide.x, hide.y);
  await expect.poll(() => petHidden(page)).toBe(true);
  expect(await menu.box('.pawge-menuitem')).toBeNull();
});

test('首页：菜单里“暂时隐藏”之后，点表演按钮把宠物叫回来接着演；在设置里勾选也叫得回来', async ({ page }) => {
  const w = await watch(page);
  const menu = await openPetMenu(page, '/zh/');
  const hide = async (): Promise<void> => {
    const at = await menu.mid('暂时隐藏');
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => petHidden(page)).toBe(true);
  };
  await hide();
  await page.locator('button.trick[data-pet="chameleon"]').first().click();
  await expect.poll(() => petHidden(page)).toBe(false);
  await expect(page.locator('#skill-status')).toHaveText(/开始表演|表演完成/, { timeout: 15_000 });
  await menu.open();
  await hide();
  await page.locator('#pet-controls summary').click();
  await page.locator('#pet-controls input[name="pet"]').first().click();
  await expect.poll(() => petHidden(page)).toBe(false);
  expect(w.errors).toEqual([]);
});

test.describe('手机上的宠物菜单', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('手指点“技能”只打开技能单，不会顺手点中里面的把戏；点第一行回到上一层', async ({ page }) => {
    const menu = await openPetMenu(page);
    const tap = async (label: string): Promise<void> => {
      const at = await menu.mid(label);
      await page.touchscreen.tap(at.x, at.y);
    };
    await tap('技能');
    await expect.poll(() => menu.box('.pawge-menuitem', '纸飞机')).not.toBeNull();
    // 技能单换到了原地：上一层收起来，看得见的只有这一单
    expect(await menu.box('.pawge-menuitem', '暂时隐藏')).toBeNull();
    await tap('技能');
    await expect.poll(() => menu.box('.pawge-menuitem', '暂时隐藏')).not.toBeNull();
    expect(await menu.box('.pawge-menuitem', '纸飞机')).toBeNull();
    await tap('暂时隐藏');
    await expect.poll(() => petHidden(page)).toBe(true);
  });
});

test('试验场：两种弹窗可开合，焦点回到触发按钮；视频在播放', async ({ page, browserName }) => {
  const w = await watch(page);
  await page.goto('/zh/playground/');
  await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
  await page.locator('#open-dialog').click();
  await expect(page.locator('#pg-dialog')).toBeVisible();
  await page.locator('#pg-dialog [data-close]').click();
  await expect(page.locator('#pg-dialog')).toBeHidden();
  await page.locator('#open-modal').click();
  await expect(page.locator('#pg-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pg-modal')).toBeHidden();
  await expect(page.locator('#open-modal')).toBeFocused();
  await page.locator('#pg-password').focus();
  await page.keyboard.type('hunter2');
  const playing = (): Promise<boolean> => page.locator('#pg-video').evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0);
  if (browserName === 'webkit') {
    // Playwright 的 Linux WebKit 构建里静音视频的自动播放与媒体时钟都不可靠（有时解不了码，有时数据齐了却不走）：
    // 这里只要求元素、来源与属性齐全（实际状态记入注解），播放由真机 Safari 走查
    await page.waitForTimeout(3000);
    if (!(await playing())) {
      const media = await page.locator('#pg-video').evaluate((v: HTMLVideoElement) => ({ sources: v.querySelectorAll('source').length, muted: v.muted, loop: v.loop, autoplay: v.autoplay, error: v.error?.code ?? null, readyState: v.readyState, paused: v.paused }));
      test.info().annotations.push({ type: 'webkit-video', description: JSON.stringify(media) });
      expect(media).toMatchObject({ sources: 2, muted: true, loop: true, autoplay: true });
    }
  } else {
    await expect.poll(playing, { timeout: 10_000 }).toBe(true);
  }
  expect(await w.csp()).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('扩展页的构建包下载链接都能取到', async ({ page, request }) => {
  await page.goto('/zh/extension/');
  const links = await page.locator('a[href^="/downloads/"][href$=".zip"]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  expect(links.length).toBeGreaterThanOrEqual(3);
  for (const href of links) {
    const res = await request.get(href);
    expect(res.status(), href).toBe(200);
    const sum = await request.get(`${href}.sha256`);
    expect(sum.status(), `${href}.sha256`).toBe(200);
  }
});

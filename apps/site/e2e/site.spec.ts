import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * 官方站点验收（实施计划 P5.3，蓝图 9.5）：
 * 全部页面零 CSP 违规、零页面错误；axe 零严重问题；禁用 JS 时文档完整可读；
 * 宠物在严格 CSP + Trusted Types 下挂载；首访按浏览器语言跳转；站内链接都有去处；
 * 首页没有技能按钮，直接碰宠物就有反应；单宠页的本事可点播。
 */

const LANGS = ['zh', 'en'] as const;
const PATHS = ['', 'pets/bookmark/', 'pets/chameleon/', 'docs/start/', 'docs/reference/', 'docs/create/', 'extension/', 'privacy/'] as const;
const PAGES = LANGS.flatMap((l) => PATHS.map((p) => `/${l}/${p}`));
/** 查资料的页面不放宠物 */
const hasPets = (path: string): boolean => !/\/docs\/(reference|create)\/$/.test(path);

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

/** 点一个本事，点到它亮起来：宠物刚从窗口底边进来时，可能正好从按钮前面经过，那一下点中的是宠物 */
const pressTrick = (button: Locator): Promise<void> =>
  expect
    .poll(
      async () => {
        await button.click();
        return button.getAttribute('aria-busy');
      },
      { timeout: 10_000, intervals: [400] },
    )
    .toBe('true');

const stageCount = (page: Page): Promise<number> => page.evaluate(() => document.querySelectorAll('pawge-stage-host').length);

test.describe('每一页', () => {
  for (const path of PAGES) {
    test(`${path}：零 CSP 违规、零错误、${hasPets(path) ? '宠物上台' : '不放宠物'}`, async ({ page }) => {
      const w = await watch(page);
      await page.goto(path);
      await expect(page.locator('h1').first()).toBeVisible();
      if (hasPets(path)) await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
      await page.waitForTimeout(800);
      expect(await stageCount(page)).toBe(hasPets(path) ? 1 : 0);
      expect(await w.csp()).toEqual([]);
      expect(w.errors).toEqual([]);
    });
  }

  test('axe：全部页面零严重 / 关键问题（WCAG 2.2 AA）', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'axe 规则与引擎无关，只在 Chromium 跑一遍');
    test.setTimeout(240_000);
    const found: string[] = [];
    for (const path of PAGES) {
      await page.goto(path);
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

  test('320px 宽的手机上不用左右滑', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    const wide: string[] = [];
    for (const path of PAGES) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) wide.push(`${path} +${String(over)}px`);
    }
    expect(wide).toEqual([]);
  });

  test('得意黑只用在 h1 和 .h2 上：构建只把这两处的字切进字体文件（build/display-font.mjs）', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '与引擎无关，只跑一遍');
    const stray: string[] = [];
    for (const path of PAGES.filter((p) => p.startsWith('/zh/'))) {
      await page.goto(path);
      const found = await page.evaluate(() => {
        const out: string[] = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const el = n.parentElement;
          if (el && n.textContent?.trim() && getComputedStyle(el).fontFamily.includes('Smiley Sans') && !el.closest('h1, h2.h2')) out.push(n.textContent.trim().slice(0, 20));
        }
        return out;
      });
      stray.push(...found.map((t) => `${path} ${t}`));
    }
    expect(stray).toEqual([]);
  });

  test('查资料的页面不放宠物，也不下载宠物的脚本', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '与引擎无关，只跑一遍');
    const asked: string[] = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    for (const path of ['/zh/docs/reference/', '/zh/docs/create/']) await page.goto(path, { waitUntil: 'networkidle' });
    expect(asked.filter((p) => p.includes('site-pawge'))).toEqual([]);
  });

  test('站内链接都打得开，锚点都在', async ({ page, request, browserName }) => {
    test.skip(browserName !== 'chromium', '与引擎无关，只跑一遍');
    const ids = new Map<string, Set<string>>();
    const links = new Map<string, string>();
    for (const path of PAGES) {
      await page.goto(path);
      const found = await page.evaluate(() => ({
        ids: [...document.querySelectorAll('[id]')].map((e) => e.id),
        links: [...document.querySelectorAll('a')].filter((a) => a.origin === location.origin).map((a) => a.pathname + decodeURIComponent(a.hash)),
      }));
      ids.set(path, new Set(found.ids));
      for (const link of found.links) links.set(link, path);
    }
    const broken: string[] = [];
    for (const [link, from] of links) {
      const [path = '', hash = ''] = link.split('#');
      if (!ids.has(path) && (await request.get(path)).status() !== 200) broken.push(`${from} → ${link}`);
      if (hash !== '' && ids.get(path)?.has(hash) !== true) broken.push(`${from} → ${link} 没有这个锚点`);
    }
    expect(broken).toEqual([]);
  });
});

test.describe('禁用 JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const path of PAGES) {
    test(`${path}：正文完整可读`, async ({ page }) => {
      test.setTimeout(20_000);
      await page.goto(path);
      await expect(page.locator('h1').first()).toBeVisible();
      await expect(page.locator('nav.site-nav a')).toHaveCount(3);
      const text = (await page.locator('main').innerText()).replace(/\s+/g, '');
      expect(text.length).toBeGreaterThan(150);
      expect(await stageCount(page)).toBe(0);
      // 表演要有 JS：按钮留着（写着它平时什么时候会做），但不像能点
      for (const el of await page.locator('button.trick').all()) await expect(el).toBeDisabled();
      await expect(page.locator('.pet-does h2')).toBeHidden();
    });
  }

  test('文档页的表格与代码块在无 JS 时就是完整的 HTML', async ({ page }) => {
    await page.goto('/zh/docs/reference/');
    await expect(page.locator('#ref-maxPets')).toContainText('4');
    await expect(page.locator('#ref-ERR_SLOT_LIMIT')).toBeVisible();
    await expect(page.locator('#ref-data-pawge-sensitive')).toBeVisible();
    await expect(page.locator('main')).toContainText('data-storage-namespace');
  });

  test('选搭法、选浏览器不靠 JS：点哪个标签就只露出哪一份', async ({ page }) => {
    const shown = (): Promise<string[]> => page.locator('.panel').evaluateAll((all) => all.filter((e) => e.getClientRects().length > 0).map((e) => (e as HTMLElement).dataset['for'] ?? ''));
    for (const [path, first, second, text] of [
      ['/en/docs/start/', 'script', 'react', '@pawge/sdk/react'],
      ['/zh/extension/', 'chromium', 'firefox', 'about:debugging'],
    ] as const) {
      await page.goto(path);
      expect(await shown()).toEqual([first]);
      await page.locator(`.tabs input[value="${second}"]`).check();
      expect(await shown()).toEqual([second]);
      await expect(page.locator(`.panel[data-for="${second}"]`)).toContainText(text);
    }
  });
});

test.describe('首访语言跳转', () => {
  test.use({ locale: 'en-US' });

  test('英文浏览器进 /en/，点过“中文”后再访问根路径进 /zh/', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/en\/$/);
    await page.locator('a.lang-switch[data-lang-switch="zh"]').click();
    await expect(page).toHaveURL(/\/zh\/$/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/zh\/$/);
  });

  test('手机上从菜单里换语言，也记得住', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/');
    await page.locator('.mobile-menu summary').click();
    await page.locator('.mobile-nav a[data-lang-switch="zh"]').click();
    await expect(page).toHaveURL(/\/zh\/$/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/zh\/$/);
  });

  test('手机菜单：点旁边、按 Esc 都收起来', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/docs/reference/');
    const menu = page.locator('.mobile-menu');
    const button = menu.locator('summary');
    await button.click();
    await expect(menu).toHaveAttribute('open');
    await page.mouse.click(60, 600);
    await expect(menu).not.toHaveAttribute('open');
    await button.click();
    await menu.locator('.mobile-nav a').first().focus();
    await page.keyboard.press('Escape');
    await expect(menu).not.toHaveAttribute('open');
    await expect(button).toBeFocused();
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

test('代码块：点中里面哪儿都是全选，不必点准字', async ({ page }) => {
  for (const path of ['/zh/', '/en/docs/start/']) {
    await page.goto(path);
    const block = page.locator('.code pre').first();
    await block.scrollIntoViewIfNeeded();
    const code = ((await block.textContent()) ?? '').trim();
    const box = await block.boundingBox();
    if (!box) throw new Error('没有代码块');
    // 左上角的留白、第一行右边的空处
    for (const at of [{ x: 6, y: 5 }, { x: box.width - 6, y: box.height / 2 }]) {
      await page.evaluate(() => getSelection()?.removeAllRanges());
      await block.click({ position: at });
      expect((await page.evaluate(() => getSelection()?.toString() ?? '')).trim().replace(/\s+/g, ' '), path).toBe(code.replace(/\s+/g, ' '));
    }
  }
});

test('首页的“装 npm 包”直接翻到 npm 那一份', async ({ page }) => {
  await page.goto('/zh/');
  await page.locator('.finale a[href$="#npm"]').click();
  await expect(page.locator('.tabs input[value="npm"]')).toBeChecked();
  await expect(page.locator('.panel[data-for="npm"]')).toContainText("from '@pawge/sdk/pets'");
  await expect(page.locator('.tabs')).toBeInViewport();
});

test('旧地址都带到新页面，不是打不开的页面', async ({ page, request }) => {
  for (const [from, to] of [
    ['/en/docs/', '/en/docs/start/'],
    ['/zh/pets/', '/zh/pets/bookmark/'],
    ['/en/playground/', '/en/pets/bookmark/'],
  ] as const) {
    await page.goto(from);
    await expect(page).toHaveURL((url) => url.pathname === to);
    await expect(page.locator('h1')).toBeVisible();
  }
  // 更新日志在 GitHub 上：只核对去处，不访问站外
  expect(await (await request.get('/zh/changelog/')).text()).toContain('url=https://github.com/muquew/pawge/releases');
});

test('宠物还没加载好就点：点的那个先亮起来，宠物到了马上演', async ({ page }) => {
  // 手机网慢：页面先出来，宠物的脚本压着不放
  let letGo = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/zh/pets/bookmark/', { waitUntil: 'commit' });
  const stamp = page.locator('button.trick[data-skill="stamp"]');
  const other = page.locator('button.trick[data-skill="paper-plane"]');
  await other.click();
  await stamp.click();
  await expect(stamp).toHaveAttribute('aria-busy', 'true');
  await expect(other).not.toHaveAttribute('aria-busy', 'true');
  letGo();
  await expect(page.locator('#trick-status')).toHaveText('表演完成：读完盖章', { timeout: 25_000 });
  await expect(stamp).not.toHaveAttribute('aria-busy', 'true');
});

test.describe('手机上的单宠页', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('点了本事、又滚开、再点一次：接着演完，不会停在“被打断”', async ({ page }) => {
    await page.goto('/zh/pets/bookmark/');
    await expect(page.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
    const stamp = page.locator('button.trick[data-skill="stamp"]');
    const status = page.locator('#trick-status');
    await expect(stamp).toBeEnabled({ timeout: 20_000 });
    await pressTrick(stamp);
    await expect(status).toHaveText('开始表演：读完盖章', { timeout: 15_000 });
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      scrollBy({ top: 500, behavior: 'instant' });
    });
    await stamp.click();
    await expect(status).toHaveText('表演完成：读完盖章', { timeout: 25_000 });
  });

  test('本事条吸在屏幕底边：点哪个，要用的东西就滚到页头和本事条之间', async ({ page }) => {
    for (const pet of ['bookmark', 'chameleon'] as const) {
      await page.goto(`/zh/pets/${pet}/`);
      await expect(page.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
      const buttons = page.locator('button.trick:visible');
      await expect(buttons.first()).toBeEnabled({ timeout: 20_000 });
      // 手指没有鼠标可抓
      await expect(page.locator('button.trick[data-skill="cursor-catch"]')).toBeHidden();
      for (const button of await buttons.all()) {
        const target = await button.getAttribute('data-target');
        if (target === null) throw new Error('手机上看得见的本事都要有目标');
        await pressTrick(button);
        const clear = (): Promise<boolean> =>
          page.evaluate((sel) => {
            const r = document.querySelector(sel)?.getBoundingClientRect();
            const top = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0;
            const strip = document.querySelector('.tricks')?.getBoundingClientRect();
            return r !== undefined && strip !== undefined && strip.bottom <= innerHeight + 1 && r.top >= top && r.bottom <= strip.top;
          }, target);
        await expect.poll(clear, { timeout: 5000, message: `${pet} ${target}` }).toBe(true);
      }
    }
  });
});

test.describe('手机上的扩展页', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('直说用电脑打开；不给下载，也不下载看不见的截图', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await page.goto('/zh/extension/', { waitUntil: 'networkidle' });
    await expect(page.locator('.on-phones')).toBeVisible();
    await expect(page.locator('a[download]:visible')).toHaveCount(0);
    expect(asked.filter((p) => p.includes('extension-popup'))).toEqual([]);
  });
});

test('平放的平板：本事也排成一条吸在底边，按过的那个不会被滚出屏幕', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/zh/pets/bookmark/');
  await expect(page.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
  for (const button of await page.locator('button.trick').all()) {
    await expect(button).toBeEnabled({ timeout: 20_000 });
    await pressTrick(button);
    await page.waitForTimeout(700);
    await expect(button).toBeInViewport({ ratio: 0.99 });
  }
});

test('宠物在这个网站的另一个窗口里：在这边点本事，等它过来就演', async ({ page, context }) => {
  await page.goto('/zh/');
  await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
  await page.waitForTimeout(1000);
  const here = await context.newPage();
  await here.goto('/zh/pets/bookmark/');
  await expect(here.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
  const stamp = here.locator('button.trick[data-skill="stamp"]');
  await expect(stamp).toBeEnabled({ timeout: 20_000 });
  // 点下去，这个窗口就到了最前面；无头浏览器里两页一直都算在最前面，补上这一下
  await here.evaluate(() => window.dispatchEvent(new Event('focus')));
  await pressTrick(stamp);
  await expect(here.locator('#trick-status')).toHaveText(/(开始表演|表演完成)：读完盖章/, { timeout: 15_000 });
});

test('首页开场：第一次来，书签精灵折成纸飞机飞过来；刷新以后不再飞', async ({ page }) => {
  // 起飞时它会喊一句（技能的 call 台词）；从 closed 的舞台里记下说过的话
  await page.addInitScript(() => {
    const w = window as unknown as { __said: string[] };
    w.__said = [];
    const attach: (this: Element, init: ShadowRootInit) => ShadowRoot = Reflect.get(Element.prototype, 'attachShadow');
    Element.prototype.attachShadow = function (init) {
      const root = attach.call(this, init);
      if (this.localName === 'pawge-stage-host') {
        new MutationObserver((all) => {
          for (const m of all) for (const n of m.addedNodes) if (n instanceof HTMLElement && n.classList.contains('pawge-bubble')) w.__said.push(n.textContent);
        }).observe(root, { childList: true, subtree: true });
      }
      return root;
    };
  });
  const flown = (): Promise<boolean> => page.evaluate(() => (window as unknown as { __said: string[] }).__said.some((t) => t.includes('起飞！') || t.includes('折好了，走你')));
  await page.goto('/zh/');
  await expect.poll(flown, { timeout: 20_000 }).toBe(true);
  await page.reload();
  await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
  await page.waitForTimeout(4000);
  expect(await flown()).toBe(false);
});

test('首页没有技能按钮，直接碰宠物就有反应；以前存下的首页设置不再生效', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pawge-site:prefs', JSON.stringify({ pets: ['bookmark'], domEffects: 'off', muted: true }));
  });
  // 右键宠物，菜单打得开
  await openPetMenu(page, '/zh/');
  expect(await page.evaluate(() => (window as unknown as { __stage: ShadowRoot }).__stage.querySelectorAll('.pawge-slot').length)).toBe(2);
  await expect(page.locator('[data-skill]')).toHaveCount(0);
});

for (const pet of ['bookmark', 'chameleon'] as const) {
  test(`单宠页 ${pet}：点一个本事就演，状态区播报`, async ({ page }) => {
    const w = await watch(page);
    await page.goto(`/zh/pets/${pet}/`);
    await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
    const status = page.locator('#trick-status');
    const buttons = page.locator('button.trick');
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
  test(`单宠页 ${pet}：每一个本事都真的演起来，并演完`, async ({ page }) => {
    test.setTimeout(240_000);
    const w = await watch(page);
    await page.goto(`/zh/pets/${pet}/`);
    await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
    const status = page.locator('#trick-status');
    const buttons = page.locator('button.trick:visible');
    await expect(buttons.first()).toBeEnabled();
    const ids = await buttons.evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset['skill'] ?? ''));
    expect(ids.length).toBeGreaterThanOrEqual(5);
    for (const id of ids) {
      const button = page.locator(`button.trick[data-skill="${id}"]:visible`);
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
  // 宠物身上能点的一点。只要求这一点在窗口里，不要求整块画布都在：画布四周留了空，
  // 宠物站在窗口底边时画布下沿总在窗口外，等它“整块进来”会一直等到它换地方（慢机器上能等过 20 秒）
  const petPoint = (): Promise<{ x: number; y: number } | null> =>
    page.evaluate(() => {
      const all = [...(window as unknown as { __stage: ShadowRoot }).__stage.querySelectorAll<HTMLElement>('.pawge-slot > canvas')].map((c) => c.getBoundingClientRect());
      const spots = all.filter((q) => q.width > 0).map((q) => ({ x: q.x + q.width / 2, y: q.y + q.height * 0.55 }));
      return spots.find((s) => s.x >= 0 && s.x <= innerWidth && s.y >= 0 && s.y <= innerHeight - 24) ?? null;
    });
  // 宠物会走动：右键到打开菜单为止
  await expect
    .poll(
      async () => {
        const pet = await petPoint();
        if (pet) await page.mouse.click(pet.x, pet.y, { button: 'right' });
        return (await box('.pawge-menuitem', '暂时隐藏')) !== null;
      },
      { timeout: 20_000, intervals: [500] },
    )
    .toBe(true);
  return {
    box,
    async mid(label) {
      const b = await box('.pawge-menuitem', label);
      if (!b) throw new Error(`菜单里没有“${label}”`);
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    },
  };
}

const petHidden = (page: Page): Promise<boolean | undefined> => page.evaluate(() => (window as unknown as { __stage: ShadowRoot }).__stage.querySelector('.pawge-viewport')?.hasAttribute('data-hidden'));

for (const lang of LANGS) {
  test(`${lang}：手机宽度下示例网页里的字不叠在一起，也不出框`, async ({ page }) => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const path of ['', 'pets/bookmark/', 'pets/chameleon/']) {
        await page.goto(`/${lang}/${path}`);
        await page.evaluate(() => document.fonts.ready);
        const bad = await page.evaluate(() => {
          const out: string[] = [];
          const words: { text: string; node: Node; at: DOMRect; box: DOMRect }[] = [];
          const specimen = document.querySelector('.specimen');
          if (!specimen) return ['没有示例网页'];
          const walk = document.createTreeWalker(specimen, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            if (!n.textContent?.trim()) continue;
            const r = document.createRange();
            r.selectNodeContents(n);
            const box = (n.parentElement?.closest('.sp-card, .sp-note, button, pre') ?? specimen).getBoundingClientRect();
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
          return out;
        });
        expect(bad, `${path} ${String(width)}px`).toEqual([]);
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

test('菜单里“暂时隐藏”之后，点一个本事把宠物叫回来接着演', async ({ page }) => {
  const w = await watch(page);
  const menu = await openPetMenu(page);
  const at = await menu.mid('暂时隐藏');
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => petHidden(page)).toBe(true);
  await page.locator('button.trick[data-skill="stamp"]').click();
  await expect.poll(() => petHidden(page)).toBe(false);
  await expect(page.locator('#trick-status')).toHaveText(/开始表演|表演完成/, { timeout: 15_000 });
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

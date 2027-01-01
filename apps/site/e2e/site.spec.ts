import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import { OFFICIAL_PET_NAMES } from '@pawge/sdk/cards';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PET_KB, SCRIPT_KB } from '../src/data/sdk';

/**
 * 官方站点验收（实施计划 P5.3，蓝图 9.5）：
 * 全部页面零 CSP 违规、零页面错误；axe 零严重问题；禁用 JS 时文档完整可读；
 * 宠物在严格 CSP + Trusted Types 下挂载；首访按浏览器语言跳转；站内链接都有去处；
 * 首页没有技能按钮，直接碰宠物就有反应；宠物页上涂了黄的字，点了就演；告示一张一张翻，再多网页也不变长；代码都有“复制”；
 * 右键宠物只出它自己的菜单；每样东西在笔记本的窗口里看得全。
 */

const LANGS = ['zh', 'en'] as const;
const PATHS = ['', 'pets/', 'install/', 'docs/reference/'] as const;
const PAGES = LANGS.flatMap((l) => PATHS.map((p) => `/${l}/${p}`));
/** 每一页；宠物页上每只的告示各算一次 */
const views = (): (readonly [path: string, pet: string])[] => PAGES.flatMap((path) => (path.endsWith('/pets/') ? OFFICIAL_PET_NAMES : ['']).map((pet) => [path, pet] as const));
/** 查资料的页面不放宠物 */
const hasPets = (path: string): boolean => !path.endsWith('/docs/reference/');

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

/** 翻着的那张纸落稳了：抄出来翻的那一份（scripts/turn.ts）已经拿掉 */
const landed = (page: Page): Promise<void> => expect(page.locator('.flight')).toHaveCount(0);

/**
 * 等网页滚停：连着十帧没动。平滑滚动还没收尾时，Playwright 为了够着按钮把网页一下挪开，紧跟着再平滑滚到同一处，
 * Chromium 会当成“已经在往那儿滚了”，一动不动。人的手没有这么快
 */
const stopped = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    for (let still = 0, y = -1; still < 10; still++) {
      await new Promise((next) => requestAnimationFrame(next));
      if (window.scrollY !== y) [still, y] = [0, window.scrollY];
    }
  });

/** 把这只的告示翻到最上面，等翻稳 */
async function turnTo(page: Page, pet: string): Promise<void> {
  await page.locator(`#pick-${pet}`).evaluate((r: HTMLInputElement) => r.click());
  await landed(page);
  await expect(page.locator(`#${pet} .name`)).toBeVisible();
}

/** 点一个本事，点到它亮起来：宠物刚从窗口底边进来时，可能正好从按钮前面经过，那一下点中的是宠物 */
async function pressTrick(button: Locator): Promise<void> {
  await turnTo(button.page(), (await button.getAttribute('data-pet')) ?? '');
  await expect
    .poll(
      async () => {
        await button.click();
        return button.getAttribute('aria-busy');
      },
      { timeout: 10_000, intervals: [400] },
    )
    .toBe('true');
}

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
    // 宠物页：翻到哪张，只有那张看得见，所以每张都查一遍
    for (const [path, pet] of views()) {
      await page.goto(path);
      if (pet) await turnTo(page, pet);
      const r = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        // 宠物舞台不进入可访问性树（蓝图 11.4），浮层与菜单由各自的契约测试覆盖
        .exclude('pawge-stage-host')
        .analyze();
      for (const v of r.violations) {
        if (v.impact === 'serious' || v.impact === 'critical') found.push(`${path} ${pet} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      }
    }
    expect(found).toEqual([]);
  });

  test('深色模式下 axe 对比度同样达标', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '只在 Chromium 跑');
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: 'dark' });
    const found: string[] = [];
    for (const [path, pet] of views()) {
      await page.goto(path);
      if (pet) await turnTo(page, pet);
      const r = await new AxeBuilder({ page }).withRules(['color-contrast']).exclude('pawge-stage-host').analyze();
      for (const v of r.violations) found.push(`${path} ${pet} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    }
    expect(found).toEqual([]);
  });

  test('320px 宽的手机上不用左右滑', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    const wide: string[] = [];
    // 先照访客看到的量，纸还在晃。再让它们都挂稳（减少动态效果就是挂稳的样子）、去掉 main 的裁切：真有出去的内容才量得到
    for (const still of [false, true]) {
      await page.emulateMedia({ reducedMotion: still ? 'reduce' : 'no-preference' });
      for (const path of PAGES) {
        await page.goto(path);
        const over = await page.evaluate(async (unclipped) => {
          await document.fonts.ready;
          const main = document.querySelector('main');
          if (main && unclipped) main.style.overflowX = 'visible';
          return document.documentElement.scrollWidth - innerWidth;
        }, still);
        if (over > 0) wide.push(`${path} ${still ? '挂稳' : '晃着'} +${String(over)}px`);
      }
    }
    expect(wide).toEqual([]);
  });

  test('得意黑只用在 h1、.h2 和 .display-type 上：构建只把这几处的字切进字体文件（build/display-font.mjs）', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '与引擎无关，只跑一遍');
    const stray: string[] = [];
    for (const path of PAGES.filter((p) => p.startsWith('/zh/'))) {
      await page.goto(path);
      const found = await page.evaluate(() => {
        const out: string[] = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const el = n.parentElement;
          if (el && n.textContent?.trim() && getComputedStyle(el).fontFamily.includes('Smiley Sans') && !el.closest('h1, h2.h2, .display-type')) out.push(n.textContent.trim().slice(0, 20));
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
    await page.goto('/zh/docs/reference/', { waitUntil: 'networkidle' });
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
      await expect(page.locator('nav.site-nav a')).toHaveCount(2);
      const text = (await page.locator('main').innerText()).replace(/\s+/g, '');
      expect(text.length).toBeGreaterThan(150);
      expect(await stageCount(page)).toBe(0);
      // 表演要有 JS：那几个字还在句子里，但不像能点，也不说“能点”
      for (const el of await page.locator('button.trick').all()) {
        await expect(el).toBeDisabled();
        await expect(el).toHaveCSS('text-decoration-line', 'none');
        await expect(el).toHaveCSS('border-bottom-width', '0px');
        await expect(el).toHaveCSS('background-image', 'none');
      }
      for (const el of await page.locator('.needs-js').all()) await expect(el).toBeHidden();
    });
  }

  test('文档页的表格与代码块在无 JS 时就是完整的 HTML', async ({ page }) => {
    await page.goto('/zh/docs/reference/');
    await expect(page.locator('#ref-maxPets')).toContainText('4');
    await expect(page.locator('#ref-ERR_SLOT_LIMIT')).toBeVisible();
    await expect(page.locator('#ref-data-pawge-sensitive')).toBeVisible();
    await expect(page.locator('main')).toContainText('data-storage-namespace');
  });

  test('选养在哪儿、用哪个浏览器、怎么装，都不靠 JS：点哪个就只露出哪一份', async ({ page }) => {
    const shown = (): Promise<string[]> => page.locator('.panel').evaluateAll((all) => all.filter((e) => e.getClientRects().length > 0).map((e) => e.id));
    await page.goto('/zh/install/');
    expect(await shown()).toEqual(['browser', 'chromium']);
    await page.locator('input[value="firefox"]').check();
    expect(await shown()).toEqual(['browser', 'firefox']);
    await expect(page.locator('#firefox')).toContainText('about:debugging');
    await page.locator('input[value="site"]').check();
    expect(await shown()).toEqual(['site', 'script']);
    await page.locator('input[value="react"]').check();
    expect(await shown()).toEqual(['site', 'react']);
    await expect(page.locator('#react')).toContainText('@pawge/sdk/react');
    // 手机上看到的那句，地址是脚本补的：没有它也得是一句完整的话
    expect((await page.locator('.on-phones').textContent())?.trim()).toMatch(/。$/);
  });

  test('链接带着选项（#site、#npm……），不靠 JS 也露出那一份、标着那一项；自己再选别的，听自己选的', async ({ page }) => {
    const state = (): Promise<{ shown: string[]; marked: string[] }> =>
      page.evaluate(() => {
        const seen = (e: Element): boolean => e.getClientRects().length > 0;
        const all = [...document.querySelectorAll<HTMLInputElement>('.places input, .tabs input')].filter(seen);
        // 选中的那一项涂着荧光黄
        const marked = all.filter((r) => getComputedStyle(r.nextElementSibling ?? r).backgroundColor === 'rgb(255, 225, 74)');
        return { shown: [...document.querySelectorAll('.panel')].filter(seen).map((e) => e.id), marked: marked.map((r) => r.value) };
      });
    const expectOpen = async (ids: readonly string[], why: string): Promise<void> => {
      await expect.poll(state, { message: why }).toEqual({ shown: ids, marked: ids });
    };
    for (const lang of LANGS) {
      for (const [hash, ids] of [
        ['', ['browser', 'chromium']],
        ['#browser', ['browser', 'chromium']],
        ['#firefox', ['browser', 'firefox']],
        ['#safari', ['browser', 'safari']],
        ['#site', ['site', 'script']],
        ['#npm', ['site', 'npm']],
        ['#react', ['site', 'react']],
        ['#vue', ['site', 'vue']],
        ['#svelte', ['site', 'svelte']],
      ] as const) {
        await page.goto('about:blank');
        await page.goto(`/${lang}/install/${hash}`);
        await expectOpen(ids, `${lang} ${hash}`);
      }
    }
    // 地址还是 #svelte
    await page.locator('input[value="browser"]').check();
    await expectOpen(['browser', 'chromium'], '选回浏览器');
    await page.locator('input[value="site"]').check();
    await page.locator('input[value="react"]').check();
    await expectOpen(['site', 'react'], '选网站，再选 React');
  });

  test('“跳到正文”不靠 JS 也管用：接下来按 Tab，到正文里的第一个链接', async ({ page }) => {
    await page.goto('/zh/docs/reference/');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.locator('main a').first()).toBeFocused();
  });

  test('宠物页：翻告示不靠 JS，选谁就翻到谁，旁边的样张也跟着换', async ({ page }) => {
    await page.goto('/zh/pets/');
    for (const pet of OFFICIAL_PET_NAMES) {
      await page.locator(`label:has(#pick-${pet})`).click();
      for (const other of OFFICIAL_PET_NAMES) {
        await expect(page.locator(`#${other} .tell`)).toBeVisible({ visible: other === pet });
        await expect(page.locator(`.specimen[data-of="${other}"]`)).toBeVisible({ visible: other === pet });
      }
    }
  });

  test('隐私的答案折着也打得开', async ({ page }) => {
    await page.goto('/zh/');
    const list = page.locator('#privacy-list');
    await expect(list.locator('li').first()).toBeHidden();
    await list.locator('summary').click();
    await expect(list).toContainText('activeTab');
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

  test('换语言还在原来的地方：手动选的那一份、带进来的 # 都跟过去', async ({ page }) => {
    const swap = page.locator('a.lang-switch');
    await page.goto('/zh/install/#npm');
    await swap.click();
    await expect(page).toHaveURL(/\/en\/install\/#npm$/);
    await expect(page.locator('#npm')).toBeVisible();
    // 用手选回来：地址里那个 #npm 已经不算数了
    await page.locator('label:has(input[name="place"][value="browser"])').click();
    await swap.click();
    await expect(page).toHaveURL(/\/zh\/install\/$/);
    await page.locator('label:has(input[name="browser"][value="firefox"])').click();
    await swap.click();
    await expect(page).toHaveURL(/\/en\/install\/#firefox$/);
    await page.goto('/zh/pets/#care');
    await atRest(page);
    // 直接用鼠标点：click() 会先把网页滚开一截，好让页头里的链接“露出来”，真的访客不会
    const { x, y, width, height } = (await swap.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    await page.mouse.click(x + width / 2, y + height / 2);
    await expect(page).toHaveURL(/\/en\/pets\/#care$/);
    await expect(page.locator('#care-title')).toBeInViewport();
    // 回到上面翻到了另一张：跟过去的是那一张
    const last = OFFICIAL_PET_NAMES.at(-1) ?? '';
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await turnTo(page, last);
    await swap.click();
    await expect(page).toHaveURL(new RegExp(`/zh/pets/#${last}$`));
    await expect(page.locator(`#pick-${last}`)).toBeChecked();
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
    // 隐私就在首页下面，点了不换页：菜单也得收起来，不盖着它
    await page.goto('/en/');
    await button.click();
    await menu.locator('a[href$="#privacy"]').click();
    await expect(menu).not.toHaveAttribute('open');
    await expect(page.locator('#privacy-title')).toBeInViewport();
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

test.describe('键盘', () => {
  test('“跳到正文”把焦点带进正文；在正文里点一下再按 Tab，从点的地方往下走，不会跳回开头', async ({ page }) => {
    await page.goto('/en/docs/reference/');
    const main = page.locator('main');
    await page.keyboard.press('Tab');
    await expect(page.locator('.skip')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(main).toBeFocused();
    // 往回也走得出去
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('.site-header a:visible').last()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(main.locator('a').first()).toBeFocused();
    // 再用一次“跳到正文”，地址里已经有 #main，照样管用
    await page.locator('.skip').focus();
    await page.keyboard.press('Enter');
    await expect(main).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(main.locator('a').first()).toBeFocused();
    // 刚跳进来，和早就在读了，都一样
    for (const fresh of [true, false]) {
      if (fresh) {
        // 重新打开，不是刷新：地址里已经有 #main，刷新了就从正文开始
        await page.goto('about:blank');
        await page.goto('/en/docs/reference/');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        await expect(main).toBeFocused();
      }
      const text = page.locator('#csp-and-trusted-types + p');
      await text.click({ position: { x: 5, y: 5 } });
      await page.keyboard.press('Tab');
      const after = await text.evaluate((p) => {
        const at = document.activeElement;
        return at !== null && at !== document.body && at.closest('main') !== null && (p.compareDocumentPosition(at) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      });
      expect(after, fresh ? '跳进来以后点' : '直接点').toBe(true);
    }
  });

  test('手机菜单弹在最上面，宠物挡不住它；还挂在页头那个按钮底下', async ({ page }) => {
    for (const [width, height] of [[390, 664], [750, 340]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/zh/');
      const nav = page.locator('.mobile-nav');
      await page.locator('.mobile-menu summary').click();
      await expect.poll(() => nav.evaluate((e) => e.matches(':popover-open'))).toBe(true);
      const [box, button] = [await nav.boundingBox(), await page.locator('.mobile-menu').boundingBox()];
      if (!box || !button) throw new Error('菜单没打开');
      expect(Math.abs(box.x + box.width - button.x - button.width)).toBeLessThan(1);
      expect(box.y - button.y - button.height).toBeGreaterThanOrEqual(0);
      expect(box.y - button.y - button.height).toBeLessThan(12);
      await page.keyboard.press('Escape');
      await expect.poll(() => nav.evaluate((e) => e.matches(':popover-open'))).toBe(false);
    }
  });

  test('代码和表格：窗口再窄也不用左右滚，Tab 键也就不白停一下', async ({ page }) => {
    test.setTimeout(120_000);
    const wrong: string[] = [];
    for (const path of LANGS.flatMap((l) => [`/${l}/docs/reference/`, ...['script', 'npm', 'react', 'vue', 'svelte'].map((w) => `/${l}/install/#${w}`)])) {
      await page.goto('about:blank');
      await page.goto(path);
      for (const width of [320, 390, 520, 760, 1024, 1180, 1280, 1536]) {
        await page.setViewportSize({ width, height: 700 });
        // 尺寸变了的消息在下一帧才送到
        const found = await page.evaluate(async () => {
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          return [...document.querySelectorAll<HTMLElement>('pre, table')].filter((e) => e.getClientRects().length > 0).map((e) => ({ what: e.tagName, over: e.scrollWidth > e.clientWidth, stop: e.tabIndex === 0 }));
        });
        expect(found.length, path).toBeGreaterThan(0);
        for (const f of found) if (f.over || f.stop) wrong.push(`${path} ${String(width)}px ${f.what} ${f.over ? '要左右滚' : '滚不动，还停一下'}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  test('矮窗口里的菜单：被窗口切掉半截的那一条，按下去也打得开，不会从手指底下溜走', async ({ page }) => {
    for (const [width, height] of [[844, 285], [740, 275]] as const) {
      const size = `${String(width)}×${String(height)}`;
      await page.setViewportSize({ width, height });
      await page.goto('/zh/install/');
      await page.locator('.mobile-menu summary').click();
      const cut = await page.locator('.mobile-nav').evaluate((nav) => {
        const { bottom } = nav.getBoundingClientRect();
        const link = [...nav.querySelectorAll('a')].find((a) => a.getBoundingClientRect().bottom > bottom && a.getBoundingClientRect().top < bottom - 4);
        const at = link?.getBoundingClientRect();
        link?.addEventListener('click', (e) => {
          e.preventDefault();
          document.documentElement.dataset['opened'] = link.href;
        });
        return at && { x: at.left + 40, y: bottom - 3, href: link?.href ?? '' };
      });
      if (!cut) throw new Error(`${size} 没有切掉半截的`);
      await page.mouse.move(cut.x, cut.y);
      await page.mouse.down();
      await page.waitForTimeout(100);
      await page.mouse.up();
      await expect(page.locator('html'), size).toHaveAttribute('data-opened', cut.href);
    }
  });

  test('矮窗口里的菜单：每一项都够得到，菜单自己滚，网页不跟着动；焦点离开就收起来', async ({ page, browserName }) => {
    for (const lang of LANGS) {
      for (const [width, height] of [[614, 292], [512, 243], [384, 183]] as const) {
        const size = `${lang} ${String(width)}×${String(height)}`;
        await page.setViewportSize({ width, height });
        await page.goto(`/${lang}/docs/reference/`);
        const menu = page.locator('.mobile-menu');
        const links = menu.locator('.mobile-nav a');
        await menu.locator('summary').focus();
        await page.keyboard.press('Enter');
        await expect(menu.locator('.mobile-nav'), size).toBeInViewport({ ratio: 0.99 });
        for (let i = 0; i < (await links.count()); i++) {
          await page.keyboard.press('Tab');
          // Firefox 里能滚的盒子自己也算一站
          if (i === 0 && (await menu.locator('.mobile-nav').evaluate((e) => e === document.activeElement))) await page.keyboard.press('Tab');
          await expect(links.nth(i), size).toBeFocused();
          await expect(links.nth(i), size).toBeInViewport({ ratio: 0.98 });
        }
        expect(await page.evaluate(() => scrollY), size).toBe(0);
        // 滚轮在菜单里滚到了头，网页也不接着滚。Playwright 给 Firefox 的滚轮不走合成器，那条路不认 overscroll-behavior，只核对样式
        await expect(menu.locator('.mobile-nav'), size).toHaveCSS('overscroll-behavior-y', 'contain');
        const nav = await menu.locator('.mobile-nav').boundingBox();
        if (!nav) throw new Error('菜单没打开');
        await page.mouse.move(nav.x + nav.width / 2, nav.y + nav.height / 2);
        if (browserName !== 'firefox') await page.mouse.wheel(0, 400);
        await page.waitForTimeout(200);
        expect(await page.evaluate(() => scrollY), size).toBe(0);
        await page.keyboard.press('Tab');
        await expect(menu, size).not.toHaveAttribute('open');
        await expect(page.locator('main :is(a, summary):visible').first(), size).toBeFocused();
      }
    }
  });
});

test('每一页都写着正式网址、另一种语言在哪儿，转发出去的卡片图也在', async ({ request }) => {
  const live = 'https://muquew.github.io/pawge';
  for (const path of ['/', ...PAGES]) {
    const html = await (await request.get(path)).text();
    const at = (re: RegExp): string | undefined => re.exec(html)?.[1];
    expect(at(/<link rel="canonical" href="([^"]*)"/), path).toBe(live + path);
    expect(at(/<meta property="og:url" content="([^"]*)"/), path).toBe(live + path);
    for (const lang of LANGS) expect(html, path).toContain(`hreflang="${lang === 'zh' ? 'zh-CN' : 'en'}" href="${live}${path === '/' ? `/${lang}/` : path.replace(/^\/\w+/, `/${lang}`)}"`);
    const card = await request.get(new URL(at(/<meta property="og:image" content="([^"]*)"/) ?? '').pathname);
    expect(card.headers()['content-type'], path).toBe('image/png');
    // 预览才不让搜索引擎收录
    expect(html, path).not.toContain('noindex');
  }
});

test('中文浏览器首访进 /zh/', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/zh\/$/);
});

test('配置参考：每一节两种语言是同一个地址，换语言还在那一节', async ({ page }) => {
  const sections = (): Promise<string[]> => page.locator('.prose h2').evaluateAll((all) => all.map((h) => h.id));
  await page.goto('/en/docs/reference/');
  const en = await sections();
  await page.goto('/zh/docs/reference/');
  expect(await sections()).toEqual(en);
  // 目录里点的这一节，标题是照字面译的
  await page.locator('.doc-side a', { hasText: '记忆存在哪里' }).click();
  await page.locator('a.lang-switch').click();
  await expect(page).toHaveURL(/\/en\/docs\/reference\/#[a-z-]+$/);
  await expect(page.locator('h2', { hasText: 'Where memory is kept' })).toBeInViewport();
});

test('配置参考的目录比窗口长：读到哪一节，那一条就在目录里露着；往回读也一样，网页自己不动', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  for (const lang of LANGS) {
    await page.goto(`/${lang}/docs/reference/`);
    const side = page.locator('.doc-side');
    expect(await side.evaluate((e) => e.scrollHeight > e.clientHeight), '目录得比它那一栏长，才量得出来').toBe(true);
    const ids = await page.locator('.prose h2').evaluateAll((all) => all.map((h) => h.id));
    for (const id of [...ids, ...ids.toReversed()]) {
      const y = await page.evaluate((to) => {
        document.getElementById(to)?.scrollIntoView({ behavior: 'instant' });
        return scrollY;
      }, id);
      const link = side.locator('a[aria-current]');
      // 滚到底时算最后一节，别的都是刚滚到的那一节
      await expect.poll(() => link.getAttribute('href')).toMatch(new RegExp(`#(${id}|errors)$`));
      const inside = await link.evaluate((a) => {
        const [at, box] = [a.getBoundingClientRect(), a.closest('.doc-side')?.getBoundingClientRect()];
        return box !== undefined && at.top >= box.top - 1 && at.bottom <= box.bottom + 1;
      });
      expect(inside, `${lang} #${id}`).toBe(true);
      // Firefox 停在半个像素上，前后两次取整会差 1
      expect(Math.abs((await page.evaluate(() => scrollY)) - y), `${lang} #${id}`).toBeLessThan(2);
    }
  }
});

test('打印：页头不跟着每一页，深底白字都换成白底深字，折着的答案都打开', async ({ page }) => {
  /** 字（或它身后那一块，画在白纸上）有多亮：0 黑，1 白 */
  const light = (sel: string, what: 'color' | 'backgroundColor' = 'color'): Promise<number[]> =>
    page.locator(sel).evaluateAll((all, prop) =>
      all.filter((e) => e.getClientRects().length > 0).map((e) => {
        const at = document.createElement('canvas').getContext('2d');
        if (!at) throw new Error('没有画布');
        for (const ink of ['#fff', getComputedStyle(e)[prop]]) {
          at.fillStyle = ink;
          at.fillRect(0, 0, 1, 1);
        }
        const [r = 0, g = 0, b = 0] = at.getImageData(0, 0, 1, 1).data;
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      }), what,
    );
  // 平时开着深色模式的人，纸也是白的
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ media: 'print', colorScheme, reducedMotion: 'reduce' });
    for (const [path, sel] of [
      ['/zh/', '.btn.primary, .privacy h2, .privacy summary, .privacy p'],
      ['/zh/pets/', '.wall-head .btn, .tell p'],
      ['/zh/install/', '.btn.primary, h1, .steps li'],
      ['/zh/install/#site', '#script .code-head, #script pre code, #script pre code span'],
      ['/zh/docs/reference/', '.prose h2, .prose pre code, .prose pre code span'],
    ] as const) {
      await page.goto('about:blank');
      await page.goto(path);
      await expect(page.locator('.site-header')).toHaveCSS('position', 'static');
      const all = await light(sel);
      expect(all.length, path).toBeGreaterThan(0);
      expect(Math.max(...all), `${path} ${colorScheme}`).toBeLessThan(0.3);
      // 句子里的代码也不能黑字印在黑底上
      expect(Math.min(1, ...await light(':not(pre) > code, .sp-card', 'backgroundColor')), `${path} ${colorScheme} 底色`).toBeGreaterThan(0.8);
    }
    await page.goto('/zh/');
    // 答案占着地方才算打开了；旧一点的浏览器没有 ::details-content，折着的还是折着
    const folded = await page.locator('.privacy details').evaluateAll((all) =>
      CSS.supports('selector(::details-content)') ? all.filter((d) => d.getBoundingClientRect().height < 40 + (d.querySelector('summary')?.getBoundingClientRect().height ?? 0)).map((d) => d.textContent.trim().slice(0, 12)) : [],
    );
    expect(folded).toEqual([]);
  }
});

/** 剪贴板换成一个记得住的（各家浏览器在自动测试里给不给写不一样）；`refuses`：浏览器不让写 */
const fakeClipboard = (page: Page, refuses = false): Promise<unknown> =>
  page.addInitScript((no) => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => (no ? Promise.reject(new DOMException('no', 'NotAllowedError')) : Promise.resolve(void w.__copied.push(text))) },
    });
  }, refuses);
const copied = (page: Page): Promise<string | undefined> => page.evaluate(() => (window as unknown as { __copied: string[] }).__copied.at(-1));

test('每一块代码都有“复制”：点了，进剪贴板的正是那一块；按钮说“已复制”，过一会儿变回来', async ({ page }) => {
  await fakeClipboard(page);
  for (const [path, word, done] of [['/zh/install/#site', '复制', '已复制'], ['/en/install/#npm', 'Copy', 'Copied'], ['/zh/docs/reference/', '复制', '已复制'], ['/en/docs/reference/', 'Copy', 'Copied']] as const) {
    await page.goto('about:blank');
    await page.goto(path);
    const blocks = page.locator('main pre');
    await expect(page.locator('.copy').first()).toBeAttached();
    // 藏着的那几份（别的框架）也有
    const bare = await blocks.evaluateAll((all) => all.filter((pre) => (pre.closest('.code') ?? pre).querySelectorAll('.copy').length !== 1).length);
    expect(bare, `${path} 没有“复制”的代码块`).toBe(0);
    const block = page.locator('main pre:visible').first();
    const code = ((await block.locator('code').textContent()) ?? '').trim();
    const button = page.locator('.code:visible .copy, .prose pre:visible .copy').first();
    await expect(button).toHaveText(word);
    // 不用鼠标点：宠物可能正站在代码块上
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveText(done);
    expect(await copied(page), path).toBe(code);
    // 换了底色的那两秒，字也要看得清；浅色、深色都是
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const done = await button.evaluate((b) => {
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.color = 'var(--mark-ink)';
        const right = getComputedStyle(probe).color;
        probe.remove();
        return { said: b.hasAttribute('data-done'), color: getComputedStyle(b).color, right };
      });
      if (done.said) expect(done.color, `${path} ${colorScheme}`).toBe(done.right);
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('.copy-status')).toHaveText(done);
    await expect(button).toHaveText(word, { timeout: 5_000 });
  }
});

test('装扩展的地址在网页里点不开：旁边也有“复制”，抄走的只有地址', async ({ page }) => {
  await fakeClipboard(page);
  for (const lang of LANGS) {
    await page.goto(`/${lang}/install/#chromium`);
    const addresses = page.locator('#chromium code[data-copy]');
    expect(await addresses.count()).toBeGreaterThan(0);
    for (const code of await addresses.all()) {
      const button = code.locator('+ .copy');
      const address = (await code.textContent()) ?? '';
      await expect(button).toHaveAccessibleName(`${lang === 'zh' ? '复制' : 'Copy'} ${address}`);
      await button.focus();
      await page.keyboard.press('Space');
      await expect.poll(() => copied(page)).toBe(address);
    }
  }
  // 按钮后面的标点跟着按钮，不落到下一行开头
  for (const width of [1280, 1024, 820, 700]) {
    await page.setViewportSize({ width, height: 800 });
    const alone = await page.locator('code[data-copy] + .copy:visible').evaluateAll((buttons) =>
      buttons.filter((b) => {
        const after = b.nextSibling;
        if (after?.nodeType !== Node.TEXT_NODE || !after.textContent?.trim()) return false;
        const range = document.createRange();
        range.selectNodeContents(after);
        return range.getBoundingClientRect().top > b.getBoundingClientRect().bottom - 4;
      }).length,
    );
    expect(alone, `${String(width)} 宽`).toBe(0);
  }
});

test('浏览器不让写剪贴板：替人选中那一块，说清楚接下来按什么', async ({ page }) => {
  await fakeClipboard(page, true);
  await page.goto('/zh/install/#npm');
  const code = page.locator('main pre:visible code').first();
  const button = page.locator('.code:visible .copy').first();
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.copy-status')).toBeVisible();
  await expect(page.locator('.copy-status')).toContainText('Ctrl+C');
  await expect(button).toHaveText('复制');
  const flat = (s: string): string => s.trim().replace(/\s+/g, ' ');
  expect(flat(await page.evaluate(() => getSelection()?.toString() ?? ''))).toBe(flat((await code.textContent()) ?? ''));
});

test('地址里带着选项：直接翻到那一份，翻到里面那层也行', async ({ page }) => {
  for (const [hash, open] of [
    ['#site', ['site', 'script']],
    ['#npm', ['site', 'npm']],
    ['#firefox', ['browser', 'firefox']],
  ] as const) {
    await page.goto('/zh/');
    await page.goto(`/zh/install/${hash}`);
    for (const id of open) await expect(page.locator(`#${id}`)).toBeVisible();
    await expect(page.locator(hash)).toBeInViewport();
    // 停下来的时候，大标题要么整个露着，要么整个滚过去了，不能被页头切掉一半
    const cut = await page.evaluate(() => {
      const head = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0;
      const h1 = document.querySelector('h1')?.getBoundingClientRect();
      return h1 !== undefined && h1.top < head - 1 && h1.bottom > head + 8;
    });
    expect(cut, hash).toBe(false);
  }
  // 已经在这一页上，再点一个带选项的链接
  await page.evaluate(() => {
    location.hash = '#site';
  });
  await expect(page.locator('#site')).toBeVisible();
  await expect(page.locator('#browser')).toBeHidden();
});

test('小手机上选养在哪儿：选中的那份在窗口外面，就滚上来露个头，点的那张还看得见；电脑上本来就看得见，不动', async ({ page }) => {
  for (const [path, width, height, moves] of [['/zh/', 375, 553, true], ['/en/', 320, 568, true], ['/en/', 667, 375, true], ['/zh/', 1366, 650, false]] as const) {
    await page.setViewportSize({ width, height });
    for (const [i, value] of ['browser', 'site'].entries()) {
      const what = `${path} ${String(width)}×${String(height)} ${value}`;
      await page.goto('about:blank');
      await page.goto(`${path}install/`);
      // 不用 locator.click()：宠物正好从卡片前面落下来时，它会自己滚一滚网页再点
      await page.locator(`.places input[value="${value}"]`).evaluate((e: HTMLInputElement) => {
        e.checked = false;
        e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
      });
      await expect.poll(() => page.locator(`#${value}`).evaluate((e) => Math.round(innerHeight - e.getBoundingClientRect().top)), what).toBeGreaterThanOrEqual(140);
      await atRest(page);
      expect(await page.evaluate(() => scrollY > 0), what).toBe(moves);
      // 露在页头下面的有多高
      const left = await page.locator('.places label').nth(i).evaluate((e) => e.getBoundingClientRect().bottom - Math.max(0, document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0));
      expect(left, what).toBeGreaterThan(60);
    }
  }
});

test('安装页的两张卡片：按在哪个角上，按到的都是那个选项本身', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/zh/install/');
  const missed = await page.locator('.places label').evaluateAll((cards) => cards.flatMap((card) => {
    const { left, right, top, bottom } = card.getBoundingClientRect();
    return [[left + 6, top + 6], [right - 6, top + 6], [left + 6, bottom - 6], [right - 6, bottom - 6]]
      .map(([x = 0, y = 0]) => document.elementsFromPoint(x, y).find((e) => card.contains(e))?.tagName);
  }));
  expect(missed).toEqual(Array<string>(8).fill('INPUT'));
});

test('横过来的手机上：安装页的两种养法都在窗口里，标题让着它们，中英文都是', async ({ page }) => {
  for (const [width, height] of [[667, 375], [740, 360], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    for (const lang of LANGS) {
      await page.goto(`/${lang}/install/`);
      for (const card of await page.locator('.places label').all()) {
        await expect.poll(() => card.evaluate((e) => innerHeight - e.getBoundingClientRect().top), `${lang} ${String(width)}×${String(height)}`).toBeGreaterThan(48);
      }
    }
  }
});

test('旧地址都带到新页面，不是打不开的页面', async ({ page, request }) => {
  for (const [from, to, shown] of [
    ['/zh/pets/bookmark/', '/zh/pets/#bookmark', '#bookmark'],
    ['/en/pets/chameleon/', '/en/pets/#chameleon', '#chameleon'],
    ['/zh/playground/', '/zh/pets/', 'h1'],
    ['/zh/extension/', '/zh/install/#browser', '#browser'],
    ['/en/docs/', '/en/install/#site', '#site'],
    ['/zh/docs/start/', '/zh/install/#site', '#site'],
    ['/en/privacy/', '/en/#privacy', '#privacy'],
  ] as const) {
    await page.goto(from);
    await expect(page).toHaveURL((url) => url.pathname + url.hash === to);
    await expect(page.locator(shown)).toBeInViewport();
  }
  // 更新日志和做宠物的指南在 GitHub 上：只核对去处，不访问站外
  expect(await (await request.get('/zh/changelog/')).text()).toContain('url=https://github.com/muquew/pawge/releases');
  expect(await (await request.get('/zh/docs/create/')).text()).toMatch(/url=https:\/\/github\.com\/muquew\/pawge\/blob\/[^"]+\/docs\/CREATE_A_PET\.zh-CN\.md/);
});

test('打不开的地址：说清楚，中英文都给回首页的路', async ({ page }) => {
  const res = await page.goto('/zh/nowhere/');
  expect(res?.status()).toBe(404);
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('a[href="/en/"]')).toBeVisible();
  await page.locator('a[href="/zh/"]').click();
  await expect(page).toHaveURL(/\/zh\/$/);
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
  await page.goto('/zh/pets/', { waitUntil: 'commit' });
  const stamp = page.locator('button.trick[data-skill="stamp"]');
  const other = page.locator('button.trick[data-skill="paper-plane"]');
  await other.click();
  await stamp.click();
  await expect(stamp).toHaveAttribute('aria-busy', 'true');
  await expect(other).not.toHaveAttribute('aria-busy', 'true');
  letGo();
  await expect(page.locator('#trick-status')).toHaveText('演完了：读完盖章', { timeout: 25_000 });
  await expect(stamp).not.toHaveAttribute('aria-busy', 'true');
});

test.describe('手机上的宠物页', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('点了本事、又滚开、再点一次：接着演完，不会停在“被打断”', async ({ page }) => {
    await page.goto('/zh/pets/');
    await expect(page.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
    const stamp = page.locator('button.trick[data-skill="stamp"]');
    const status = page.locator('#trick-status');
    await expect(stamp).toBeEnabled({ timeout: 20_000 });
    await pressTrick(stamp);
    await expect(status).toHaveText('正在表演：读完盖章', { timeout: 15_000 });
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      scrollBy({ top: 500, behavior: 'instant' });
    });
    await stamp.click();
    await expect(status).toHaveText('演完了：读完盖章', { timeout: 25_000 });
  });

  test('点哪几个字，要看的东西就滚进来，不被页头挡着', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/zh/pets/');
    await expect(page.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
    // 手指没有鼠标可抓：说抓鼠标的那一句整个不出现
    await expect(page.locator('button.trick[data-pointer]')).toHaveCount(0);
    await expect(page.locator('#chameleon')).not.toContainText('舌头跟着就伸过去');
    for (const button of await page.locator('button.trick').all()) {
      const target = await button.getAttribute('data-target');
      if (target === null) throw new Error('手机上能点的本事都要有目标');
      await expect(button).toBeEnabled({ timeout: 20_000 });
      await pressTrick(button);
      const clear = (): Promise<boolean> =>
        page.evaluate((sel) => {
          const at = document.querySelector(sel)?.getBoundingClientRect();
          const top = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0;
          return at !== undefined && at.top >= top && at.bottom <= innerHeight;
        }, target);
      await expect.poll(clear, { timeout: 5000, message: target }).toBe(true);
      await stopped(page);
    }
  });
});

test('安装页：每只宠物的 id 都写在代码上面的卡片上，每一段代码里只写一只；宠物页最下面的许可一行一只', async ({ page }) => {
  const [first = '', ...others] = OFFICIAL_PET_NAMES;
  for (const lang of LANGS) {
    await page.goto(`/${lang}/install/#site`);
    await expect(page.locator('.ids li code')).toHaveText([...OFFICIAL_PET_NAMES]);
    const samples = await page.locator('#site pre code').allTextContents();
    expect(samples.length).toBeGreaterThanOrEqual(5);
    for (const code of samples) {
      expect(code).toContain(first);
      for (const other of others) expect(code).not.toContain(other);
    }
    // “宠物看什么、记什么”跟在问偷看的那一条后面，不跟着条数跑到别的问题上去
    const spy = lang === 'zh' ? '会偷看我的访客吗？' : 'Does it spy on my visitors?';
    await expect(page.locator('#site .folds details').filter({ has: page.locator('a') })).toHaveCount(1);
    await expect(page.locator('#site .folds details').filter({ has: page.locator('a') }).locator('summary')).toHaveText(spy);
    await page.goto(`/${lang}/pets/`);
    // 自己画的那只不用谢谁
    const credits = await page.locator('.notes li').allTextContents();
    expect(credits.length).toBeGreaterThan(0);
    for (const credit of credits) expect(credit.match(/CC0|CC BY \d/g), credit).toHaveLength(1);
  }
});

test.describe('手机上的安装页', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('养在浏览器里要用电脑：给出这一页的地址；不给下载，也不下载看不见的截图', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await page.goto('/zh/install/', { waitUntil: 'networkidle' });
    await expect(page.locator('.on-phones')).toContainText(`${new URL(page.url()).host}/zh/install/`);
    await expect(page.locator('a[download]:visible')).toHaveCount(0);
    expect(asked.filter((p) => p.includes('extension-popup'))).toEqual([]);
    // 平板、横过来的大手机：宽是够宽，一样装不了
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(page.locator('.on-phones')).toBeVisible();
    await expect(page.locator('a[download]:visible')).toHaveCount(0);
  });
});

/** 等网页滚完停稳：还在缓缓滚着的时候让它跳到别处，Chromium 会把没滚完的那一截接着滚完，量到的就不是这一次的结果 */
async function atRest(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let last = Number.NaN, same = 0; same < 10; last = scrollY) {
      await new Promise(requestAnimationFrame);
      same = scrollY === last ? same + 1 : 0;
    }
  });
}

test('电脑上：点告示上的哪个字，它旁边的样张都整个露着', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/zh/pets/');
  await expect(page.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
  const scene = page.locator('#sample');
  for (const word of await page.locator('button.trick').all()) {
    await turnTo(page, (await word.getAttribute('data-pet')) ?? '');
    // 字刚好在窗口最上面、最下面的时候都一样
    for (const block of ['start', 'end'] as const) {
      await word.evaluate((e, at) => e.scrollIntoView({ behavior: 'instant', block: at }), block);
      await word.evaluate((b: HTMLElement) => b.click());
      await expect(scene).toBeInViewport({ ratio: 0.99 });
      await atRest(page);
      await expect(scene).toBeInViewport({ ratio: 0.99 });
    }
  }
});

test('点了本事又接着往下读：网页不会自己滚回去', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/zh/pets/');
  await expect(page.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
  const word = page.locator('button.trick[data-skill="tongue-glyph"]');
  await turnTo(page, 'chameleon');
  await word.evaluate((e) => e.scrollIntoView({ behavior: 'instant', block: 'center' }));
  await word.click();
  await expect(page.locator('#trick-status')).toHaveText(/^正在表演：/, { timeout: 25_000 });
  await page.waitForTimeout(400);
  const y = await page.evaluate(() => {
    scrollBy({ top: 1100, behavior: 'instant' });
    return scrollY;
  });
  // 演完了，或者安静地收场：字不再亮着，网页还在读者停下的地方
  await expect(word).not.toHaveAttribute('aria-busy', 'true', { timeout: 25_000 });
  expect(Math.abs((await page.evaluate(() => scrollY)) - y)).toBeLessThan(3);
});

test('宠物没能加载：点了的字不会一直亮着，说一声该怎么办', async ({ page }) => {
  await page.route(/site-pawge[^/]*\.js/, (route) => route.abort());
  await page.goto('/zh/pets/');
  const word = page.locator('button.trick').first();
  await word.click();
  const status = page.locator('#trick-status');
  await expect(status).toBeVisible({ timeout: 15_000 });
  await expect(status).toHaveText('宠物没加载出来，刷新网页再试一次。');
  await expect(word).not.toHaveAttribute('aria-busy', 'true');
});

test('怎么养：窗口再矮，每一格要逗的宠物都有地方站，和那一格在同一屏', async ({ page }) => {
  for (const lang of ['zh', 'en']) {
    await page.goto(`/${lang}/pets/`);
    // 正文用系统字体，各家宽窄不一：再拿一种特别宽的量一遍，字多折一行也得放得下
    const sizes = [[1280, 665], [1366, 650], [844, 390], [390, 659]] as const;
    for (const [width, height, font] of [...sizes, ...sizes.map((s) => [...s, 'DejaVu Sans'] as const)] as ReadonlyArray<readonly [number, number, string?]>) {
      await page.setViewportSize({ width, height });
      if (font) await page.evaluate((name) => { document.documentElement.style.setProperty('--font-text', `"${name}", sans-serif`); }, font);
      const room = await page.evaluate(() => {
        const head = document.querySelector('.site-header')?.getBoundingClientRect().height ?? 0;
        // 每一格离它上面那条线多远：站着的宠物（最高 88）、线、格子，都得放进页头以下
        return [...document.querySelectorAll('[data-try]')].map((cell) => {
          const { top, bottom } = cell.getBoundingClientRect();
          const lines = [...document.querySelectorAll('.ledge[data-pawge-perch]')].filter((l) => l.getClientRects().length > 0).map((l) => l.getBoundingClientRect().top);
          const line = Math.max(...lines.filter((y) => y < top));
          if (!Number.isFinite(line)) throw new Error('图解上面没有给宠物站的线');
          return innerHeight - head - 88 - (bottom - line);
        });
      });
      for (const spare of room) expect(spare, `${lang} ${String(width)}×${String(height)} ${font ?? ''}`).toBeGreaterThanOrEqual(0);
    }
  }
});

test('矮窗口里样张露不全：要看的那块滚进来，再点就不再挪了', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 554 });
  await page.goto('/zh/pets/');
  await expect(page.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
  const word = page.locator('button.trick[data-skill="camouflage"]');
  await turnTo(page, 'chameleon');
  await word.evaluate((e) => e.scrollIntoView({ behavior: 'instant', block: 'center' }));
  await word.evaluate((b: HTMLElement) => b.click());
  await expect(page.locator('#chameleon-note')).toBeInViewport({ ratio: 0.99 });
  await page.waitForTimeout(700);
  const y = await page.evaluate(() => scrollY);
  await word.evaluate((b: HTMLElement) => b.click());
  await page.waitForTimeout(700);
  expect(Math.abs((await page.evaluate(() => scrollY)) - y)).toBeLessThan(3);
});

test('宠物页去安装的入口：只有一个，在告示外面；电脑上是标题下的黑按钮，手机上是告示下的一行字', async ({ page, browser, browserName }) => {
  const shown = (p: Page) => p.locator('main a[href*="/install/"]').filter({ visible: true });
  for (const lang of LANGS) {
    for (const [width, height] of [[1440, 900], [1366, 650], [700, 800]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(`/${lang}/pets/`);
      await expect(shown(page), `${lang} ${String(width)}×${String(height)}`).toHaveCount(1);
      await expect(page.locator('.wall-head .btn.primary')).toBeInViewport({ ratio: 1 });
    }
    // 告示上只有宠物自己的话
    await expect(page.locator('.notice a')).toHaveCount(0);
  }
  const phone = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, ...(browserName === 'firefox' ? {} : { isMobile: true }) });
  const p = await phone.newPage();
  for (const lang of LANGS) {
    await p.goto(`/${lang}/pets/`);
    if (!(await p.evaluate(() => matchMedia('(hover: none)').matches))) break; // Firefox 的触屏模拟仍说有鼠标
    await expect(shown(p)).toHaveCount(1);
    // 和“看下一只”在同一行
    const tops = await p.locator('.more').evaluate((m) => [...m.children].map((c) => Math.round(c.getBoundingClientRect().top)));
    expect(new Set(tops).size, `${lang}：${tops.join('、')}`).toBe(1);
  }
  await phone.close();
});

test('手册：在宠物身上做到了哪样，哪一格就亮，别的不亮', async ({ page }) => {
  await openPetMenu(page, '/zh/pets/#care');
  await page.keyboard.press('Escape');
  const done = page.locator('[data-try][data-done]');
  await expect(done).toHaveCount(0);
  const tap = page.locator('[data-try="tap"]');
  await expect
    .poll(
      async () => {
        const at = await petPoint(page);
        if (at) await page.mouse.click(at.x, at.y);
        return tap.getAttribute('data-done');
      },
      { timeout: 20_000, intervals: [1600] },
    )
    .toBe('');
  await expect(tap.locator('.stamp')).toBeVisible();
  await expect(done).toHaveCount(1);
});

test('减少动态效果：东西都已经在该在的地方，页面上什么都不动，小短片只留定格', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of ['/zh/', '/zh/pets/', '/zh/install/']) {
    await page.goto(path);
    expect(await page.evaluate(() => document.getAnimations().length), path).toBe(0);
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight / 2));
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => document.getAnimations().length), path).toBe(0);
  }
  await page.goto('/zh/');
  await page.locator('[data-film]').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await expect(page.locator('video')).toHaveCount(0);
});

test('首页的小短片：滚到了才放，放一遍停在最后一幅，不出声', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Linux 上的 WebKit 两种片子都不一定放得了，放不了就是那张定格');
  await page.goto('/zh/');
  const shot = page.locator('[data-film]').first();
  const film = shot.locator('video');
  await page.waitForTimeout(1500);
  // 可能已经下载好等着了，但没滚到就不放
  expect(await page.locator('video').evaluateAll((all) => all.filter((v) => (v as HTMLVideoElement).currentTime > 0).length)).toBe(0);
  await shot.evaluate((e) => e.scrollIntoView({ behavior: 'instant', block: 'center' }));
  await expect(film).toHaveCount(1, { timeout: 10_000 });
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.ended), { timeout: 15_000 }).toBe(true);
  expect(await film.evaluate((v: HTMLVideoElement) => v.muted && !v.loop && v.duration < 5)).toBe(true);
  await expect(shot.locator('img')).toHaveAttribute('alt', /.+/);
});

test('首页一打开就露着的短片：等访客滚了第一下才放，不跟刚露面的宠物抢；指上去也放，放过的不再自己放一遍', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Linux 上的 WebKit 两种片子都不一定放得了，放不了就是那张定格');
  await page.setViewportSize({ width: 1366, height: 1000 });
  await page.goto('/zh/');
  const films = page.locator('[data-film] video');
  await expect(films).toHaveCount(2, { timeout: 10_000 });
  await expect(page.locator('[data-film]').last()).toBeInViewport({ ratio: 0.9 });
  const played = (): Promise<number> => films.evaluateAll((all) => all.filter((v) => (v as HTMLVideoElement).currentTime > 0).length);
  await page.waitForTimeout(2500);
  expect(await played()).toBe(0);
  await page.locator('[data-film]').last().hover();
  await expect.poll(played, { timeout: 10_000 }).toBe(1);
  await page.mouse.move(5, 5);
  await expect.poll(() => films.last().evaluate((v: HTMLVideoElement) => v.ended), { timeout: 15_000 }).toBe(true);
  const again = films.last().evaluate((v: HTMLVideoElement) => new Promise((seen) => {
    v.addEventListener('play', () => { seen(true); });
    setTimeout(() => { seen(false); }, 6000);
  }));
  await page.mouse.wheel(0, 40);
  await expect.poll(played, { timeout: 15_000 }).toBe(2);
  expect(await again).toBe(false);
});

test('窗口高得整页都露着、没处可滚：短片等宠物打完招呼自己放，从前到后一段一段来', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Linux 上的 WebKit 两种片子都不一定放得了，放不了就是那张定格');
  await page.setViewportSize({ width: 1200, height: 1900 });
  await page.goto('/zh/');
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), '前提：没处可滚').toBe(true);
  const films = page.locator('[data-film] video');
  await expect(films).toHaveCount(2, { timeout: 10_000 });
  const now = (): Promise<string[]> => films.evaluateAll((all) => (all as HTMLVideoElement[]).map((v) => (v.ended ? '放完' : v.currentTime > 0 ? '正放' : '没放')));
  await page.waitForTimeout(2500);
  expect(await now()).toEqual(['没放', '没放']);
  await expect.poll(now, { timeout: 15_000 }).toEqual(['放完', '正放']);
  await expect.poll(now, { timeout: 15_000 }).toEqual(['放完', '放完']);
});

/** 首页的两段短片按什么顺序放起来的（第几段） */
async function filmsBegun(page: Page): Promise<() => Promise<number[]>> {
  await page.setViewportSize({ width: 1366, height: 700 });
  await page.addInitScript(() => {
    const begun: number[] = [];
    Object.assign(window, { begun });
    // 放完了再放，Firefox 报两回 playing（一叫就报，倒回开头又报）：一直到放完只算一遍
    const on = new Set<EventTarget | null>();
    document.addEventListener('ended', (e) => on.delete(e.target), true);
    document.addEventListener(
      'playing',
      (e) => {
        if (on.has(e.target)) return;
        on.add(e.target);
        begun.push([...document.querySelectorAll('[data-film]')].findIndex((f) => f.contains(e.target as Node)));
      },
      true,
    );
  });
  return () => page.evaluate(() => (window as unknown as { begun: number[] }).begun);
}

test('首页的短片：滚到了从前到后放，不凭运气；正放着的不从头再来，指着的那段等前一段放完就轮到它', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Linux 上的 WebKit 两种片子都不一定放得了，放不了就是那张定格');
  test.setTimeout(90_000);
  const begun = await filmsBegun(page);
  const films = page.locator('[data-film] video');
  for (let i = 0; i < 5; i++) {
    await page.goto('/zh/');
    await expect(films).toHaveCount(2, { timeout: 10_000 });
    await page.mouse.wheel(0, 300);
    await expect.poll(async () => (await begun())[0], { timeout: 10_000 }).toBe(0);
  }
  // 正放着的那段，指着它也不从头再来，后一段照样接上
  await page.locator('[data-film]').first().hover();
  await expect.poll(begun, { timeout: 15_000 }).toEqual([0, 1]);
  await page.mouse.move(5, 5);
  // 两段都放过了：从第一段上划过去，停在第二段上
  await expect.poll(() => films.last().evaluate((v: HTMLVideoElement) => v.ended), { timeout: 15_000 }).toBe(true);
  await page.locator('[data-film]').first().hover();
  await expect.poll(begun).toEqual([0, 1, 0]);
  await page.locator('[data-film]').last().hover();
  await expect.poll(begun, { timeout: 15_000 }).toEqual([0, 1, 0, 1]);
});

test('首页的短片有一段下载不到：它留着那张定格，另一段照放', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Linux 上的 WebKit 两种片子都不一定放得了，放不了就是那张定格');
  const begun = await filmsBegun(page);
  // 让第一段去找一个服务器上没有的文件。不靠拦截：看过的片子 Firefox 自己留着，拦不住
  await page.addInitScript(() => {
    const src = Object.getOwnPropertyDescriptor(HTMLSourceElement.prototype, 'src');
    Object.defineProperty(HTMLSourceElement.prototype, 'src', {
      ...src,
      set(this: HTMLSourceElement, file: string) {
        const first = document.querySelector<HTMLImageElement>('[data-film] img')?.src.replace(/\w+$/, '') ?? '';
        src?.set?.call(this, file.startsWith(first) ? file.replace(first, `${first}gone.`) : file);
      },
    });
  });
  const gone: string[] = [];
  page.on('response', (r) => {
    if (r.url().includes('.gone.')) gone.push(`${String(r.status())} ${r.url()}`);
  });
  await page.goto('/zh/');
  await page.mouse.wheel(0, 300);
  await expect.poll(begun, { timeout: 15_000 }).toEqual([1]);
  // 前提：第一段真的没下载到，片子撤走了，剩下那张定格
  expect(gone.join('\n')).toMatch(/^404 /);
  await expect(page.locator('[data-film]').first().locator('video')).toHaveCount(0);
  await expect(page.locator('[data-film] img').first()).toBeVisible();
});

test('只有首页的窗口请宠物从边上探头', async ({ page }) => {
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator('[data-pawge-cue]'), path).toHaveCount(path === '/zh/' || path === '/en/' ? 1 : 0);
  }
  await page.goto('/zh/');
  await expect(page.locator('.window.page')).toHaveAttribute('data-pawge-cue', 'peek');
});

test('首页刚打开、短片刚要下载就走：下一页照样加载得完，不会一直转圈', async ({ page }) => {
  // Firefox 会把上一页正要开始下的片子算在下一页头上，十次里有四五次；所以多走几趟
  for (let i = 0; i < 10; i++) {
    await page.goto('/zh/');
    await page.goto('/zh/pets/', { timeout: 15_000 });
  }
});

test('宠物在这个网站的另一个窗口里：在这边点本事，等它过来就演', async ({ page, context }) => {
  await page.goto('/zh/');
  await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
  await page.waitForTimeout(1000);
  const here = await context.newPage();
  await here.goto('/zh/pets/');
  await expect(here.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
  const stamp = here.locator('button.trick[data-skill="stamp"]');
  await expect(stamp).toBeEnabled({ timeout: 20_000 });
  // 点下去，这个窗口就到了最前面；无头浏览器里两页一直都算在最前面，补上这一下
  await here.evaluate(() => window.dispatchEvent(new Event('focus')));
  await pressTrick(stamp);
  await expect(here.locator('#trick-status')).toHaveText(/(正在表演|演完了)：读完盖章/, { timeout: 15_000 });
});

test('有一只下载不下来：别的照样在，不会一只都不剩', async ({ page }) => {
  let dropped = '';
  // 宠物的脚本里才有本事的名字；先来的那份不给，以后再要也不给
  await page.route('**/assets/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const url = route.request().url();
    if (dropped === '' && /\bskill\.[a-z-]+\.name\b/.test(body)) dropped = url;
    return dropped === url ? route.abort() : route.fulfill({ response, body });
  });
  await openStage(page);
  await page.goto('/zh/pets/');
  const here = (): Promise<number> => page.evaluate(() => (window as unknown as { __stage?: ShadowRoot }).__stage?.querySelectorAll('.pawge-slot').length ?? 0);
  // 三只少一只；没有 WebGL2 的浏览器里，三维的牧羊犬也来不了
  const webgl = await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);
  await expect.poll(here, { timeout: 20_000 }).toBe(webgl ? 2 : 1);
  for (const pet of [...OFFICIAL_PET_NAMES, ...OFFICIAL_PET_NAMES]) {
    await turnTo(page, pet);
    await page.waitForTimeout(1200);
    expect(await here(), pet).toBeGreaterThanOrEqual(1);
  }
});

test('宠物页：三只都在，翻到哪张告示都没有宠物进出', async ({ page }) => {
  await openStage(page);
  await page.goto('/zh/pets/');
  const webgl = await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);
  const slots = (): Promise<number> => page.evaluate(() => (window as unknown as { __stage?: ShadowRoot }).__stage?.querySelectorAll('.pawge-slot').length ?? 0);
  await expect.poll(slots, { timeout: 20_000 }).toBe(webgl ? 3 : 2);
  // 记下谁的画布进来过、离开过：换走一只再叫来一只，只数几只是看不出来的
  await page.evaluate(() => {
    const w = window as unknown as { __stage: ShadowRoot; __moves: number };
    w.__moves = 0;
    const slot = (n: Node): boolean => n instanceof Element && (n.matches('.pawge-slot') || n.querySelector('.pawge-slot') !== null);
    new MutationObserver((list) => {
      for (const m of list) w.__moves += [...m.addedNodes, ...m.removedNodes].filter(slot).length;
    }).observe(w.__stage, { childList: true, subtree: true });
  });
  for (const pet of [...OFFICIAL_PET_NAMES, ...OFFICIAL_PET_NAMES].filter((p) => webgl || p !== 'sheepdog')) {
    await turnTo(page, pet);
    await page.waitForTimeout(800);
  }
  expect(await page.evaluate(() => (window as unknown as { __moves: number }).__moves)).toBe(0);
});

test('首页没有技能按钮，直接碰宠物就有反应；以前存下的首页设置不再生效', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pawge-site:prefs', JSON.stringify({ pets: ['bookmark'], domEffects: 'off', muted: true }));
  });
  // 右键宠物，菜单打得开
  await openPetMenu(page);
  // 三只都在；牧羊犬是三维的，这台机器的浏览器没有 WebGL2（无头的 Firefox）时只少它一只，另外两只照样在
  const webgl = await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);
  const here = (): Promise<number> => page.evaluate(() => (window as unknown as { __stage: ShadowRoot }).__stage.querySelectorAll('.pawge-slot').length);
  await expect.poll(here, { timeout: 15_000 }).toBe(webgl ? 3 : 2);
  await expect(page.locator('[data-skill]')).toHaveCount(0);
});

/** 不会把戏的宠物：告示上没有能点的字，标题底下换一句话 */
const NO_TRICKS: readonly string[] = ['sheepdog'];

for (const pet of NO_TRICKS) {
  test(`宠物页：${pet} 不会把戏，翻到它就不再叫人去点标黄的字；翻回来又有了`, async ({ page }) => {
    await page.goto('/zh/pets/');
    const press = page.locator('.wall-head .lead:not(.quiet)');
    const quiet = page.locator('.wall-head .lead.quiet');
    await expect(press).toBeVisible();
    await expect(quiet).toBeHidden();
    await turnTo(page, pet);
    await expect(quiet).toBeVisible();
    await expect(press).toBeHidden();
    await expect(page.locator(`button.trick[data-pet="${pet}"]`)).toHaveCount(0);
    await turnTo(page, OFFICIAL_PET_NAMES[0] ?? '');
    await expect(press).toBeVisible();
    await expect(quiet).toBeHidden();
  });
}

for (const pet of OFFICIAL_PET_NAMES.filter((name) => !NO_TRICKS.includes(name))) {
  test(`宠物页：${pet} 的每一个本事都真的演起来，并演完`, async ({ page }) => {
    test.setTimeout(240_000);
    const w = await watch(page);
    await page.goto('/zh/pets/');
    await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
    const status = page.locator('#trick-status');
    const buttons = page.locator(`button.trick[data-pet="${pet}"]`);
    await expect(buttons.first()).toBeEnabled();
    await turnTo(page, pet);
    const ids = await buttons.evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset['skill'] ?? ''));
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const button = page.locator(`button.trick[data-skill="${id}"]`);
      await button.scrollIntoViewIfNeeded();
      // 正在打招呼、刚演完上一个：再点一次就接单；演起来之后不再点
      await expect
        .poll(
          async () => {
            if (/正在表演/.test((await status.textContent()) ?? '')) return true;
            await button.click();
            await page.waitForTimeout(900);
            return /正在表演/.test((await status.textContent()) ?? '');
          },
          { timeout: 25_000, intervals: [600], message: `${id} 没有演起来` },
        )
        .toBe(true);
      await expect(status, `${id} 没有演完`).toHaveText(/演完了/, { timeout: 30_000 });
    }
    expect(await w.csp()).toEqual([]);
    expect(w.errors).toEqual([]);
  });
}

/** 技能单里有这两个里的一个：打开的是哪只宠物的菜单，看先点着谁 */
const SKILL = ['纸飞机', '舌卷一个字'];

/**
 * 宠物身上能点的一点（先用 openPetMenu 开的页面才有 __stage）。只要求这一点在窗口里，不要求整块画布都在：画布四周留了空，
 * 宠物站在窗口底边时画布下沿总在窗口外，等它“整块进来”会一直等到它换地方（慢机器上能等过 20 秒）
 */
const petPoint = (page: Page): Promise<{ x: number; y: number } | null> =>
  page.evaluate(() => {
    const all = [...(window as unknown as { __stage: ShadowRoot }).__stage.querySelectorAll<HTMLElement>('.pawge-slot > canvas')].map((c) => c.getBoundingClientRect());
    const spots = all.filter((q) => q.width > 0).map((q) => ({ x: q.x + q.width / 2, y: q.y + q.height * 0.55 }));
    return spots.find((s) => s.x >= 0 && s.x <= innerWidth && s.y >= 0 && s.y <= innerHeight - 24) ?? null;
  });

/** 宠物住的 Shadow DOM 是关着的：以后打开的网页里从 window.__stage 看得到 */
async function openStage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const attach: (this: Element, init: ShadowRootInit) => ShadowRoot = Reflect.get(Element.prototype, 'attachShadow');
    Element.prototype.attachShadow = function (init) {
      const root = attach.call(this, init);
      if (this.localName === 'pawge-stage-host') (window as unknown as { __stage: ShadowRoot }).__stage = root;
      return root;
    };
  });
}

/** 用鼠标右键点开一只宠物的菜单，里面要有 item 这一项（不会把戏的宠物没有“技能”）；返回找菜单项的几个小工具 */
async function openPetMenu(page: Page, path = '/zh/', item = '暂时隐藏'): Promise<{
  /** 菜单项（或宠物身上）的框；没有、看不见、不在窗口里返回 null */
  box(sel: string, text?: string | readonly string[]): Promise<{ x: number; y: number; width: number; height: number } | null>;
  /** 菜单项的中点；没有就抛错 */
  mid(label: string): Promise<{ x: number; y: number }>;
}> {
  // 舞台的 Shadow 是 closed 的（上线时的默认），从页面里拿不到；只在测试里记下它，模式不变
  await openStage(page);
  await page.goto(path);
  await expect.poll(() => stageCount(page), { timeout: 15_000 }).toBe(1);
  expect(await page.evaluate(() => document.querySelector('pawge-stage-host')?.shadowRoot ?? null)).toBeNull();
  const box = (sel: string, text?: string | readonly string[]): Promise<{ x: number; y: number; width: number; height: number } | null> =>
    page.evaluate(
      ([css, labels]) => {
        const all = [...(window as unknown as { __stage: ShadowRoot }).__stage.querySelectorAll<HTMLElement>(css)];
        const r = all.find((e) => (labels === null || labels.some((l) => e.textContent.includes(l))) && e.getBoundingClientRect().width > 0)?.getBoundingClientRect();
        return r && r.y >= 0 && r.bottom <= innerHeight ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      },
      [sel, text === undefined ? null : typeof text === 'string' ? [text] : [...text]] as const,
    );
  // 宠物会走动：右键到打开菜单为止
  await expect
    .poll(
      async () => {
        const pet = await petPoint(page);
        if (pet) await page.mouse.click(pet.x, pet.y, { button: 'right' });
        return (await box('.pawge-menuitem', item)) !== null;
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
      await page.goto(`/${lang}/pets/`);
      await page.evaluate(() => document.fonts.ready);
      const bad: string[] = [];
      for (const pet of OFFICIAL_PET_NAMES) {
        await turnTo(page, pet);
        bad.push(...await page.evaluate(() => {
          const out: string[] = [];
          const specimens = [...document.querySelectorAll('.specimen')].filter((s) => getComputedStyle(s).visibility === 'visible');
          if (specimens.length !== 1) return [`看得见 ${String(specimens.length)} 张示例网页`];
          for (const specimen of specimens) {
            const words: { text: string; node: Node; at: DOMRect; box: DOMRect }[] = [];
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
          }
          return out;
        }));
      }
      expect(bad, `${String(width)}px`).toEqual([]);
    }
  });
}

test('宠物页：告示一张一张翻，翻到哪张网页都一样长；箭头、键盘、链接、后退都翻得对', async ({ page }) => {
  await page.goto('/zh/pets/');
  const top = page.locator('.pager input:checked');
  const [back, next] = [page.locator('.turn[data-turn="-1"]'), page.locator('.turn[data-turn="1"]')];
  const tall = (): Promise<number> => page.evaluate(() => document.documentElement.scrollHeight);
  const long = await tall();
  await expect(back).toHaveAttribute('aria-disabled', 'true');
  for (const [i, pet] of OFFICIAL_PET_NAMES.entries()) {
    if (i > 0) await next.click();
    await expect(top).toHaveValue(pet);
    // 读得到的只有最上面这张，等它翻完
    await landed(page);
    for (const other of OFFICIAL_PET_NAMES) await expect(page.locator(`#${other} .tell`)).toBeVisible({ visible: other === pet });
    expect(await tall(), pet).toBe(long);
  }
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await top.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(top).toHaveValue(OFFICIAL_PET_NAMES.at(-2) ?? '');
  // 链接到哪只就翻到哪只，从网页最上面看起
  await page.goto('/zh/');
  const last = OFFICIAL_PET_NAMES.at(-1) ?? '';
  for (const [width, height] of [[1366, 650], [768, 1024], [390, 664]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/zh/');
    await page.goto(`/zh/pets/#${last}`);
    await expect(top).toHaveValue(last);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => scrollY), `${String(width)}×${String(height)}`).toBe(0);
  }
});

test('写着“宠物看什么、记什么”的链接：到了首页，那份清单已经打开，标题在窗口上半截', async ({ page }) => {
  await page.goto('/zh/install/');
  // 用键盘打开：这张纸是滑上来的，宠物也会从链接前面走过，鼠标那一下可能点在它们身上（按在宠物身上的归宠物）
  await page.locator('#browser a[href$="#privacy-list"]').press('Enter');
  await expect(page).toHaveURL(/\/zh\/#privacy-list$/);
  await expect(page.locator('#privacy-list')).toHaveAttribute('open');
  await expect(page.locator('#privacy-list li').first()).toBeInViewport();
  // 清单打开以后，等它展开完（约 0.3 秒）网页才滚上去；在那之前也停着不动，停住了不等于已经到了
  const top = (): Promise<number> => page.locator('#privacy-list').evaluate((e) => e.getBoundingClientRect().top / innerHeight);
  await expect.poll(top).toBeLessThan(0.5);
  await atRest(page);
  const at = await top();
  expect(at).toBeGreaterThan(0);
  expect(at).toBeLessThan(0.5);
});

test('一页最多一个黑按钮，通到这台设备上办得成的事：电脑上是安装，手机上是看宠物', async ({ page, browser, browserName }) => {
  const black = (p: Page) => p.locator('.btn.primary').filter({ visible: true });
  for (const [path, to] of [['/zh/', '/zh/install/'], ['/zh/pets/', '/zh/install/'], ['/zh/install/', '/downloads/pawge-extension-chromium.zip']] as const) {
    await page.goto(path);
    await expect(black(page), path).toHaveCount(1);
    await expect(black(page), path).toHaveAttribute('href', to);
  }
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, ...(browserName === 'firefox' ? {} : { isMobile: true }) });
  const p = await phone.newPage();
  await p.goto('/zh/');
  if (await p.evaluate(() => matchMedia('(hover: none)').matches)) { // Firefox 的触屏模拟仍说有鼠标
    await expect(black(p)).toHaveCount(1);
    await expect(black(p)).toHaveAttribute('href', '/zh/pets/');
  }
  await phone.close();
});

test('平板竖着：还没贴上来的图等在自己的位置下面，不压着标题', async ({ page }) => {
  for (const [path, width, height] of [['/en/', 768, 1024], ['/zh/', 810, 1080], ['/en/', 810, 1010]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(path);
    await page.waitForTimeout(1200);
    const over = await page.evaluate(() => {
      const words = [...document.querySelectorAll('.page-hint .phrase')].map((e) => e.getBoundingClientRect());
      if (words.length === 0) throw new Error('没有找到短片上面的那句话');
      const shots = [...document.querySelectorAll('.moment')].map((e) => e.getBoundingClientRect());
      return words.some((w) => shots.some((s) => w.left < s.right && s.left < w.right && w.top < s.bottom && s.top < w.bottom));
    });
    expect(over, `${path} ${String(width)}×${String(height)}`).toBe(false);
  }
});

test('宠物页：窗口多宽，图都不踩字、名字不断开；翻到哪张，箭头都不动，网页都一样长', async ({ page }) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const wrong: string[] = [];
  for (const lang of LANGS) {
    for (const [width, height] of [[320, 568], [390, 664], [820, 1180], [901, 700], [1280, 720], [1536, 730], [1920, 950]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(`/${lang}/pets/`);
      await page.evaluate(() => document.fonts.ready);
      const was: string[] = [];
      for (const pet of OFFICIAL_PET_NAMES) {
        await turnTo(page, pet);
        const found = await page.evaluate((id) => {
          const notice = document.getElementById(id);
          const picture = notice?.querySelector('.portrait')?.getBoundingClientRect();
          const boxes = (el: Element): DOMRect[] => {
            const r = document.createRange();
            r.selectNodeContents(el);
            return [...r.getClientRects()].filter((b) => b.width > 1);
          };
          const on = !picture || !notice ? [] : [...notice.querySelectorAll('.tell p')].filter((el) => boxes(el).some((b) => Math.min(b.right, picture.right) - Math.max(b.left, picture.left) > 2 && Math.min(b.bottom, picture.bottom) - Math.max(b.top, picture.top) > 2));
          const broken = [...(notice?.querySelectorAll('.name > span') ?? [])].filter((el) => new Set(boxes(el).map((b) => Math.round(b.top))).size > 1);
          return { bad: [...on.map((el) => `图踩着“${el.textContent.slice(0, 12)}”`), ...broken.map((el) => `“${el.textContent}”断成两行`)], at: `${String(Math.round((document.querySelector('.turn')?.getBoundingClientRect().top ?? -1) + scrollY))}/${String(document.documentElement.scrollHeight)}` };
        }, pet);
        wrong.push(...found.bad.map((b) => `${lang} ${String(width)} ${pet}：${b}`));
        was.push(found.at);
      }
      if (new Set(was).size > 1) wrong.push(`${lang} ${String(width)} 箭头或长度变了：${was.join(' → ')}`);
    }
  }
  expect(wrong).toEqual([]);
});

test('宠物页：刷新、后退回来，还是翻到的那一张，也还在原来的地方', async ({ page }) => {
  const [first = '', second = ''] = OFFICIAL_PET_NAMES;
  const top = page.locator('.pager input:checked');
  const y = (): Promise<number> => page.evaluate(() => Math.round(scrollY));
  await page.goto('/en/pets/');
  // 标题正往上升的时候刷新：网页跟着往下挪过，一次比一次多
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await page.waitForTimeout(900);
    expect(await y(), '没滚过').toBe(0);
  }
  await turnTo(page, second);
  await page.evaluate(() => scrollTo({ top: 900, behavior: 'instant' }));
  // Safari 过一会儿才记下滚到了哪儿；它回来时字体还没到，会差一百来个像素
  await page.waitForTimeout(600);
  await page.reload();
  await expect(top).toHaveValue(second);
  await expect.poll(async () => Math.abs((await y()) - 900)).toBeLessThan(200);
  await page.goto('/en/install/');
  await page.goBack();
  await expect(top).toHaveValue(second);
  await expect.poll(async () => Math.abs((await y()) - 900)).toBeLessThan(200);
  // 从链接来的，自己又翻走了：听自己翻的
  await page.goto(`/en/pets/#${second}`);
  await expect(top).toHaveValue(second);
  await turnTo(page, first);
  await page.reload();
  await expect(top).toHaveValue(first);
});

test.describe('手机上翻告示', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true });

  test('手指左右滑就翻，上下滑不翻；旁边总有给宠物站的地方', async ({ page }) => {
    await page.goto('/zh/pets/');
    const top = page.locator('.pager input:checked');
    const [first = '', second = ''] = OFFICIAL_PET_NAMES;
    const swipe = (dx: number, dy: number): Promise<void> =>
      page.locator('#pad').evaluate(
        (pad, [x, y]) => {
          const touch = (clientX: number, clientY: number): { identifier: number; clientX: number; clientY: number } => ({ identifier: 1, clientX, clientY });
          const send = (type: string, list: object[]): void => {
            const e = new Event(type, { bubbles: true, cancelable: true });
            pad.dispatchEvent(Object.assign(e, { touches: type === 'touchend' ? [] : list, changedTouches: list }));
          };
          send('touchstart', [touch(200, 400)]);
          send('touchend', [touch(200 + x, 400 + y)]);
        },
        [dx, dy] as const,
      );
    await swipe(-120, 8);
    await expect(top).toHaveValue(second);
    await swipe(-60, -200);
    await expect(top).toHaveValue(second);
    await swipe(120, 8);
    await expect(top).toHaveValue(first);
    await expect(page.locator('.wall-head')).toBeInViewport({ ratio: 1 });
  });

  test('纸跟着手指走：掀起来看得见下一张，拖得不够远就落回来，拖过去了才算翻；没有上一张时只掀得起一个角', async ({ page }) => {
    await page.goto('/zh/pets/');
    const top = page.locator('.pager input:checked');
    const [first = '', second = ''] = OFFICIAL_PET_NAMES;
    const finger = (type: string, clientX: number): Promise<void> =>
      page.locator('#pad').evaluate((pad, [kind, x]) => {
        const list = [{ identifier: 1, clientX: x, clientY: 400 }];
        pad.dispatchEvent(Object.assign(new Event(kind, { bubbles: true, cancelable: true }), { touches: kind === 'touchend' ? [] : list, changedTouches: list }));
      }, [type, clientX] as const);
    /** 一点一点拖过去，停一下再松手：不是甩 */
    const drag = async (from: number, to: number): Promise<void> => {
      await finger('touchstart', from);
      for (let i = 1; i <= 8; i++) {
        await finger('touchmove', from + ((to - from) * i) / 8);
        await page.waitForTimeout(30);
      }
      await page.waitForTimeout(250);
      await finger('touchmove', to);
    };
    // 告示比窗口长，右下角在窗口外面。刚拖一点点，窗口里就要看得见纸弯起来
    await drag(340, 310);
    const bent = await page.locator('.flight > :not(.ground, .shade)').evaluateAll((bands) =>
      bands.filter((b) => {
        const { top, bottom, left, right } = b.getBoundingClientRect();
        const dusk = Number.parseFloat((b.querySelector('.dusk') as HTMLElement).style.opacity || '0');
        return (b as HTMLElement).style.visibility === 'visible' && dusk > 0 && top < innerHeight - 8 && bottom > 0 && left < innerWidth && right > 0;
      }).length,
    );
    expect(bent, '手指动了，纸没动').toBeGreaterThan(0);
    await finger('touchend', 310);
    await landed(page);
    await expect(top).toHaveValue(first);

    await drag(340, 270);
    await expect(page.locator('.flight')).toHaveCount(1);
    await expect(top).toHaveValue(first);
    await expect(page.locator(`#${second} .tell`)).toBeVisible();
    await finger('touchend', 270);
    await landed(page);
    await expect(top).toHaveValue(first);
    await expect(page.locator(`#${second} .tell`)).toBeHidden();
    await expect(page.locator(`#${first} .tell`)).toBeVisible();

    await drag(340, 120);
    await finger('touchend', 120);
    await expect(top).toHaveValue(second);
    await landed(page);
    // 再往回拖：上一张从图钉上面回来
    await drag(60, 300);
    await expect(top).toHaveValue(second);
    await finger('touchend', 300);
    await expect(top).toHaveValue(first);
    await landed(page);
    // 已经是第一张
    await drag(60, 300);
    await finger('touchend', 300);
    await expect(top).toHaveValue(first);
    await landed(page);
    await expect(page.locator('.lifted')).toHaveCount(0);
  });

  test('一进来三只都站在标题下面的线上，都在窗口里', async ({ page }) => {
    await openStage(page);
    const webgl = await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);
    for (const [lang, width] of [['zh', 390], ['en', 360]] as const) {
      await page.setViewportSize({ width, height: 664 });
      await page.goto(`/${lang}/pets/#sheepdog`);
      // 脚踩在线上的有几只：画布的底边就在那条线下面一点
      const onLine = (): Promise<number> =>
        page.evaluate(() => {
          const line = document.querySelector('.wall-head')?.getBoundingClientRect().bottom ?? 0;
          const bodies = [...((window as unknown as { __stage?: ShadowRoot }).__stage?.querySelectorAll('.pawge-slot canvas') ?? [])].map((c) => c.getBoundingClientRect());
          return bodies.filter((r) => r.width > 30 && r.height > 30 && r.top < line && r.bottom >= line && r.bottom < line + 60 && r.left + r.width / 2 > 0 && r.left + r.width / 2 < innerWidth).length;
        });
      await expect.poll(onLine, { timeout: 20_000, message: `${lang} ${String(width)}` }).toBe(webgl ? OFFICIAL_PET_NAMES.length : OFFICIAL_PET_NAMES.length - 1);
      expect(await page.evaluate(() => scrollY)).toBe(0);
    }
  });

  test('一进来就有宠物站在标题旁边，不用往下滚', async ({ page }) => {
    await openStage(page);
    for (const lang of LANGS) {
      for (const width of [360, 390]) {
        await page.setViewportSize({ width, height: 664 });
        await page.goto(`/${lang}/pets/`);
        await expect.poll(async () => (await petPoint(page)) !== null, { timeout: 15_000, message: `${lang} ${String(width)}` }).toBe(true);
        expect(await page.evaluate(() => scrollY)).toBe(0);
      }
    }
  });

  test('读到告示底下，点“看下一只”接着看：从那张的开头看起，看完最后一只回到第一只', async ({ page }) => {
    await openStage(page);
    await page.goto('/zh/pets/');
    const more = page.getByRole('button', { name: '看下一只' });
    // 网页一翻，宠物会从这一角掉下去，那一瞬间手指底下是宠物。人读完才点，等它们过去。看画出来的身子，不看画布：画布四周留了空
    const clear = async (): Promise<boolean> => {
      const at = await more.boundingBox();
      return at !== null && page.evaluate((b) => {
        const stage = (window as unknown as { __stage?: ShadowRoot }).__stage;
        return ![...(stage?.querySelectorAll<HTMLCanvasElement>('.pawge-slot > canvas') ?? [])].some((c) => {
          const r = c.getBoundingClientRect();
          const k = c.width / r.width;
          const [left, top] = [Math.max(b.x, r.left), Math.max(b.y, r.top)];
          const [w, h] = [Math.floor((Math.min(b.x + b.width, r.right) - left) * k), Math.floor((Math.min(b.y + b.height, r.bottom) - top) * k)];
          if (!(w > 0 && h > 0)) return false;
          return c.getContext('2d')?.getImageData((left - r.left) * k, (top - r.top) * k, w, h).data.some((v, n) => n % 4 === 3 && v > 16) ?? false;
        });
      }, at);
    };
    for (const pet of [...OFFICIAL_PET_NAMES.slice(1), ...OFFICIAL_PET_NAMES.slice(0, 1)]) {
      await more.scrollIntoViewIfNeeded();
      // 连着一秒都没有宠物路过
      let quiet = 0;
      await expect.poll(async () => (quiet = (await clear()) ? quiet + 1 : 0), { timeout: 20_000, intervals: [200] }).toBeGreaterThan(5);
      await more.click();
      await expect(page.locator('.pager input:checked')).toHaveValue(pet);
      await expect(page.locator(`#${pet}-name`)).toBeInViewport({ ratio: 1 });
    }
  });
});

test('翻告示：看得见纸翻过去，翻完什么都不留下；连着点也不乱。减少动态效果时直接换一张', async ({ page }) => {
  await page.goto('/zh/pets/');
  const top = page.locator('.pager input:checked');
  const [next, back] = [page.locator('.turn[data-turn="1"]'), page.locator('.turn[data-turn="-1"]')];
  /** 一帧一帧看：有没有纸在翻，翻的时候网页有没有变宽。一帧 16 毫秒由这里来数：机器忙不忙，看到的都一样 */
  const see = (press: string): Promise<{ frames: number; places: number; wide: number }> =>
    page.evaluate(async (sel) => {
      const seen = { frames: 0, places: new Set<string>(), wide: 0 };
      const real = window.requestAnimationFrame.bind(window);
      let due: FrameRequestCallback[] = [];
      window.requestAnimationFrame = (f) => {
        due.push(f);
        return 0;
      };
      document.querySelector<HTMLElement>(sel)?.click();
      let now = performance.now();
      for (let i = 0; i < 94; i++) {
        now += 16;
        const run = due;
        due = [];
        for (const f of run) f(now);
        const paper = document.querySelector<HTMLElement>('.flight > .band');
        if (paper) {
          seen.frames++;
          seen.places.add(paper.style.transform);
        }
        seen.wide = Math.max(seen.wide, document.documentElement.scrollWidth - innerWidth);
      }
      // 钟拨快了，等真的时间赶上来再还回去
      await new Promise((r) => setTimeout(r, now - performance.now()));
      window.requestAnimationFrame = real;
      for (const f of due) real(f);
      return { ...seen, places: seen.places.size };
    }, press);
  await atRest(page);
  const shown = await see('.turn[data-turn="1"]');
  expect(shown.places, '纸没有动起来').toBeGreaterThan(20);
  expect(shown.wide).toBe(0);
  await landed(page);
  await expect(page.locator('.lifted, .notice.open')).toHaveCount(0);
  // 还没落稳就接着点，来来回回：最后停在哪张，露着的就是哪张
  for (const b of [back, next, back, next, next]) await b.evaluate((e: HTMLElement) => e.click());
  await landed(page);
  await expect(page.locator('.lifted, .notice.open')).toHaveCount(0);
  const now = await top.inputValue();
  for (const pet of OFFICIAL_PET_NAMES) await expect(page.locator(`#${pet} .tell`)).toBeVisible({ visible: pet === now });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/zh/pets/');
  expect((await see('.turn[data-turn="1"]')).frames).toBe(0);
  await expect(top).not.toHaveValue(OFFICIAL_PET_NAMES[0] ?? '');
});

test('鼠标指着“下一张”，右下角先翘起来；移开就放下', async ({ page }) => {
  await page.goto('/zh/pets/');
  const next = page.locator('.turn[data-turn="1"]');
  await next.dispatchEvent('pointerenter', { pointerType: 'mouse' });
  await expect(page.locator('.flight')).toHaveCount(1);
  await expect(page.locator('.pager input:checked')).toHaveValue(OFFICIAL_PET_NAMES[0] ?? '');
  await next.dispatchEvent('pointerleave', { pointerType: 'mouse' });
  await landed(page);
  await expect(page.locator('.lifted, .notice.open')).toHaveCount(0);
});

for (const lang of LANGS) {
  test(`${lang}：每样东西在笔记本的窗口里都看得全，不用一边滚一边看`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const [width, height] of [[1366, 650], [1536, 730], [1920, 950]] as const) {
      await page.setViewportSize({ width, height });
      const big: string[] = [];
      for (const [path, what] of [
        ['', ['.hero', '.page', '.privacy > .container']],
        ['pets/', ['.deck', '.leaflets']],
        ['install/', ['.places', '#chromium', '.call .steps', '.ext-shot']],
        ['install/#site', ['#script .code']],
      ] as const) {
        await page.goto('about:blank');
        await page.goto(`/${lang}/${path}`);
        await page.evaluate(() => document.fonts.ready);
        big.push(
          ...(await page.evaluate((all) => {
            const room = innerHeight - (document.querySelector('.site-header')?.getBoundingClientRect().height ?? 0);
            return all.flatMap((sel) => {
              const h = document.querySelector(sel)?.getBoundingClientRect().height ?? 0;
              return h === 0 ? [`没有 ${sel}`] : h > room ? [`${sel} 高 ${h.toFixed(0)}，窗口只放得下 ${String(room)}`] : [];
            });
          }, what)),
        );
      }
      expect(big, `${String(width)}×${String(height)}`).toEqual([]);
    }
  });
}

for (const lang of LANGS) {
  test(`${lang}：笔记本上放大到 125%、150%、200%：那句话、涂了黄的字、宠物演的地方在一屏里，点了字也不滚走`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // 1536×730 和 1366×650 的窗口放大以后的样子，加上横过来的手机
    for (const [width, height] of [[1229, 584], [1024, 487], [768, 365], [1093, 520], [911, 433], [844, 390]] as const) {
      const size = `${String(width)}×${String(height)}`;
      await page.setViewportSize({ width, height });
      await page.goto(`/${lang}/pets/`);
      await expect(page.locator('html[data-tricks-ready]')).toBeAttached({ timeout: 20_000 });
      await page.evaluate(() => document.fonts.ready);
      const stage = page.locator('#sample');
      // 一打开就看得见：那句话、第一个能点的字、宠物脚下的那条边
      await expect(page.locator('.wall-head .lead:not(.quiet)'), size).toBeInViewport({ ratio: 0.95 });
      await expect(page.locator('button.trick').first(), size).toBeInViewport({ ratio: 0.95 });
      await expect(stage, size).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), size).toBeLessThanOrEqual(0);
      for (const pet of OFFICIAL_PET_NAMES) {
        await turnTo(page, pet);
        for (const word of await page.locator(`button.trick[data-pet="${pet}"]`).all()) {
          const what = `${size} ${(await word.textContent()) ?? ''}`;
          await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
          await word.evaluate((e) => {
            if (e.getBoundingClientRect().bottom > innerHeight) e.scrollIntoView({ behavior: 'instant', block: 'end' });
          });
          await word.evaluate((b: HTMLElement) => b.click());
          await atRest(page);
          await expect(word, what).toBeInViewport({ ratio: 0.95 });
          await expect(stage, what).toBeInViewport({ ratio: 0.95 });
          // 也不能压在页头底下
          const clear = await word.evaluate((e) => {
            const head = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0;
            return e.getBoundingClientRect().top >= head - 1;
          });
          expect(clear, what).toBe(true);
        }
      }
      // 翻告示的那一排也滚得到
      await page.locator('.pager').scrollIntoViewIfNeeded();
      await expect(page.locator('.pager'), size).toBeInViewport({ ratio: 0.95 });
    }
  });
}

test('矮窗口：页头跟着网页滚走，链接到哪一节，那一节就在窗口最上面', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const head = page.locator('.site-header');
  for (const [width, height, stays] of [[844, 390, false], [768, 365, false], [614, 292, false], [1024, 487, true]] as const) {
    await page.setViewportSize({ width, height });
    for (const [path, at] of [['/zh/#privacy', '#privacy'], ['/zh/docs/reference/#options', '#options'], ['/en/install/#npm', '#npm']] as const) {
      const what = `${String(width)}×${String(height)} ${path}`;
      await page.goto('about:blank');
      await page.goto(path);
      await atRest(page);
      await expect(page.locator(at), what).toBeInViewport();
      if (stays) await expect(head, what).toBeInViewport({ ratio: 1 });
      else await expect(head, what).not.toBeInViewport();
      const top = await page.locator(at).evaluate((e) => e.getBoundingClientRect().top);
      // 安装页的选项要连同上面那一排一起露着，别的上面只空一点点
      // 网页已经滚到底，再往上就没有了（首页的隐私比窗口还矮）：那就整节都在窗口里
      const end = await page.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 1);
      if (end && at === '#privacy') await expect(page.locator(at), what).toBeInViewport({ ratio: 0.99 });
      else expect(top, what).toBeLessThanOrEqual(at === '#npm' ? 0.4 * height + 100 : stays ? 100 : 32);
      expect(top, what).toBeGreaterThanOrEqual(stays ? 68 : 0);
    }
    // 在下面点一只宠物的链接，还是从最上面看起，页头也在
    await page.goto('/zh/pets/');
    await page.evaluate(() => scrollTo({ top: 900, behavior: 'instant' }));
    await page.evaluate((pet) => { location.hash = pet; }, OFFICIAL_PET_NAMES.at(-1) ?? '');
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await expect(head).toBeInViewport({ ratio: 1 });
  }
});

test('代码有颜色：标签、属性、字符串各是各的，看得出来', async ({ page }) => {
  for (const [path, at] of [['/zh/install/#site', '#script .code'], ['/zh/docs/reference/', '.prose']] as const) {
    await page.goto(path);
    const inks = await page.locator(`${at} pre code span[class^="t-"]`).evaluateAll((all) => [...new Set(all.map((e) => getComputedStyle(e).color))]);
    expect(inks.length, path).toBeGreaterThanOrEqual(4);
  }
});

test('每一块代码都有颜色，一块都不落', async ({ page }) => {
  for (const path of LANGS.flatMap((l) => [`/${l}/install/`, `/${l}/docs/reference/`])) {
    await page.goto(path);
    const [all, plain] = await page.locator('pre').evaluateAll((pres) => [pres.length, pres.filter((p) => !p.querySelector('[class^="t-"]')).map((p) => p.textContent.slice(0, 40))] as const);
    expect(all, path).toBeGreaterThan(3);
    expect(plain, path).toEqual([]);
  }
});

test('右键宠物：只出它自己的菜单，浏览器的不出来。Windows 松手时才来菜单事件，macOS、Linux 按下就来，两种都算', async ({ playwright, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', '只有 Chromium 能在 Linux 上照 Windows 的次序来');
  test.setTimeout(120_000);
  for (const onMouseUp of [true, false]) {
    const browser = await playwright.chromium.launch({ args: onMouseUp ? ['--blink-settings=showContextMenuOnMouseUp=true'] : [] });
    const page = await browser.newPage({ ...(baseURL === undefined ? {} : { baseURL }), viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => {
      const w = window as unknown as { __menus: boolean[] };
      w.__menus = [];
      // 等别的监听都跑完，再看有没有拦下
      window.addEventListener('contextmenu', (e) => void setTimeout(() => w.__menus.push(e.defaultPrevented)), true);
    });
    await openPetMenu(page);
    // 按得久一点、菜单开着的时候再点一次，都一样
    for (const hold of [40, 900, 40]) {
      let at = await petPoint(page);
      await expect.poll(async () => (at = await petPoint(page)) !== null, { timeout: 15_000 }).toBe(true);
      if (!at) continue;
      await page.mouse.move(at.x, at.y);
      await page.mouse.down({ button: 'right' });
      await page.waitForTimeout(hold);
      await page.mouse.up({ button: 'right' });
      await page.waitForTimeout(150);
    }
    const blocked = await page.evaluate(() => (window as unknown as { __menus: boolean[] }).__menus);
    expect(blocked.length).toBeGreaterThanOrEqual(4);
    // openPetMenu 找宠物时可能点空过一两下：那是在网页上，浏览器的菜单该出来。后面这三下都点在宠物身上
    expect(blocked.slice(-3), onMouseUp ? 'Windows 的次序' : 'Linux 的次序').toEqual([true, true, true]);
    await browser.close();
  }
});

test('气泡上写着“右键点我”，右键点的就是气泡：也打开它的菜单。网页一滚，菜单收起来', async ({ page }) => {
  await openStage(page);
  await page.addInitScript(() => {
    const w = window as unknown as { __menus: boolean[] };
    w.__menus = [];
    window.addEventListener('contextmenu', (e) => void setTimeout(() => w.__menus.push(e.defaultPrevented)), true);
  });
  await page.goto('/zh/');
  const find = (sel: string): Promise<{ x: number; y: number } | null> =>
    page.evaluate((css) => {
      const r = (window as unknown as { __stage?: ShadowRoot }).__stage?.querySelector(css)?.getBoundingClientRect();
      return r && r.width > 0 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
    }, sel);
  const seen: { x: number; y: number }[] = [];
  await expect.poll(async () => seen.push(...[await find('.pawge-bubble')].filter((b) => b !== null)), { timeout: 20_000, intervals: [50] }).toBeGreaterThan(0);
  const [bubble = { x: 0, y: 0 }] = seen;
  await page.mouse.click(bubble.x, bubble.y, { button: 'right' });
  await expect.poll(() => find('.pawge-menu')).not.toBeNull();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __menus: boolean[] }).__menus)).toEqual([true]);
  await page.evaluate(() => scrollBy({ top: 200, behavior: 'instant' }));
  await expect.poll(() => find('.pawge-menu')).toBeNull();
});

test('右键宠物，用鼠标点菜单：子菜单打得开、不盖住这一层，“暂时隐藏”真的把宠物收起来', async ({ page }) => {
  const menu = await openPetMenu(page, '/zh/', '技能');
  const skills = await menu.mid('技能');
  await page.mouse.click(skills.x, skills.y);
  await expect.poll(() => menu.box('.pawge-menuitem', SKILL)).not.toBeNull();
  const [main, sub, hide] = [await menu.box('.pawge-menu'), await menu.box('.pawge-menu', SKILL), await menu.mid('暂时隐藏')];
  if (!main || !sub) throw new Error('菜单不见了');
  expect(Math.min(main.x + main.width, sub.x + sub.width) - Math.max(main.x, sub.x)).toBeLessThanOrEqual(8);
  // 鼠标一路划下去点：划过别的条目，点到的还是它
  await page.mouse.move(hide.x, hide.y, { steps: 12 });
  await page.mouse.click(hide.x, hide.y);
  await expect.poll(() => petHidden(page)).toBe(true);
  expect(await menu.box('.pawge-menuitem')).toBeNull();
});

test('只用键盘也打得开宠物的菜单：Alt+M，方向键挑，Esc 收起来，焦点回到原来的地方', async ({ page }) => {
  await openStage(page);
  await page.goto('/zh/pets/');
  await expect.poll(async () => (await petPoint(page)) !== null, { timeout: 15_000 }).toBe(true);
  const focused = (): Promise<string> =>
    page.evaluate(() => (window as unknown as { __stage: ShadowRoot }).__stage.activeElement?.textContent ?? '');
  const link = page.locator('.site-header a.lang-switch');
  await link.focus();
  await page.keyboard.press('Alt+KeyM');
  await expect.poll(focused).toContain('摸摸');
  await page.keyboard.press('ArrowDown');
  await expect.poll(focused).not.toContain('摸摸');
  await page.keyboard.press('Escape');
  await expect.poll(focused).toBe('');
  await expect(link).toBeFocused();
});

test('窄窗口里页头的菜单开着，点一下宠物：菜单收起来，不和宠物的菜单叠在一起', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await openPetMenu(page);
  await page.keyboard.press('Escape');
  const menu = page.locator('.mobile-menu');
  for (const button of ['left', 'right'] as const) {
    // 宠物会走动：点着它为止（点在网页上也会收，所以认准是点在它身上的那一下）
    await expect
      .poll(
        async () => {
          await menu.evaluate((e: HTMLDetailsElement) => (e.open = true));
          const pet = await petPoint(page);
          // 菜单在宠物前面：走到它底下的，点到的是菜单
          const nav = await menu.locator('.mobile-nav').boundingBox();
          if (!pet || (nav && pet.x >= nav.x && pet.y <= nav.y + nav.height)) return null;
          const onPet = page.evaluate(() => new Promise<boolean>((done) => {
            // 点在宠物身上的，网页自己收不到
            const seen = (): void => { done(false); };
            document.addEventListener('pointerdown', seen, { once: true });
            setTimeout(() => { document.removeEventListener('pointerdown', seen); done(true); }, 300);
          }));
          await page.mouse.click(pet.x, pet.y, { button });
          return (await onPet) ? menu.evaluate((e: HTMLDetailsElement) => e.open) : null;
        },
        { timeout: 20_000, intervals: [400] },
      )
      .toBe(false);
    await page.keyboard.press('Escape');
  }
});

test('斜着移向子菜单里的条目：路过这一层别的条目，子菜单不关、不换，点中的还是它', async ({ page }) => {
  const menu = await openPetMenu(page);
  for (const label of ['设置', '活跃度']) {
    const at = await menu.mid(label);
    await page.mouse.click(at.x, at.y);
  }
  await expect.poll(() => menu.box('.pawge-menuitem', '偶尔')).not.toBeNull();
  const rare = await menu.mid('偶尔');
  await page.mouse.move(rare.x, rare.y, { steps: 12 });
  // 等过了“停住才换”的那一会儿，还是它
  await page.waitForTimeout(500);
  const there = await page.evaluate(([x, y]) => (window as unknown as { __stage: ShadowRoot }).__stage.elementFromPoint(x, y)?.closest('.pawge-menuitem')?.textContent ?? '', [rare.x, rare.y] as const);
  expect(there).toContain('偶尔');
});

test('菜单里“暂时隐藏”之后，点一个本事把宠物叫回来接着演', async ({ page }) => {
  const w = await watch(page);
  const menu = await openPetMenu(page, '/zh/pets/');
  const at = await menu.mid('暂时隐藏');
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => petHidden(page)).toBe(true);
  await page.locator('button.trick[data-skill="stamp"]').click();
  await expect.poll(() => petHidden(page)).toBe(false);
  await expect(page.locator('#trick-status')).toHaveText(/正在表演|演完了/, { timeout: 15_000 });
  expect(w.errors).toEqual([]);
});

test.describe('手机上的宠物菜单', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('手指点“技能”只打开技能单，不会顺手点中里面的把戏；点第一行回到上一层', async ({ page }) => {
    const menu = await openPetMenu(page, '/zh/', '技能');
    const tap = async (label: string): Promise<void> => {
      const at = await menu.mid(label);
      await page.touchscreen.tap(at.x, at.y);
    };
    await tap('技能');
    await expect.poll(() => menu.box('.pawge-menuitem', SKILL)).not.toBeNull();
    // 技能单换到了原地：上一层收起来，看得见的只有这一单
    expect(await menu.box('.pawge-menuitem', '暂时隐藏')).toBeNull();
    await tap('技能');
    await expect.poll(() => menu.box('.pawge-menuitem', '暂时隐藏')).not.toBeNull();
    expect(await menu.box('.pawge-menuitem', SKILL)).toBeNull();
    await tap('暂时隐藏');
    await expect.poll(() => petHidden(page)).toBe(true);
  });
});

test('安装页说的大小（SCRIPT_KB、PET_KB）和真的差不多：哪个文件变了，那个数要跟着改', () => {
  for (const [file, said] of [['pawge.iife.js', SCRIPT_KB], ...OFFICIAL_PET_NAMES.map((id) => [`pawge-${id}.js`, PET_KB[id]] as const)] as const) {
    const kb = gzipSync(readFileSync(new URL(`../../../packages/sdk/dist/${file}`, import.meta.url))).length / 1000;
    expect(Math.abs(kb - said), `${file} 现在是 ${kb.toFixed(0)} KB`).toBeLessThanOrEqual(10);
  }
});

test('扩展的下载链接都能取到', async ({ page, request }) => {
  await page.goto('/zh/install/');
  const links = await page.locator('a[href^="/downloads/"][href$=".zip"]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  expect(links.length).toBeGreaterThanOrEqual(3);
  for (const href of links) {
    const res = await request.get(href);
    expect(res.status(), href).toBe(200);
    const sum = await request.get(`${href}.sha256`);
    expect(sum.status(), `${href}.sha256`).toBe(200);
  }
});

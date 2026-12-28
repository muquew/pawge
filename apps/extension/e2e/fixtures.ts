import { chromium, test as base, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 在扩展上下文（后台、扩展页面）里求值的函数用到的那一点 API */
declare const chrome: {
  readonly tabs: { query(q: object): Promise<Array<{ readonly id?: number; readonly url?: string }>> };
  readonly runtime: { sendMessage(m: unknown): Promise<unknown> };
  readonly scripting: {
    executeScript<T>(o: { readonly target: { readonly tabId: number }; readonly func: () => T }): Promise<Array<{ readonly result: T }>>;
    getRegisteredContentScripts(): Promise<readonly unknown[]>;
  };
  readonly dom: { openOrClosedShadowRoot(el: Element): ShadowRoot | null };
};

const here = path.dirname(fileURLToPath(import.meta.url));
export const EXTENSION_DIR = path.resolve(here, '../dist/chromium-e2e');
export const SITE_A = 'http://127.0.0.1:4180';
export const SITE_B = 'http://localhost:4180';

interface PageStatusLike {
  readonly host: string;
  readonly state: string;
  readonly reason: string;
  readonly muted: boolean | null;
  readonly domEffects: string | null;
  readonly slots: ReadonlyArray<{ readonly petId: string; readonly variant: string }>;
}
export interface TabStatusLike {
  readonly connected: boolean;
  readonly primary: boolean;
  readonly elsewhere: boolean;
  readonly page: PageStatusLike | null;
}

export interface ExtFixture {
  readonly context: BrowserContext;
  readonly sw: Worker;
  readonly extensionId: string;
  /** 扩展自己的页面：用来以 Popup 身份给后台发消息（不含内容脚本，不参与漫游） */
  readonly helper: Page;
  tabIdOf(page: Page): Promise<number>;
  tabStatus(page: Page): Promise<TabStatusLike>;
  command(page: Page, cmd: Record<string, unknown>): Promise<{ ok: boolean; data: unknown; tabId: number | null }>;
  stageHosts(page: Page): Promise<Array<string | null>>;
  /** 舞台里看得见的东西（Shadow 是 closed 的，只有扩展自己的脚本读得到）：每只宠物的画布在哪儿、多不透明，菜单开着的话有哪些项 */
  stage(page: Page): Promise<StageLike>;
  /** 右键点宠物，再一层层点菜单项 */
  menu(page: Page, path: ReadonlyArray<string>): Promise<void>;
  /** 打开管这一页的小窗（当作普通标签页，尺寸同真的小窗） */
  popup(page: Page): Promise<Page>;
}

export interface StageLike {
  readonly pets: ReadonlyArray<{ readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly opacity: number }>;
  readonly menu: ReadonlyArray<{ readonly text: string; readonly checked: boolean; readonly x: number; readonly y: number }>;
}

export const test = base.extend<{ ext: ExtFixture }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright 夹具签名
  ext: async ({}, use) => {
    const userDataDir = mkdtempSync(path.join(tmpdir(), 'pawge-ext-'));
    const context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      locale: 'zh-CN',
      viewport: { width: 1280, height: 800 },
      args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
    });
    const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const extensionId = new URL(sw.url()).host;
    // 后台一醒就去登记引导脚本。登记完以前打开的网页不会有宠物（真的用起来，刚授权时会给已经开着的网页补上）：等登记好了再开网页
    await until(() => sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length), (n) => n > 0, 20_000, 'boot script registered');
    const helper = context.pages()[0] ?? (await context.newPage());
    await helper.goto(`chrome-extension://${extensionId}/popup/popup.html?tab=0`);
    const tabIdOf = async (page: Page): Promise<number> => {
      const url = page.url();
      // 测试代码（不是扩展代码）在测试构建预授予的主机权限下按地址找标签页
      const id = await sw.evaluate(async (u) => {
        const tabs = await chrome.tabs.query({});
        // 没给权限的网页（浏览器自己的页面）看不到地址：测试里只开一个这样的
        return (tabs.find((t) => t.url === u) ?? tabs.find((t) => t.url === undefined))?.id ?? -1;
      }, url);
      if (id < 0) throw new Error(`tab not found: ${url}`);
      return id;
    };
    const send = (msg: Record<string, unknown>): Promise<unknown> => helper.evaluate((m) => chrome.runtime.sendMessage(m), msg);
    const fixture: ExtFixture = {
      context,
      sw,
      extensionId,
      helper,
      tabIdOf,
      tabStatus: async (page) => (await send({ t: 'popup', op: 'tab-status', tabId: await tabIdOf(page) })) as TabStatusLike,
      command: async (page, cmd) => (await send({ t: 'popup', op: 'command', tabId: await tabIdOf(page), cmd })) as { ok: boolean; data: unknown; tabId: number | null },
      stage: async (page) => {
        const tabId = await tabIdOf(page);
        return sw.evaluate(async (id) => {
          const [got] = await chrome.scripting.executeScript({
            target: { tabId: id },
            func: () => {
              const host = document.querySelector('pawge-stage-host');
              const root = host && chrome.dom.openOrClosedShadowRoot(host);
              if (!root) return { pets: [], menu: [] };
              const mid = (el: Element): { x: number; y: number; w: number; h: number } => {
                const b = el.getBoundingClientRect();
                return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height };
              };
              return {
                pets: [...root.querySelectorAll('.pawge-slot')].map((slot) => {
                  const body = slot.querySelector('canvas');
                  // display: none 的舞台量出来是 0×0
                  return { ...(body ? mid(body) : { x: 0, y: 0, w: 0, h: 0 }), opacity: Number(getComputedStyle(slot).opacity) };
                }),
                menu: [...root.querySelectorAll('.pawge-menuitem')].map((el) => ({ ...mid(el), text: el.querySelector('.pawge-menuitem-label')?.textContent ?? '', checked: el.getAttribute('aria-checked') === 'true' })).filter((i) => i.w > 0),
              };
            },
          });
          return got?.result ?? { pets: [], menu: [] };
        }, tabId);
      },
      menu: async (page, steps) => {
        await page.bringToFront();
        // 宠物可能正在走：没点中就照它现在的位置再点一次
        await until(async () => {
          const pet = (await fixture.stage(page)).pets[0];
          if (!pet) return false;
          await page.mouse.click(pet.x, pet.y + pet.h * 0.1, { button: 'right' });
          await page.waitForTimeout(300);
          return (await fixture.stage(page)).menu.length > 0;
        }, Boolean, 20_000, 'pet menu');
        for (const text of steps) {
          const item = await until(async () => (await fixture.stage(page)).menu.filter((i) => i.text === text).at(-1), (i) => i !== undefined, 5000, `menu item ${text}`);
          if (item) await page.mouse.click(item.x, item.y);
          await page.waitForTimeout(250);
        }
      },
      popup: async (page) => {
        const popup = await context.newPage();
        await popup.setViewportSize({ width: 348, height: 600 });
        await popup.goto(`chrome-extension://${extensionId}/popup/popup.html?tab=${String(await tabIdOf(page))}`);
        await expect(popup.getByTestId('status')).not.toBeEmpty();
        return popup;
      },
      stageHosts: (page) => page.evaluate(() => [...document.querySelectorAll('pawge-stage-host')].map((el) => el.getAttribute('data-pawge-origin'))),
    };
    await use(fixture);
    await context.close();
  },
});

export const expect = test.expect;

/** 轮询直到条件成立 */
export async function until<T>(fn: () => Promise<T>, ok: (v: T) => boolean, timeoutMs = 20_000, label = 'condition'): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T | undefined;
  for (;;) {
    try {
      last = await fn();
      if (ok(last)) return last;
    } catch {
      // 页面或后台暂时不可用，继续等
    }
    if (Date.now() > deadline) throw new Error(`timeout waiting for ${label}: ${JSON.stringify(last)}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

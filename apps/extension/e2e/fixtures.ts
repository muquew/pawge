import { chromium, test as base, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 在扩展上下文（后台、扩展页面）里求值的函数用到的那一点 API */
declare const chrome: {
  readonly tabs: { query(q: object): Promise<Array<{ readonly id?: number; readonly url?: string }>> };
  readonly runtime: { sendMessage(m: unknown): Promise<unknown> };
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
    const helper = context.pages()[0] ?? (await context.newPage());
    await helper.goto(`chrome-extension://${extensionId}/popup/popup.html?tab=0`);
    const tabIdOf = async (page: Page): Promise<number> => {
      const url = page.url();
      // 测试代码（不是扩展代码）在测试构建预授予的主机权限下按地址找标签页
      const id = await sw.evaluate(async (u) => {
        const tabs = await chrome.tabs.query({});
        return tabs.find((t) => t.url === u)?.id ?? -1;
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

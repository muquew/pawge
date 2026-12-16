import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, Page } from '@playwright/test';
import { rolldown } from 'rolldown';

let bundled: Promise<string> | null = null;

/** 把夹具打包成 IIFE（按 @pawge/source 条件直接解析各包源码） */
export function fixtureBundle(): Promise<string> {
  bundled ??= (async () => {
    const build = await rolldown({
      input: fileURLToPath(new URL('./fixture-entry.ts', import.meta.url)),
      resolve: { conditionNames: ['@pawge/source', 'import', 'default'] },
      platform: 'browser',
    });
    const { output } = await build.generate({ format: 'iife' });
    await build.close();
    return output[0].code;
  })();
  return bundled;
}

/**
 * Web Locks 只在安全上下文可用，127.0.0.1 属于安全上下文。用真实本地服务器而不是路由拦截：
 * 请求拦截会让 Chromium 把页面排除在往返缓存之外，无法断言 pageshow.persisted。
 */
let server: Promise<string> | null = null;

export function host(): Promise<string> {
  server ??= fixtureBundle().then(
    (code) =>
      new Promise<string>((resolve) => {
        const s: Server = createServer((req, res) => {
          const path = new URL(req.url ?? '/', 'http://x').pathname;
          res.setHeader('content-type', 'text/html; charset=utf-8');
          if (path === '/away.html') {
            res.end('<!doctype html><title>away</title><p>away</p>');
            return;
          }
          res.end(`<!doctype html><html><head><meta charset="utf-8"><title>tab</title></head><body><p>pawge presence e2e</p><script>${code}</script></body></html>`);
        });
        s.listen(0, '127.0.0.1', () => {
          resolve(`http://127.0.0.1:${String((s.address() as AddressInfo).port)}`);
        });
        s.unref();
      }),
  );
  return server;
}

/** 统计页面注册的 unload / beforeunload 监听（蓝图 6.2：不得注册，以免破坏往返缓存） */
const COUNT_UNLOAD = `
window.__unloadListeners = 0;
const add = EventTarget.prototype.addEventListener;
EventTarget.prototype.addEventListener = function (type, ...rest) {
  if (type === 'unload' || type === 'beforeunload') window.__unloadListeners++;
  return add.call(this, type, ...rest);
};`;

export async function routeHost(context: BrowserContext): Promise<void> {
  await host();
  await context.addInitScript(COUNT_UNLOAD);
}

export async function openTab(context: BrowserContext, tab: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${await host()}/index.html?tab=${tab}`);
  await page.waitForFunction(() => typeof window.__e2e === 'object');
  return page;
}

export function isPrimary(page: Page): Promise<boolean> {
  return page.evaluate(() => window.__e2e.presence.isPrimaryActive);
}

import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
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
    const chunk = output[0];
    return chunk.code;
  })();
  return bundled;
}

export const NONCE = 'pawge-e2e-nonce';
export const HOST = 'http://host.pawge.test';
export const OTHER = 'http://other.pawge.test';

/** 严格 CSP + Trusted Types（蓝图 11.4）：只放行带 nonce 的脚本与样式 */
export const STRICT_CSP: string = `default-src 'none'; script-src 'nonce-${NONCE}'; style-src 'nonce-${NONCE}'; img-src 'self'; frame-src ${OTHER}; require-trusted-types-for 'script'; trusted-types 'none'`;

export interface PageOptions {
  readonly csp?: boolean;
  readonly body?: string;
}

const DEFAULT_BODY = `
<h1 id="title">Pawge stage e2e</h1>
<p id="text">The quick brown fox jumps over the lazy dog. Select me to check that text selection still works.</p>
<button id="btn">Host button</button>
<iframe id="frame" src="${OTHER}/frame.html"></iframe>
<div id="tall"></div>`;

/** 打开夹具页：主文档与跨域 iframe 都由路由拦截返回 */
export async function openFixture(page: Page, opts: PageOptions = {}): Promise<{ violations: () => Promise<string[]> }> {
  const code = await fixtureBundle();
  await page.route(`${OTHER}/**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><p>cross-origin frame</p></body></html>' }),
  );
  await page.route(`${HOST}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: opts.csp === true ? { 'content-security-policy': STRICT_CSP } : {},
      body: `<!doctype html><html><head><meta charset="utf-8"><title>e2e</title>
<style nonce="${NONCE}">body{margin:0}#text{position:absolute;left:300px;top:120px;width:400px;font:16px/1.5 sans-serif}#btn{position:absolute;left:300px;top:60px}#frame{position:absolute;left:300px;top:220px;width:320px;height:200px;border:1px solid #888}#tall{height:3000px}</style>
<script nonce="${NONCE}">
window.__violations=[];window.__host=[];
document.addEventListener('securitypolicyviolation',e=>window.__violations.push(e.violatedDirective+' '+e.blockedURI));
for (const t of ['pointerdown','mousedown','pointerup','mouseup','click','auxclick','contextmenu','touchstart'])
  document.addEventListener(t,e=>window.__host.push(t),true);
</script></head><body>${opts.body ?? DEFAULT_BODY}
<script nonce="${NONCE}">${code}</script></body></html>`,
    }),
  );
  await page.goto(`${HOST}/index.html`);
  await page.waitForFunction(() => window.__pawge.frames > 2);
  return { violations: () => page.evaluate(() => (window as unknown as { __violations: string[] }).__violations) };
}

export function hostEvents(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __host: string[] }).__host);
}

export function logTypes(page: Page): Promise<string[]> {
  return page.evaluate(() => window.__pawge.log.map((e) => e.type));
}

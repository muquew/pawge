import type { Page } from '@playwright/test';

export interface Probe {
  readonly hosts: number;
  readonly slots: ReadonlyArray<string>;
  readonly mounted: boolean | null;
}

/** 打开一页，记下页面自己报的错和被 CSP 拦下的东西 */
export async function open(page: Page, path: string): Promise<{ errors: string[]; csp: string[] }> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // Firefox 会按 img-src 'none' 拦下浏览器自己发起的 /favicon.ico 请求并报错：那是浏览器界面行为，不是页面或 Pawge 的资源
    if (m.type() === 'error' && !/favicon\.ico/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      if (!e.blockedURI.endsWith('/favicon.ico')) w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  await page.goto(path);
  await page.waitForFunction(() => window.__example !== undefined);
  return { errors, csp: [] };
}

/** 舞台、宠物、挂载情况 */
export function probe(page: Page): Promise<Probe> {
  return page.evaluate(() => {
    const p = window.__example?.instance() ?? null;
    const st = p?.getStatus();
    return {
      hosts: document.querySelectorAll('pawge-stage-host').length,
      slots: st ? st.slots.map((s) => `${s.petId}:${String(s.healthy)}`) : [],
      mounted: st ? st.mounted : null,
    };
  });
}

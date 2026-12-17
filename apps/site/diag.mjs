// 临时诊断：用真实 e2e 服务器，逐项打开 Playwright test 的上下文选项
import { spawn } from 'node:child_process';
import { firefox, webkit, devices } from '@playwright/test';
const srv = spawn(process.execPath, ['e2e/server.mjs', '4191'], { stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 1500));
const base = { 'Desktop Firefox': devices['Desktop Firefox'], 'Desktop Safari': devices['Desktop Safari'] };
const variants = {
  plain: () => ({}),
  device: (d) => ({ ...d }),
  deviceNoUA: (d) => { const { userAgent: _u, ...r } = d; return r; },
  deviceDSF: (d) => ({ deviceScaleFactor: d.deviceScaleFactor }),
  deviceMobileFlags: (d) => ({ isMobile: d.isMobile, hasTouch: d.hasTouch }),
  ua: (d) => ({ userAgent: d.userAgent }),
  baseURL: () => ({ baseURL: 'http://127.0.0.1:4191' }),
  locale: () => ({ locale: 'zh-CN' }),
  viewport: () => ({ viewport: { width: 1280, height: 800 } }),
  full: (d) => ({ ...d, baseURL: 'http://127.0.0.1:4191', viewport: { width: 1280, height: 800 }, locale: 'zh-CN' }),
};
for (const [bn, bt, dn] of [['firefox', firefox, 'Desktop Firefox'], ['webkit', webkit, 'Desktop Safari']]) {
  const b = await bt.launch();
  for (const [vn, vf] of Object.entries(variants)) {
    const ctx = await b.newContext(vf(base[dn]));
    const page = await ctx.newPage();
    const navs = [];
    page.on('framenavigated', (fr) => { if (fr === page.mainFrame()) navs.push(fr.url()); });
    page.on('request', (r) => navs.push(`req ${r.url().replace('http://127.0.0.1:4191', '')}`));
    const t0 = Date.now();
    let res;
    try { await page.goto('http://127.0.0.1:4191/zh/docs/start/', { timeout: 10000 }); res = 'ok'; } catch (e) { res = 'ERR ' + e.message.split('\n')[0].slice(0, 120); }
    console.log(`DIAG ${bn.padEnd(8)} ${vn.padEnd(18)} ${Date.now() - t0}ms ${res} ${JSON.stringify(navs).slice(0, 400)}`);
    await ctx.close();
  }
  await b.close();
}
srv.kill();

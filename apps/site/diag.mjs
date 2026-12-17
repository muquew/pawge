// 临时诊断：Firefox / WebKit 对站点 e2e 服务器响应头的反应
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve, extname } from 'node:path';
import { firefox, webkit, chromium } from '@playwright/test';
const ROOT = resolve(process.argv[2]);
const CSP_FULL = "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; require-trusted-types-for 'script'; trusted-types 'none'";
const CSP_NOTT = "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const variants = {
  full: { 'content-security-policy': CSP_FULL, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' },
  nocsp: { 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' },
  nott: { 'content-security-policy': CSP_NOTT, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' },
  nocache: { 'content-security-policy': CSP_FULL, 'x-content-type-options': 'nosniff' },
  bare: {},
};
let port = 4300;
const log = [];
for (const [name, headers] of Object.entries(variants)) {
  const p = port++;
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    log.push(`${name} ${req.method} ${u.pathname}`);
    let f = join(ROOT, decodeURIComponent(u.pathname));
    try { if ((await stat(f)).isDirectory()) f = join(f, 'index.html'); const b = await readFile(f); res.writeHead(200, { 'content-type': T[extname(f)] ?? 'application/octet-stream', ...headers }); res.end(b); }
    catch { res.writeHead(404); res.end('nf'); }
  }).listen(p, '127.0.0.1');
  for (const [bn, bt] of [['firefox', firefox], ['webkit', webkit], ['chromium', chromium]]) {
    for (const js of [true, false]) {
      const b = await bt.launch();
      const ctx = await b.newContext({ javaScriptEnabled: js, locale: 'zh-CN' });
      const page = await ctx.newPage();
      const navs = [];
      page.on('framenavigated', (fr) => { if (fr === page.mainFrame()) navs.push(fr.url()); });
      page.on('console', (m) => navs.push(`console ${m.type()}: ${m.text().slice(0, 160)}`));
      const t0 = Date.now();
      let res;
      try { await page.goto(`http://127.0.0.1:${p}/zh/docs/start/`, { timeout: 15000 }); res = 'ok'; } catch (e) { res = 'ERR ' + e.message.split('\n')[0].slice(0, 160); }
      console.log(`${name.padEnd(8)} ${bn.padEnd(9)} js=${js} ${Date.now() - t0}ms ${res} navs=${JSON.stringify(navs)}`);
      await b.close();
    }
  }
  srv.close();
}
console.log(log.slice(0, 200).join('\n'));

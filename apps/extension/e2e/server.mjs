// @ts-check
/**
 * 扩展端到端测试页：普通文章页、单屏应用页、站长已装 SDK 的页、站长 SDK 晚到的页、声明 meta off 的页。
 * 同一端口经 127.0.0.1 与 localhost 访问即为两个不同的站点。
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const port = Number(process.argv[2] ?? 4180);

const article = (extraHead = '', extraBody = '') => `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><title>Pawge 扩展测试页</title>${extraHead}
<link rel="stylesheet" href="/page.css"></head>
<body>
<header class="bar"><h1>跨站漫游测试</h1><nav><button>首页</button><button>文章</button><button>关于</button></nav></header>
<main>
${Array.from({ length: 6 }, (_, i) => `<article class="card"><h2>第 ${i + 1} 节</h2><p>${'书页之间夹着一张会走路的书签。'.repeat(6)}</p><button>收藏</button></article>`).join('\n')}
</main>
${extraBody}
</body></html>`;

const CSS = `body{margin:0;font:16px/1.6 system-ui,sans-serif;background:#faf7f2;color:#333}
.bar{display:flex;justify-content:space-between;align-items:center;padding:12px 24px;background:#fff;border-bottom:1px solid #ddd}
main{max-width:760px;margin:24px auto;padding:0 16px}
.card{background:#fff;border:1px solid #e5ded5;border-radius:12px;padding:16px 20px;margin:0 0 28px}
button{font:inherit;padding:4px 12px;border-radius:8px;border:1px solid #ccc;background:#fff}`;

/** 单屏应用：一块画布占满窗口（表格、地图、画图工具那样） */
const APP = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><title>Pawge 扩展测试应用</title><link rel="stylesheet" href="/app.css"></head>
<body><div class="top"><button>文件</button><button>编辑</button></div><canvas></canvas></body></html>`;

const APP_CSS = `html,body{margin:0;height:100%;overflow:hidden}.top{height:44px;background:#1a73e8}canvas{display:block;width:100vw;height:calc(100vh - 44px);background:#eef}`;

const LATE_SDK = `setTimeout(() => { const s = document.createElement('script'); s.src = '/pawge.iife.js'; s.dataset.pets = 'chameleon'; document.head.append(s); }, 2500);`;

/** @type {Record<string, () => [string, string]>} */
const routes = {
  '/page.html': () => ['text/html', article()],
  '/app.html': () => ['text/html', APP],
  '/app.css': () => ['text/css', APP_CSS],
  '/meta-off.html': () => ['text/html', article('<meta name="pawge" content="off">')],
  '/site-sdk.html': () => ['text/html', article('<script src="/pawge.iife.js" data-pets="chameleon" defer></script>')],
  '/site-sdk-late.html': () => ['text/html', article('', '<script src="/late.js"></script>')],
  '/late.js': () => ['text/javascript', LATE_SDK],
  '/page.css': () => ['text/css', CSS],
  '/pawge.iife.js': () => ['text/javascript', readFileSync(require.resolve('@pawge/sdk/iife'), 'utf8')],
  '/pawge-chameleon.js': () => ['text/javascript', readFileSync(join(dirname(require.resolve('@pawge/sdk/iife')), 'pawge-chameleon.js'), 'utf8')],
};

http
  .createServer((req, res) => {
    const route = routes[(req.url ?? '/').split('?')[0] ?? '/'];
    if (!route) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }
    const [type, body] = route();
    res.setHeader('Content-Type', `${type}; charset=utf-8`);
    res.end(body);
  })
  .listen(port);

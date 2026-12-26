// @ts-check
/**
 * 端到端测试用的静态服务器：按目录索引提供 dist/，并以响应头下发与页面 <meta> 相同的 CSP，
 * 让 Trusted Types 等只能经响应头生效的指令也被真实执行（GitHub Pages 只能用 meta，二者取交集）。
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../dist/', import.meta.url)));
const PORT = Number(process.argv[2] ?? 4185);
const CSP =
  "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; require-trusted-types-for 'script'; trusted-types 'none'";
/** @type {Record<string, string>} */
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.zip': 'application/zip',
  '.sha256': 'text/plain; charset=utf-8',
  '.json': 'application/json',
};

/** @param {string} urlPath */
async function locate(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '');
  let file = join(ROOT, clean);
  if (!file.startsWith(ROOT)) return null;
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    await stat(file);
    return file;
  } catch {
    return null;
  }
}

createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const file = await locate(url.pathname);
    if (file === null) {
      // GitHub Pages 也是这样：不认识的地址都给 404.html
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP });
      res.end(await readFile(join(ROOT, '404.html')));
      return;
    }
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'content-security-policy': CSP,
      'x-content-type-options': 'nosniff',
      // 带哈希的文件照线上缓存：样式表要是每页都重新下载，Chrome 偶尔会赶不上跨页过渡，还报一条页面错误
      'cache-control': url.pathname.startsWith('/assets/') ? 'max-age=600' : 'no-store',
    });
    res.end(body);
  })();
}).listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`site e2e server on http://127.0.0.1:${String(PORT)}/\n`);
});

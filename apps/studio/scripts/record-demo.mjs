// @ts-check
/**
 * 录 README 演示动图（.github/assets/demo.webp，docs/BRAND.md 第 7 节）：两只旗舰宠物在 demo.html 这篇普通文章上表演。
 * 先 `pnpm --filter @pawge/studio build`，再 `node apps/studio/scripts/record-demo.mjs`（需要 ffmpeg 与带 Pillow 的 python3）。
 * 用 Playwright 录真实时间的视频，ffmpeg 抽成 12 fps、800×450 的帧，再用 Pillow 编成只存帧间差异的循环 WebP（约 3 MB）。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(HERE, '../dist');
const OUT = resolve(HERE, '../../../.github/assets/demo.webp');

/** 剧本：[宠物序号, 技能, 目标选择器]，依次点播，每段等技能结束 */
const SCRIPT = /** @type {Array<[number, string, string]>} */ ([
  [1, 'tongue-glyph', '#demo-title'],
  [0, 'stamp', '#demo-card-2'],
  [1, 'badge-carry', '#demo-save'],
  [0, 'magnifier', '#demo-code'],
  [0, 'pluck-glyph', '#demo-card-2 h2'],
  [0, 'fold-corner', '#demo-card-1'],
]);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };
const server = createServer(async (req, res) => {
  const path = join(DIST, decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/'));
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[/** @type {keyof typeof TYPES} */ (extname(path))] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
const addr = server.address();
const port = typeof addr === 'object' && addr ? addr.port : 0;
const dir = mkdtempSync(join(tmpdir(), 'pawge-demo-'));
const browser = await chromium.launch();
const size = { width: 960, height: 540 };
/** @type {number} */
let t0;
try {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, recordVideo: { dir, size } });
  const page = await context.newPage();
  const start = Date.now();
  await page.goto(`http://127.0.0.1:${String(port)}/demo.html`);
  await page.waitForFunction(() => globalThis.window.__pawgeStudio !== undefined);
  await page.evaluate(() => globalThis.window.__pawgeStudio?.ready);
  // 让宠物先落地、打完招呼，再从这里开始截取
  await page.waitForTimeout(12000);
  t0 = (Date.now() - start) / 1000;
  for (const [pet, skill, sel] of SCRIPT) {
    const r = await page.evaluate(
      async ([pet, skill, sel]) => {
        const s = globalThis.window.__pawgeStudio;
        if (!s) return 'no studio';
        const slot = [...s.pets.keys()][Number(pet)] ?? '';
        const el = globalThis.document.querySelector(String(sel));
        const end = s.nextSkillEnd(slot, 20_000, String(skill));
        if (!el || !s.castSkill(slot, String(skill), el)) return 'rejected';
        return (await end)?.stage ?? 'timeout';
      },
      [pet, skill, sel],
    );
    console.log(`${skill} → ${r}`);
    await page.waitForTimeout(1500);
  }
  await page.waitForTimeout(1500);
  await context.close();
} finally {
  await browser.close();
  server.close();
}
const webm = readdirSync(dir).find((f) => f.endsWith('.webm'));
if (!webm) throw new Error('no video');
const frames = join(dir, 'frames');
mkdirSync(frames);
execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t0), '-t', '40', '-i', join(dir, webm), '-vf', 'fps=12,scale=800:450:flags=lanczos', join(frames, '%04d.png')]);
const PY = `import glob, sys
from PIL import Image
fs = sorted(glob.glob(sys.argv[1] + '/*.png'))
ims = [Image.open(f).convert('RGB') for f in fs]
ims[0].save(sys.argv[2], save_all=True, append_images=ims[1:], duration=83, loop=0, quality=70, method=4)`;
execFileSync('python3', ['-I', '-c', PY, frames, OUT]);
if (process.env['PAWGE_KEEP_VIDEO'] === undefined) rmSync(dir, { recursive: true, force: true });
else console.log(join(dir, webm), t0);
console.log(`.github/assets/demo.webp`);

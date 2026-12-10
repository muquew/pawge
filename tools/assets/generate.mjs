/**
 * Pawge 品牌视觉资产统一生成脚本（零第三方依赖）
 *
 * 产出位置：仓库根目录 assets/（或传入自定义输出目录）
 * - 三色官方 Logo SVG：pawge-logo-dark.svg / pawge-logo-cream.svg / pawge-logo-coral.svg
 * - 站点 Favicon：favicon.svg / favicon-32x32.png / favicon-16x16.png
 * - README 横版头图：readme-banner-light.svg / readme-banner-dark.svg
 * - 社交分享预览图（1280×640）：social-preview-en.png / social-preview-zh.png
 *
 * 用法：
 *   node tools/assets/generate.mjs              # 默认生成全套 SVG + PNG 到 assets/
 *   node tools/assets/generate.mjs --svg-only   # 仅生成纯矢量 SVG（无浏览器环境可用）
 *   node tools/assets/generate.mjs <out-dir>    # 输出到指定目录
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT_DIR } from '../lib/paths.mjs';

export const BRAND_COLORS = Object.freeze({
  ink: '#3C3633',
  coral: '#EA6B58',
  cream: '#FEF1E9',
  paper: '#FFF9F2',
});

export const LOGO_VARIANTS = Object.freeze({
  dark:  { bg: BRAND_COLORS.ink,   pet: BRAND_COLORS.paper, barFill: BRAND_COLORS.ink,   barStroke: BRAND_COLORS.paper, eye: BRAND_COLORS.ink,   dot: '#6B6560' },
  cream: { bg: BRAND_COLORS.cream, pet: BRAND_COLORS.ink,   barFill: BRAND_COLORS.paper, barStroke: BRAND_COLORS.ink,   eye: BRAND_COLORS.paper, dot: '#CFC8C0' },
  coral: { bg: BRAND_COLORS.coral, pet: BRAND_COLORS.paper, barFill: BRAND_COLORS.paper, barStroke: BRAND_COLORS.paper, eye: BRAND_COLORS.ink,   dot: '#E8D9CF' },
});

function buildLogoInner({ bg, pet, barFill, barStroke, eye, dot }) {
  return [
    `<rect width="100" height="100" rx="23" fill="${bg}"/>`,
    `<path d="M28.5 59 Q26.5 42 35 35.5 L32.8 23.5 Q32.6 20.4 36 22.2 L44.8 30.2 Q50 28.6 55.2 30.2 L64 22.2 Q67.4 20.4 67.2 23.5 L65 35.5 Q73.5 42 71.5 59 Q71.5 65 50 65 Q28.5 65 28.5 59 Z" fill="${pet}"/>`,
    `<ellipse cx="42.8" cy="50.5" rx="2.7" ry="4" fill="${eye}"/><ellipse cx="57.2" cy="50.5" rx="2.7" ry="4" fill="${eye}"/>`,
    `<rect x="13" y="60" width="74" height="24" rx="8" fill="${barFill}" stroke="${barStroke}" stroke-width="3.4"/>`,
    `<circle cx="22.5" cy="70" r="2.8" fill="${BRAND_COLORS.coral}"/>`,
    `<circle cx="31.5" cy="70" r="2.8" fill="${dot}"/>`,
    `<circle cx="40.5" cy="70" r="2.8" fill="${dot}"/>`,
    `<path d="M33.5 60 v6.5 a5.25 5.25 0 0 0 10.5 0 V60 z" fill="${pet}"/>`,
    `<path d="M56 60 v6.5 a5.25 5.25 0 0 0 10.5 0 V60 z" fill="${pet}"/>`,
  ].join('\n');
}

export function renderLogoSvg(variantName) {
  const opts = LOGO_VARIANTS[variantName];
  if (!opts) throw new Error(`Unknown logo variant: ${variantName}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n${buildLogoInner(opts)}\n</svg>\n`;
}

export function renderBannerSvg(theme) {
  const isDark = theme === 'dark';
  const cardBg = isDark ? BRAND_COLORS.ink : BRAND_COLORS.cream;
  const border = isDark ? '#574F4B' : '#E8D9CF';
  const textFill = isDark ? BRAND_COLORS.paper : BRAND_COLORS.ink;
  const inner = buildLogoInner(LOGO_VARIANTS.coral)
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 180" width="880" height="180" role="img" aria-label="Pawge">
  <rect x="1" y="1" width="878" height="178" rx="24" fill="${cardBg}" stroke="${border}" stroke-width="1.5"/>
  <g transform="translate(284, 38) scale(1.04)">
${inner}
  </g>
  <text x="416" y="109" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="60" font-weight="800" letter-spacing="-1.6" fill="${textFill}">Pawge</text>
</svg>
`;
}

function buildSocialHtml(lang) {
  const tagline = lang === 'en'
    ? 'Turn any webpage into its little world.'
    : '把整张网页，变成它的小世界。';
  const darkLogoSvg = renderLogoSvg('dark');
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1280px;
    height: 640px;
    overflow: hidden;
    font-family: "HarmonyOS Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    background: #FFF9F2;
    color: #3C3633;
    -webkit-font-smoothing: antialiased;
  }
  .canvas {
    position: relative;
    width: 1280px;
    height: 640px;
    background-color: #FFF9F2;
    background-image:
      radial-gradient(circle at 82% 20%, rgba(234, 107, 88, 0.12) 0%, rgba(234, 107, 88, 0) 46%),
      radial-gradient(circle at 18% 84%, rgba(254, 241, 233, 0.95) 0%, rgba(254, 241, 233, 0) 56%),
      radial-gradient(#E3D3C7 1.35px, transparent 1.35px);
    background-size: 100% 100%, 100% 100%, 28px 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 88px;
  }
  .top-rule {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 8px;
    background: #EA6B58;
  }
  .lockup {
    display: flex;
    align-items: center;
    gap: 56px;
    max-width: 1060px;
  }
  .logo-wrap {
    width: 224px;
    height: 224px;
    flex-shrink: 0;
    border-radius: 52px;
    box-shadow: 0 22px 48px rgba(60, 54, 51, 0.16);
  }
  .logo-wrap svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .copy {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }
  .accent-bar {
    width: 56px;
    height: 6px;
    border-radius: 99px;
    background: #EA6B58;
    margin-bottom: 22px;
  }
  h1 {
    font-size: 108px;
    font-weight: 800;
    line-height: 0.96;
    letter-spacing: -0.04em;
    color: #3C3633;
  }
  .tagline {
    margin-top: 20px;
    font-size: 34px;
    font-weight: 500;
    line-height: 1.35;
    letter-spacing: -0.01em;
    color: #5E554F;
    white-space: nowrap;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="top-rule"></div>
    <div class="lockup">
      <div class="logo-wrap">${darkLogoSvg}</div>
      <div class="copy">
        <span class="accent-bar"></span>
        <h1>Pawge</h1>
        <p class="tagline">${tagline}</p>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildFaviconHtml(size) {
  const svg = renderLogoSvg('coral').replace('<svg ', `<svg width="${size}" height="${size}" style="display:block;" `);
  return `<!doctype html><html><body style="margin:0;padding:0;background:transparent;width:${size}px;height:${size}px;overflow:hidden;">${svg}</body></html>`;
}

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || null;
}

function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();

    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          ws.close();
        },
      });
    });

    ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (!msg.id) return;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.rej(new Error(`${msg.error.message || 'CDP error'}`));
      else entry.res(msg.result);
    });

    ws.addEventListener('error', (err) => reject(err));
  });
}

async function launchChromeForCdp() {
  const chromePath = findChromeExecutable();
  if (!chromePath) return null;
  const userDataDir = mkdtempSync(path.join(tmpdir(), 'pawge-assets-'));
  const proc = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  const wsBrowserUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Chrome startup timeout: ${stderr}`)), 12000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}): ${stderr}`));
    });
  });

  const portMatch = wsBrowserUrl.match(/^ws:\/\/[^:/]+:(\d+)/);
  const targetsRes = await fetch(`http://127.0.0.1:${portMatch[1]}/json/list`);
  const targets = await targetsRes.json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  const client = await createCdpClient(pageTarget.webSocketDebuggerUrl);

  return {
    client,
    async captureHtml(html, outFile, width, height, transparent = false) {
      const htmlPath = path.join(userDataDir, path.basename(outFile) + '.html');
      writeFileSync(htmlPath, html, 'utf8');
      await client.send('Emulation.setDeviceMetricsOverride', {
        width: Math.max(width, 64),
        height: Math.max(height, 64),
        deviceScaleFactor: 1,
        mobile: false,
      });
      await client.send('Emulation.setDefaultBackgroundColorOverride', transparent
        ? { color: { r: 0, g: 0, b: 0, a: 0 } }
        : {});
      await client.send('Page.enable');
      await client.send('Page.navigate', { url: pathToFileURL(htmlPath).href });
      await new Promise((r) => setTimeout(r, 150));
      const { data } = await client.send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y: 0, width, height, scale: 1 },
        fromSurface: true,
      });
      writeFileSync(outFile, Buffer.from(data, 'base64'));
    },
    close() {
      try { client.close(); } catch (_) {}
      try { proc.kill(); } catch (_) {}
      setTimeout(() => {
        try { rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
      }, 300);
    },
  };
}

async function main() {
  const args = process.argv.slice(2);
  const svgOnly = args.includes('--svg-only');
  const requirePng = args.includes('--require-png');
  const positional = args.filter((a) => !a.startsWith('--'));
  const outDir = positional[0] ? path.resolve(positional[0]) : path.join(ROOT_DIR, 'assets');

  mkdirSync(outDir, { recursive: true });

  const svgFiles = [
    ['pawge-logo-dark.svg', renderLogoSvg('dark')],
    ['pawge-logo-cream.svg', renderLogoSvg('cream')],
    ['pawge-logo-coral.svg', renderLogoSvg('coral')],
    ['favicon.svg', renderLogoSvg('coral')],
    ['readme-banner-light.svg', renderBannerSvg('light')],
    ['readme-banner-dark.svg', renderBannerSvg('dark')],
  ];

  for (const [name, content] of svgFiles) {
    const dest = path.join(outDir, name);
    writeFileSync(dest, content, 'utf8');
    console.log('wrote', path.relative(ROOT_DIR, dest));
  }

  if (svgOnly) return;

  const chrome = await launchChromeForCdp();
  if (!chrome) {
    const msg = '未检测到本地 Chrome/Edge，已跳过 PNG 光栅化（SVG 均已最新生成）。可通过 CHROME_PATH 指定浏览器可执行文件路径。';
    if (requirePng) throw new Error(msg);
    console.warn(`[warn] ${msg}`);
    return;
  }

  try {
    await chrome.captureHtml(buildFaviconHtml(32), path.join(outDir, 'favicon-32x32.png'), 32, 32, true);
    console.log('wrote', path.relative(ROOT_DIR, path.join(outDir, 'favicon-32x32.png')));
    await chrome.captureHtml(buildFaviconHtml(16), path.join(outDir, 'favicon-16x16.png'), 16, 16, true);
    console.log('wrote', path.relative(ROOT_DIR, path.join(outDir, 'favicon-16x16.png')));
    await chrome.captureHtml(buildSocialHtml('en'), path.join(outDir, 'social-preview-en.png'), 1280, 640, false);
    console.log('wrote', path.relative(ROOT_DIR, path.join(outDir, 'social-preview-en.png')));
    await chrome.captureHtml(buildSocialHtml('zh'), path.join(outDir, 'social-preview-zh.png'), 1280, 640, false);
    console.log('wrote', path.relative(ROOT_DIR, path.join(outDir, 'social-preview-zh.png')));
  } finally {
    chrome.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

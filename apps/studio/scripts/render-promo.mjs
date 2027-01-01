// @ts-check
/**
 * 渲染架构图（中英、深浅）和 Pet Studio 截图（docs/BRAND.md 第 7 节）。README 的画面、转发链接时带出来的图见 render-readme.mjs。
 * 先 `pnpm --filter @pawge/studio build`，再 `node apps/studio/scripts/render-promo.mjs`。
 * 字体与官网相同：拉丁 Bricolage Grotesque，中文得意黑（docs/SITE_DESIGN.md）。
 * 中文正文：与 render-readme.mjs 一样，设 `PAWGE_FILM_SANS_ZH=<Noto Sans SC 可变字体路径>` 时用它顶替苹方，
 * 否则 Linux 上只有点阵黑体和伪粗体，中文发糊发重。
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(HERE, '../dist');
const REPO = resolve(HERE, '../../..');
const font = async (/** @type {string} */ rel) => (await readFile(join(REPO, rel))).toString('base64');
const SANS_ZH = process.env['PAWGE_FILM_SANS_ZH'];
const FONTS = `@font-face{font-family:"Bricolage Grotesque";font-weight:400 800;src:url(data:font/woff2;base64,${await font('apps/site/public/fonts/bricolage-latin.woff2')}) format("woff2")}
@font-face{font-family:"Smiley Sans";font-weight:400;src:url(data:font/woff2;base64,${await font('apps/site/fonts/SmileySans-Oblique.src.woff2')}) format("woff2")}`;
/** Studio 截图：入场后第几秒点播荧光笔、吐舌；变色龙“拽”这个动作累计到第几帧拍（一下比一下使劲，到这时按钮已经被拽歪） */
const STUDIO_HIGHLIGHT_SEC = 9;
const STUDIO_TONGUE_SEC = 14;
const STUDIO_PULL_FRAMES = 50;

/** 与官网同一套令牌（apps/site/src/styles/site.css） */
const THEMES = {
  light: { bg: '#ffffff', panel: '#f4f3f0', ink: '#16130f', ink3: '#736c62', rule2: '#cfc9bf', mark: '#ffe14a', kernel: '#16130f', onKernel: '#ffffff' },
  dark: { bg: '#0f0e0c', panel: '#171512', ink: '#f3f0ea', ink3: '#9b9488', rule2: '#3d3934', mark: '#f2d33a', kernel: '#f3f0ea', onKernel: '#0f0e0c' },
};
/** @typedef {keyof typeof THEMES} Theme */
/** @typedef {'en' | 'zh'} Lang */

// 字体名用单引号：这些串会被塞进 style="…" 属性
const SANS = "'Bricolage Grotesque','PingFang SC','Noto Sans CJK SC','WenQuanYi Zen Hei',sans-serif";
const MONO = "ui-monospace,'SF Mono','DejaVu Sans Mono',Menlo,Consolas,monospace";

/** @param {Theme} theme */
function css(theme) {
  const c = THEMES[theme];
  return `${FONTS}
  *{box-sizing:border-box;margin:0}
  body{width:var(--w);height:var(--h);overflow:hidden;background:${c.bg};color:${c.ink};font-family:${SANS};position:relative;-webkit-font-smoothing:antialiased}
  .abs{position:absolute}`;
}

const ARCH_H = 626;
const ARCH = {
  en: {
    host: ['Host', 'Your web page', 'Headings, cards, buttons, sticky bars, scrollers, Shadow DOM, dialogs. Never rewritten.'],
    perception: ['@pawge/perception', 'Perception', 'Idle-time scan in an 8 ms budget: platforms, walls, materials, zones to avoid.'],
    core: ['@pawge/core', 'Micro-kernel', 'Slots and the frame pipeline, hot swap, safety rulings, circuit breakers. Knows only the contracts.'],
    pet: ['Any PetModule · @pawge/kit-*', 'A pet', ['Body', 'Motion', 'Brain', 'Render', 'Skills']],
    stage: ['@pawge/stage', 'Stage', 'Shadow DOM layer, pass-through input, frame tiers.'],
    memory: ['@pawge/storage · audio', 'Memory & sound', 'Versioned memory, tab roaming, synthesized voice.'],
    sandbox: ['@pawge/dom-sandbox', 'DOM sandbox', 'Overlays, compositor animation, glyph and region proxies. Exclusive, interruptible, zero residue.'],
    arrows: ['reads geometry, never text', 'drives', 'every effect is a lease', 'borrowed, then rolled back'],
  },
  zh: {
    host: ['宿主', '你的网页', '标题、卡片、按钮、吸顶栏、滚动容器、Shadow DOM、对话框。一个字都不改写。'],
    perception: ['@pawge/perception', '感知', '空闲时扫描，8 毫秒预算：站台、墙、材质、要避开的区域。'],
    core: ['@pawge/core', '微内核', '槽位与帧管线、热替换、安全裁决、熔断。只认契约。'],
    pet: ['任意 PetModule · @pawge/kit-*', '一只宠物', ['躯体', '运动', '大脑', '渲染', '技能']],
    stage: ['@pawge/stage', '舞台', 'Shadow DOM 图层、点击穿透、帧率档位。'],
    memory: ['@pawge/storage · audio', '记忆与声音', '版本化记忆、跨标签页漫游、合成音效。'],
    sandbox: ['@pawge/dom-sandbox', 'DOM 沙箱', '浮层、合成器动画、字形与区域代理。独占、可打断、零残留。'],
    arrows: ['只读几何，不读文字', '驱动', '每个效果都是一次租借', '借用，然后回滚'],
  },
};

/**
 * 架构图（1200 × 626 的版面）：宿主页 → 感知 → 内核 → 宠物 → 沙箱 → 回到宿主页；舞台与记忆挂在内核下面。
 * @param {Theme} theme @param {Lang} lang
 */
function architecture(theme, lang) {
  const c = THEMES[theme];
  const a = ARCH[lang];
  const title = lang === 'zh' ? "400 26px/1.15 'Smiley Sans',sans-serif" : "700 22px/1.15 'Bricolage Grotesque',sans-serif";
  /** @param {number} x @param {number} y @param {number} w @param {number} h @param {[string, string, string | string[]]} box @param {string} style @param {string} [ink] */
  const card = (x, y, w, h, [pkg, name, text], style, ink = c.ink) =>
    `<div class="abs" style="left:${String(x)}px;top:${String(y)}px;width:${String(w)}px;height:${String(h)}px;border-radius:16px;padding:20px 22px;${style};color:${ink}">
      <div style="font:500 12px/1 ${MONO};opacity:.72">${pkg}</div>
      <div style="margin-top:10px;font:${title};letter-spacing:${lang === 'zh' ? '0' : '-.02em'}">${name}</div>
      ${
        Array.isArray(text)
          ? `<div style="display:flex;gap:8px;margin-top:18px">${text.map((t) => `<span style="flex:1;text-align:center;padding:11px 0;border-radius:10px;background:#ffffff;box-shadow:inset 0 0 0 1.5px #16130f;color:#16130f;font:700 15px/1 ${SANS}">${t}</span>`).join('')}</div>`
          : `<p style="margin-top:8px;font:400 14.5px/1.5 ${SANS};opacity:.86;text-wrap:pretty">${text}</p>`
      }</div>`;
  const line = `stroke="${c.ink}" stroke-width="1.6" fill="none" marker-end="url(#arrow)"`;
  const label = (/** @type {number} */ x, /** @type {number} */ y, /** @type {string} */ s, anchor = 'start') =>
    `<text x="${String(x)}" y="${String(y)}" text-anchor="${anchor}" fill="${c.ink3}" style="font:600 13px ${SANS}">${s}</text>`;
  return `${card(40, 36, 1080, 104, a.host, `background:${c.panel}`)}
  ${card(40, 236, 250, 176, a.perception, `box-shadow:inset 0 0 0 1.5px ${c.rule2}`)}
  ${card(340, 236, 280, 176, a.core, `background:${c.kernel}`, c.onKernel)}
  ${card(694, 236, 426, 176, a.pet, `background:${c.mark}`, '#16130f')}
  ${card(40, 462, 270, 134, a.stage, `box-shadow:inset 0 0 0 1.5px ${c.rule2}`)}
  ${card(340, 462, 280, 134, a.memory, `box-shadow:inset 0 0 0 1.5px ${c.rule2}`)}
  ${card(694, 462, 426, 134, a.sandbox, `box-shadow:inset 0 0 0 1.5px ${c.rule2}`)}
  <svg class="abs" style="left:0;top:0" width="1200" height="${String(ARCH_H)}" viewBox="0 0 1200 ${String(ARCH_H)}">
    <defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${c.ink}"/></marker></defs>
    <path d="M150 140 V230" ${line}/>${label(162, 192, a.arrows[0] ?? '')}
    <path d="M290 324 H334" ${line}/>
    <path d="M620 324 H688" ${line}/>${label(656, 312, a.arrows[1] ?? '', 'middle')}
    <path d="M480 412 V434 H175 V456" ${line}/><path d="M480 434 V456" ${line}/>
    <path d="M907 412 V456" ${line}/>${label(919, 440, a.arrows[2] ?? '')}
    <path d="M1120 529 H1160 V88 H1126" ${line}/>${
      lang === 'zh'
        ? [...(a.arrows[3] ?? '')].map((ch, i, all) => label(1174, 308 + (i - (all.length - 1) / 2) * 16 + 5, ch === '，' ? '︐' : ch, 'middle')).join('')
        : `<g transform="rotate(90 1174 308)">${label(1174, 308, a.arrows[3] ?? '', 'middle')}</g>`
    }
  </svg>`;
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.ttf': 'font/ttf' };
const server = createServer(async (req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
  const path = url === '/__sanszh' && SANS_ZH ? SANS_ZH : url === '/__smiley' ? join(REPO, 'apps/site/fonts/SmileySans-Oblique.src.woff2') : join(DIST, url);
  try {
    const body = await readFile(path);
    // 版面是 setContent 出来的（about:blank），跨源取字体要 CORS 头
    res.writeHead(200, { 'content-type': TYPES[/** @type {keyof typeof TYPES} */ (extname(path))] ?? 'application/octet-stream', 'access-control-allow-origin': '*' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
const addr = server.address();
const port = typeof addr === 'object' && addr ? addr.port : 0;
/** 用 Noto Sans SC 顶替苹方（见文件头） */
const SANS_ZH_FACE = SANS_ZH ? `@font-face{font-family:"PingFang SC";font-weight:100 900;font-display:block;src:url(http://127.0.0.1:${String(port)}/__sanszh) format("truetype")}` : '';
// 牧羊犬是三维的，没有显卡的机器上要软件画的 WebGL2
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  /** 输出文件、版面宽高（CSS 像素）、像素比、内容、主题、语言 */
  const jobs = /** @type {Array<[string, number, number, number, string, Theme, Lang]>} */ ([]);
  for (const lang of /** @type {Lang[]} */ (['en', 'zh'])) {
    const suffix = lang === 'en' ? '' : '-zh';
    for (const theme of /** @type {Theme[]} */ (['light', 'dark'])) {
      jobs.push([`.github/assets/architecture${suffix}-${theme}.png`, 1200, ARCH_H, 2, architecture(theme, lang), theme, lang]);
    }
  }
  for (const [out, w, h, dpr, body, theme, lang] of jobs) {
    const shot = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
    await shot.setContent(`<!doctype html><html lang="${lang === 'zh' ? 'zh-CN' : 'en'}"><meta charset="utf-8"><style>${SANS_ZH_FACE}:root{--w:${String(w)}px;--h:${String(h)}px}${css(theme)}</style><body>${body}</body></html>`);
    await shot.evaluate(() => globalThis.document.fonts.ready);
    await shot.screenshot({ path: join(REPO, out) });
    await shot.close();
    console.log(`${out}  ${String(w * dpr)}×${String(h * dpr)}`);
  }
  // Pet Studio：一篇普通随笔（?page=article）上，三只官方宠物都在；时钟定在下午（宠物有作息），随机数定种子。
  // 面板只展开“宠物”一段。入场 9 秒后请书签精灵在导语上划一道荧光笔，14 秒请变色龙吐舌拽“收藏”；
  // 不按秒数拍，而是逐帧看变色龙的动作，舌头粘上按钮、按钮被拽歪的那一帧拍下来（这时引导气泡早已收起）
  const studio = await browser.newPage({ viewport: { width: 1280, height: 880 }, deviceScaleFactor: 2, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const START = new Date('2026-06-20T06:00:00Z').getTime();
  await studio.clock.install({ time: START });
  await studio.clock.pauseAt(START + 1000);
  await studio.addInitScript(() => {
    let a = 0x9e3779b9;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
  const STUDIO_URL = `http://127.0.0.1:${String(port)}/index.html?page=article&kinds=bookmark,chameleon,sheepdog`;
  const STUDIO_FACES = `${SANS_ZH_FACE}@font-face{font-family:"Smiley Sans";font-weight:400;font-display:block;src:url(http://127.0.0.1:${String(port)}/__smiley) format("woff2")}`;
  await studio.goto(STUDIO_URL);
  await studio.addStyleTag({ content: STUDIO_FACES });
  await studio.waitForSelector('.studio-panel button.sp-fold');
  await studio.evaluate(() => globalThis.document.fonts.ready);
  for (const b of await studio.locator('.studio-panel button.sp-fold[aria-expanded="true"]').all()) {
    if ((await b.textContent())?.includes('技能')) await b.click();
  }
  await studio.mouse.move(640, 300);
  /** @param {string} pet @param {string} skill @param {string} target */
  const cast = (pet, skill, target) =>
    studio.evaluate(
      ([p, k, t]) => {
        const st = /** @type {any} */ (globalThis).__pawgeStudio;
        const slot = st.pawge.getStatus().slots.find((/** @type {any} */ x) => x.petId === p)?.slotId;
        return /** @type {boolean} */ (st.pawge.director.castSkill(k, { slotId: slot, target: globalThis.document.querySelector(t) }));
      },
      [pet, skill, target],
    );
  const chameleonAction = () =>
    studio.evaluate(() => /** @type {string} */ (/** @type {any} */ (globalThis).__pawgeStudio.pawge.getStatus().slots.find((/** @type {any} */ x) => x.petId === 'chameleon')?.action ?? ''));
  let pulling = 0;
  for (let frame = 0; pulling < STUDIO_PULL_FRAMES; frame++) {
    if (frame === STUDIO_HIGHLIGHT_SEC * 30 && !(await cast('bookmark', 'highlight', '.ar-lead'))) throw new Error('Studio 截图：荧光笔没接');
    if (frame === STUDIO_TONGUE_SEC * 30 && !(await cast('chameleon', 'tongue-pull', '.ar-actions .primary'))) throw new Error('Studio 截图：吐舌没接');
    if (frame > 40 * 30) throw new Error('Studio 截图：40 秒内没等到变色龙拽住按钮');
    await studio.clock.runFor(1000 / 30);
    if (frame > STUDIO_TONGUE_SEC * 30 && (await chameleonAction()) === 'pull') pulling++;
  }
  await studio.screenshot({ path: join(REPO, '.github/assets/studio.png') });
  console.log('.github/assets/studio.png  2560×1760');
} finally {
  await browser.close();
  server.close();
}

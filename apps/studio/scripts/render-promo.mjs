// @ts-check
/**
 * 渲染门面图（docs/BRAND.md 第 7 节）：README 头图与 GitHub 社交预览（中英、深浅）、架构图（中英、深浅）、Pet Studio 截图。
 * 头图右边是一扇浏览器窗口，里面是短片布景里的两张卡片（用与短片相同的字体和样式排出来，文字清晰），
 * 变色龙站在黄色卡片上，舌头射向“收藏”按钮；窗口顶上站着书签精灵。两只宠物都由 Studio 立绘页 portrait.html 用真实躯体后端画出：
 * 变色龙按原生像素渲染、整数倍显示（image-rendering: pixelated），不缩放、不发糊。
 * 先跑 `node apps/studio/scripts/render-film.mjs en` 与 `zh`（Studio 截图之外的静帧都出自那里），
 * 另需 `pnpm --filter @pawge/studio build`，再 `node apps/studio/scripts/render-promo.mjs`。
 * 字体与官网相同：拉丁 Bricolage Grotesque，中文得意黑（docs/SITE_DESIGN.md）。
 * 中文正文：与 render-film.mjs 一样，设 `PAWGE_FILM_SANS_ZH=<Noto Sans SC 可变字体路径>` 时用它顶替苹方，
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
const LOGO = await readFile(join(REPO, 'brand/pawge-logo.svg'), 'utf8');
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
  light: { bg: '#ffffff', panel: '#f4f3f0', ink: '#16130f', ink2: '#48423b', ink3: '#736c62', rule: '#e6e2db', rule2: '#cfc9bf', mark: '#ffe14a', lift: '#16130f', kernel: '#16130f', onKernel: '#ffffff' },
  dark: { bg: '#0f0e0c', panel: '#171512', ink: '#f3f0ea', ink2: '#c9c2b7', ink3: '#9b9488', rule: '#2a2723', rule2: '#3d3934', mark: '#f2d33a', lift: '#000000', kernel: '#f3f0ea', onKernel: '#0f0e0c' },
};
/** @typedef {keyof typeof THEMES} Theme */
/** @typedef {'en' | 'zh'} Lang */

// 字体名用单引号：这些串会被塞进 style="…" 属性
const SANS = "'Bricolage Grotesque','PingFang SC','Noto Sans CJK SC','WenQuanYi Zen Hei',sans-serif";
const MONO = "ui-monospace,'SF Mono','DejaVu Sans Mono',Menlo,Consolas,monospace";

/** @param {Theme} theme @param {Lang} lang */
function css(theme, lang) {
  const c = THEMES[theme];
  const display = lang === 'zh' ? '400 1em/1.1 "Smiley Sans",sans-serif' : '700 1em/1 "Bricolage Grotesque",sans-serif';
  return `${FONTS}
  *{box-sizing:border-box;margin:0}
  body{width:var(--w);height:var(--h);overflow:hidden;background:${c.bg};color:${c.ink};font-family:${SANS};position:relative;-webkit-font-smoothing:antialiased}
  .abs{position:absolute}
  .lockup{display:flex;align-items:center;gap:12px;font:750 28px/1 "Bricolage Grotesque",sans-serif;letter-spacing:-.025em}
  .lockup svg{width:44px;height:44px;display:block}
  .display{font:${display};letter-spacing:${lang === 'zh' ? '0' : '-.024em'};font-variation-settings:"opsz" 96}
  .hl{position:relative;z-index:0;white-space:nowrap;color:#16130f}
  .hl::before{content:"";position:absolute;z-index:-1;inset:${lang === 'zh' ? '.1em .34em .02em -.05em' : '.1em -.08em .02em -.06em'};border-radius:.06em .12em .08em .14em;background:${c.mark};transform:skewX(-9deg) rotate(-1.3deg)}
  .sub{font:400 19px/1.55 ${SANS};color:${c.ink2}}
  .chip{display:inline-flex;align-items:center;gap:10px;padding:10px 16px;border-radius:12px;box-shadow:inset 0 0 0 1.5px ${c.ink};font:500 16px/1 ${MONO}}
  .chip b{font-weight:500;color:${c.ink3}}
  .win{position:absolute;overflow:hidden;border-radius:16px;background:#ffffff;box-shadow:0 0 0 1.5px ${c.ink},8px 8px 0 1.5px ${c.lift}}
  .win .bar{height:44px;display:flex;align-items:center;gap:8px;padding:0 16px;background:#f4f3f0;border-bottom:1.5px solid #16130f}
  .win .bar i{width:10px;height:10px;border-radius:50%;background:#d6cfc2}
  .win .bar i:first-child{background:#16130f}
  .win .url{margin:0 auto;padding:0 18px;height:26px;border-radius:8px;background:#ffffff;box-shadow:inset 0 0 0 1px #e6e2db;font:500 12.5px/26px "Bricolage Grotesque",sans-serif;color:#736c62}
  .page{position:absolute;left:0;right:0;top:44px;bottom:0;background:#ffffff;color:#16130f}
  .card{position:absolute;border-radius:14px;background:#ffffff;box-shadow:0 0 0 1.5px #16130f,5px 5px 0 1.5px #16130f;padding:22px 24px}
  .card.mark{background:#ffe14a}
  .card h3{font:${lang === 'zh' ? '400 27px/1.1 "Smiley Sans",sans-serif' : '700 23px/1.1 "Bricolage Grotesque",sans-serif'};letter-spacing:${lang === 'zh' ? '0' : '-.022em'}}
  .card p{margin-top:10px;font:400 15px/1.5 ${SANS};color:#48423b}
  .card.mark p{color:#3a342c}
  .card .btn{position:absolute;display:block;border-radius:999px;background:#16130f;color:#ffffff;text-align:center;font:600 15px/40px ${SANS}}
  .pet{position:absolute;display:block}
  .pet.px{image-rendering:pixelated}
  .shadow{border-radius:50%;background:rgba(22,19,15,.5)}`;
}

const COPY = {
  en: {
    head: 'Keep a <span class="hl">pet</span><br>on your page.',
    size: 88,
    sub: 'A little pet walks your headings, naps on your cards and plays with what it finds. When it leaves, the page is exactly as it was.',
    card: ['Enjoyed this?', 'Save it and pick up right here next time.', 'Save'],
    nook: ['Reading nook', 'A window, a cup of tea, a book.'],
  },
  zh: {
    head: '给网页，<br>养只<span class="hl">宠物。</span>',
    size: 106,
    sub: '它在标题上散步，在卡片上打盹，兴致来了和页面玩一会儿。走的时候，页面原样还你。',
    card: ['喜欢这篇？', '收藏起来，下次从这里接着读。', '收藏'],
    nook: ['阅读角', '窗边，一杯茶，一本书。'],
  },
};
/**
 * 社交预览的左栏：转发链接的人多半没听说过 Pawge，所以用官网首屏的标语和那句说明，最下面写官网地址，不写安装命令。
 * 官网的说法改了（apps/site/src/pages/[lang]/index.astro），这里跟着改、重跑
 */
const CARD = {
  en: {
    head: 'Keep a <span class="hl">pet</span><br>in your browser.',
    size: 72,
    sub: 'Pawge is a browser extension that puts a small pet on the page you’re reading.',
  },
  zh: {
    head: '在网页上<br>养只<span class="hl">宠物。</span>',
    size: 106,
    sub: 'Pawge 是个浏览器扩展（插件），装好以后，<br>你上网的时候就可以叫一只小宠物来陪你。',
  },
};
const SITE = 'muquew.github.io/pawge';

/** 头图右边的窗口：宽、左、上（CSS 像素）；高 = 地址栏 44 + 页面 413。左缘离文字栏约 110px，右边留 56px（含 8px 投影） */
const WIN = { w: 600, x: 616, y: 146 };
const WIN_H = 44 + 413;
/**
 * 窗口里那页的版面（相对地址栏下沿，CSS 像素，全是整数：变色龙按整像素贴上去，1 倍、2 倍像素比下都不糊）。
 * a = “喜欢这篇”卡片，save = 它的按钮（相对卡片），nook = 黄色阅读角（变色龙站在它上沿，左右位置由舌头的台阶定）。
 */
const PAGE = {
  a: { x: 40, y: 32, w: 520, h: 156 },
  save: { x: 24, y: 96, w: 88, h: 40 },
  nook: { x: 40, y: 300, w: 520, h: 90 },
};

/** @typedef {{ png: string, width: number, height: number }} Portrait */
/** @typedef {Portrait & { left: number, top: number }} Placed */
/** @typedef {Portrait & { feet: { cx: number, w: number, gap: number } }} Standing */

/**
 * README 头图与社交预览（1280 × 640 的版面）：左边字标、标语、一句话，再加安装命令（社交预览是官网地址）；右边一扇浏览器窗口，一页文章的两张卡片，
 * 变色龙站在黄色阅读角上朝“收藏”按钮吐舌；书签精灵站在窗口顶边上朝标语挥手。没有拼贴、没有被切断的字。
 * @param {{ bookmark: Standing, chameleon: Placed }} P @param {Theme} theme @param {Lang} lang @param {boolean} [card] 社交预览
 */
function banner(P, theme, lang, card = false) {
  const t = { ...COPY[lang], ...(card ? CARD[lang] : {}) };
  // 书签精灵：2 倍像素、裁到脚底，脚底踩在窗口顶边（描边外沿）上，站在窗口右侧三分之一处
  const pw = P.bookmark.width / 2;
  const ph = P.bookmark.height / 2;
  const subTop = lang === 'zh' ? 438 : 404;
  const box = (/** @type {{ x: number, y: number, w: number, h: number }} */ r) => `left:${String(r.x)}px;top:${String(r.y)}px;width:${String(r.w)}px;height:${String(r.h)}px`;
  const c = P.chameleon;
  const bx = Math.round(WIN.x + WIN.w * 0.74 - pw / 2);
  // 接触阴影：扁平、单色、硬边的一枚小椭圆，宽约等于两脚外沿，压在窗口上沿那条线上：上半落在背景上，
  // 下半落在地址栏上（深色版的背景近黑，靠下半那一截看得见）
  const srx = Math.round(Math.max(12, (P.bookmark.feet.w / 2) * 0.55));
  const sry = 4;
  return `<div class="abs lockup" style="left:72px;top:72px">${LOGO}<span>Pawge</span></div>
  <div class="abs display" style="left:70px;top:${lang === 'zh' ? 172 : card ? 196 : 176}px;font-size:${String(t.size)}px">${t.head}</div>
  <p class="abs sub" style="left:72px;top:${String(subTop)}px;width:${lang === 'zh' ? 430 : 480}px">${t.sub}</p>
  <div class="abs chip" style="left:72px;top:${String(subTop + (lang === 'zh' ? 76 : 104))}px">${card ? SITE : '<b>$</b>npm i @pawge/sdk'}</div>
  <div class="win" style="left:${String(WIN.x)}px;top:${String(WIN.y)}px;width:${String(WIN.w)}px;height:${String(WIN_H)}px">
    <div class="bar"><i></i><i></i><i></i><span class="url">your-site.com/notes/the-life-of-a-page</span></div>
    <div class="page">
      <div class="card" style="${box(PAGE.a)}"><h3>${t.card[0]}</h3><p>${t.card[1]}</p><span class="btn" style="${box(PAGE.save)}">${t.card[2]}</span></div>
      <div class="card mark" style="${box(PAGE.nook)}"><h3>${t.nook[0]}</h3><p>${t.nook[1]}</p></div>
    </div>
  </div>
  <img class="pet px" src="${c.png}" style="left:${String(WIN.x + c.left)}px;top:${String(WIN.y + 44 + c.top)}px;width:${String(c.width)}px;height:${String(c.height)}px" alt="">
  <div class="abs shadow" style="left:${String(bx + P.bookmark.feet.cx / 2 - srx)}px;top:${String(WIN.y - 0.75 - sry)}px;width:${String(srx * 2)}px;height:${String(sry * 2)}px"></div>
  <img class="pet" src="${P.bookmark.png}" style="left:${String(bx)}px;top:${String(WIN.y - 1.5 - ph + P.bookmark.feet.gap / 2)}px;width:${String(pw)}px;height:${String(ph)}px" alt="">`;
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
    // 头图页面是 setContent 出来的（about:blank），跨源取字体要 CORS 头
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
const browser = await chromium.launch();
try {
  /** @param {string} query */
  const portrait = async (query) => {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${String(port)}/portrait.html?${query}`);
    const out = /** @type {Portrait & { mouth?: { x: number, y: number } }} */ (await page.evaluate(() => globalThis.window.__pawgePortrait));
    await page.close();
    return out;
  };
  // 书签精灵立绘：真实躯体后端，挥手、侧身朝左（朝着标语），2 倍像素、不留白（脚底就是图片下沿）
  const standing = await portrait('subject=bookmark&backend=vector&size=104&pose=wave&t=0.7&turn=0.45&facing=-1&expression=happy&pad=0&dpr=2');
  // 脚在哪：图片最下面 6 行里不透明像素的左右范围（图片像素），接触阴影按它对齐
  const feetPage = await browser.newPage();
  const feet = await feetPage.evaluate(async (src) => {
    const img = new globalThis.Image();
    img.src = src;
    await img.decode();
    const cv = globalThis.document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
    g.drawImage(img, 0, 0);
    // 最下面一行不透明像素才是脚底（图片下沿可能还有几行描边的半透明边）
    let bottom = img.height - 1;
    const all = g.getImageData(0, 0, img.width, img.height).data;
    const opaqueRow = (/** @type {number} */ y) => {
      for (let x = 0; x < img.width; x++) if (all[(y * img.width + x) * 4 + 3] >= 128) return true;
      return false;
    };
    while (bottom > 0 && !opaqueRow(bottom)) bottom--;
    const rows = 6;
    const d = g.getImageData(0, bottom + 1 - rows, img.width, rows).data;
    let x0 = img.width;
    let x1 = 0;
    for (let i = 3; i < d.length; i += 4) {
      if (d[i] < 128) continue;
      const x = ((i - 3) / 4) % img.width;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
    }
    return { cx: (x0 + x1) / 2, w: x1 - x0, gap: img.height - 1 - bottom };
  }, standing.png);
  await feetPage.close();
  const bookmark = { ...standing, feet };
  // 变色龙：原生像素画按 3 倍整数放大（站高 96，1 个美术像素 = 3 CSS px），弹射那一帧，朝左。先不带舌头量出嘴在哪，
  // 让脚踩在阅读角的上沿；再按嘴到“收藏”按钮中心的距离和坡度画出舌头，按嘴的位置对齐贴回去
  const CHAM = 'subject=chameleon&backend=pixel&size=96&pose=x-tongueShot&t=0.36&turn=0.5&facing=-1&expression=happy&pad=0&dpr=1';
  const body = await portrait(CHAM);
  if (!body.mouth) throw new Error('portrait.html 没有回传变色龙的嘴');
  // 舌尖黏在按钮右端，不挡按钮上的字
  const aim = { x: PAGE.a.x + PAGE.save.x + PAGE.save.w - 13, y: PAGE.a.y + PAGE.save.y + PAGE.save.h / 2 };
  // 舌头画成规整的 2:1 像素台阶（横走两格、上抬一格）：按嘴到按钮的高差定格数，再把变色龙左右挪到正好的距离上
  const CELL = 3; // 舌头一格 = 美术像素 2 × 缩放 1.5（站高 96 / 角色 64）
  const mouthY = PAGE.nook.y - 1 - body.height + body.mouth.y;
  const up = Math.round((mouthY - aim.y) / CELL);
  const reach = 2 * up * CELL;
  const petRight = aim.x + reach - body.mouth.x + body.width;
  if (petRight > PAGE.nook.x + PAGE.nook.w - 12) throw new Error(`变色龙会站出阅读角：petRight=${String(petRight)}`);
  const mouth = { x: aim.x + reach, y: mouthY };
  const shot = await portrait(`${CHAM}&tongue=${String(reach)}&rise=0.5`);
  if (!shot.mouth) throw new Error('portrait.html 没有回传变色龙的嘴');
  /** @type {Placed} */
  const chameleon = { ...shot, left: Math.round(mouth.x - shot.mouth.x), top: Math.round(mouth.y - shot.mouth.y) };
  const P = { bookmark, chameleon };
  /** 输出文件、版面宽高（CSS 像素）、像素比、内容、主题、语言 */
  const jobs = /** @type {Array<[string, number, number, number, string, Theme, Lang]>} */ ([]);
  for (const lang of /** @type {Lang[]} */ (['en', 'zh'])) {
    const suffix = lang === 'en' ? '' : '-zh';
    for (const theme of /** @type {Theme[]} */ (['light', 'dark'])) {
      jobs.push([`.github/assets/banner${suffix}-${theme}.png`, 1280, 640, 2, banner(P, theme, lang), theme, lang]);
      jobs.push([`.github/assets/architecture${suffix}-${theme}.png`, 1200, ARCH_H, 2, architecture(theme, lang), theme, lang]);
    }
    jobs.push([`.github/assets/social-preview${suffix}.png`, 1280, 640, 1, banner(P, 'light', lang, true), 'light', lang]);
  }
  for (const [out, w, h, dpr, body, theme, lang] of jobs) {
    const shot = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
    await shot.setContent(`<!doctype html><html lang="${lang === 'zh' ? 'zh-CN' : 'en'}"><meta charset="utf-8"><style>${SANS_ZH_FACE}:root{--w:${String(w)}px;--h:${String(h)}px}${css(theme, lang)}</style><body>${body}</body></html>`);
    await shot.evaluate(() => globalThis.document.fonts.ready);
    await shot.screenshot({ path: join(REPO, out) });
    await shot.close();
    console.log(`${out}  ${String(w * dpr)}×${String(h * dpr)}`);
  }
  // Pet Studio：一篇普通随笔（?page=article）上放一只书签精灵、一只变色龙；时钟定在下午（宠物有作息），随机数定种子。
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
  const STUDIO_URL = `http://127.0.0.1:${String(port)}/index.html?page=article&kinds=bookmark,chameleon`;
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

// @ts-check
/**
 * 渲染门面图（docs/BRAND.md 第 7 节）：README 头图与 GitHub 社交预览（中英、深浅）、架构图（中英、深浅）、Pet Studio 截图。
 * 头图右边是一扇浏览器窗口，里面是宣传短片里截出的真实静帧（变色龙在黄色卡片上变成了黄色），窗口顶上站着书签精灵
 * （Studio 立绘页 portrait.html 用真实躯体后端画的），不画假页面。所以先跑 `node apps/studio/scripts/render-film.mjs en` 与 `zh`；
 * 另需 `pnpm --filter @pawge/studio build`，再 `node apps/studio/scripts/render-promo.mjs`。
 * 字体与官网相同：拉丁 Bricolage Grotesque，中文得意黑（docs/SITE_DESIGN.md）。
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
const FONTS = `@font-face{font-family:"Bricolage Grotesque";font-weight:400 800;src:url(data:font/woff2;base64,${await font('apps/site/public/fonts/bricolage-latin.woff2')}) format("woff2")}
@font-face{font-family:"Smiley Sans";font-weight:400;src:url(data:font/woff2;base64,${await font('apps/site/fonts/SmileySans-Oblique.src.woff2')}) format("woff2")}`;
/** Studio 截图拍在宠物入场后的第几秒（假时钟 + 固定随机种子，每次拍出来一样） */
const STUDIO_AT_SEC = 9;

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
  .hl{background:linear-gradient(transparent 54%,${c.mark} 54%,${c.mark} 94%,transparent 94%);${theme === 'dark' ? 'color:#16130f;background:' + c.mark + ';padding:0 .06em;border-radius:.06em;' : ''}}
  .sub{font:400 19px/1.55 ${SANS};color:${c.ink2}}
  .chip{display:inline-flex;align-items:center;gap:10px;padding:10px 16px;border-radius:12px;box-shadow:inset 0 0 0 1.5px ${c.ink};font:500 16px/1 ${MONO}}
  .chip b{font-weight:500;color:${c.ink3}}
  .win{position:absolute;overflow:hidden;border-radius:16px;background:#ffffff;box-shadow:0 0 0 1.5px ${c.ink},8px 8px 0 1.5px ${c.lift}}
  .win .bar{height:44px;display:flex;align-items:center;gap:8px;padding:0 16px;background:#f4f3f0;border-bottom:1.5px solid #16130f}
  .win .bar i{width:10px;height:10px;border-radius:50%;background:#d6cfc2}
  .win .bar i:first-child{background:#16130f}
  .win .url{margin:0 auto;padding:0 18px;height:26px;border-radius:8px;background:#ffffff;box-shadow:inset 0 0 0 1px #e6e2db;font:500 12.5px/26px "Bricolage Grotesque",sans-serif;color:#736c62}
  .win img{display:block;width:100%}
  .pet{position:absolute;display:block}`;
}

/** 静帧（由 render-film.mjs 在短片布景里按 2 倍像素截下，是真实页面上的真实效果）→ data URL */
const still = async (/** @type {string} */ name) => {
  try {
    return `data:image/webp;base64,${(await readFile(join(REPO, `.github/assets/${name}.webp`))).toString('base64')}`;
  } catch {
    throw new Error(`缺少 .github/assets/${name}.webp：先运行 node apps/studio/scripts/render-film.mjs ${name.split('-')[1] ?? 'en'}`);
  }
};

const COPY = {
  en: {
    head: 'Keep a <span class="hl">pet</span><br>on your page.',
    size: 88,
    sub: 'A little pet walks your headings, naps on your cards and plays with what it finds. When it leaves, the page is exactly as it was.',
  },
  zh: {
    head: '给网页，<br>养只<span class="hl">宠物</span>。',
    size: 106,
    sub: '它在标题上散步，在卡片上打盹，兴致来了和页面玩一会儿。走的时候，页面原样还你。',
  },
};

/** 头图右边的窗口：宽、左、上（CSS 像素）；静帧是 6:5，窗口高 = 地址栏 44 + 宽 / 1.2 */
const WIN = { w: 496, x: 728, y: 146 };
const WIN_H = 44 + WIN.w / 1.2;

/**
 * README 头图与社交预览（1280 × 640 的版面）：左边字标、标语与安装命令；右边一扇浏览器窗口，装着短片里的一张真实静帧
 * （变色龙在黄色卡片上变黄了），书签精灵站在窗口顶边上朝标语挥手。没有拼贴、没有被切断的字。
 * @param {{ still: string, pet: { png: string, width: number, height: number } }} S @param {Theme} theme @param {Lang} lang
 */
function banner(S, theme, lang) {
  const t = COPY[lang];
  // 立绘 2 倍像素、裁到脚底：脚底踩在窗口顶边（描边外沿）上，站在窗口右侧三分之一处
  const pw = S.pet.width / 2;
  const ph = S.pet.height / 2;
  const subTop = lang === 'zh' ? 438 : 404;
  return `<div class="abs lockup" style="left:72px;top:72px">${LOGO}<span>Pawge</span></div>
  <div class="abs display" style="left:70px;top:${lang === 'zh' ? 172 : 176}px;font-size:${String(t.size)}px">${t.head}</div>
  <p class="abs sub" style="left:72px;top:${String(subTop)}px;width:${lang === 'zh' ? 430 : 480}px">${t.sub}</p>
  <div class="abs chip" style="left:72px;top:${String(subTop + (lang === 'zh' ? 76 : 104))}px"><b>$</b>npm i @pawge/sdk</div>
  <div class="win" style="left:${String(WIN.x)}px;top:${String(WIN.y)}px;width:${String(WIN.w)}px;height:${String(WIN_H)}px">
    <div class="bar"><i></i><i></i><i></i><span class="url">your-site.com/notes/the-life-of-a-page</span></div>
    <img src="${S.still}" alt="">
  </div>
  <img class="pet" src="${S.pet.png}" style="left:${String(Math.round(WIN.x + WIN.w * 0.72 - pw / 2))}px;top:${String(Math.round(WIN.y - 1.5 - ph))}px;width:${String(pw)}px;height:${String(ph)}px" alt="">`;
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

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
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
const browser = await chromium.launch();
try {
  // 书签精灵立绘：真实躯体后端，挥手、侧身朝左（朝着标语），2 倍像素、不留白（脚底就是图片下沿）
  const portrait = await browser.newPage();
  await portrait.goto(`http://127.0.0.1:${String(port)}/portrait.html?subject=bookmark&backend=vector&size=104&pose=wave&t=0.7&turn=0.45&facing=-1&expression=happy&pad=0&dpr=2`);
  const pet = /** @type {{ png: string, width: number, height: number }} */ (await portrait.evaluate(() => globalThis.window.__pawgePortrait));
  await portrait.close();
  /** @type {Record<Lang, { still: string, pet: typeof pet }>} */
  const S = {
    en: { still: await still('still-en-camouflage'), pet },
    zh: { still: await still('still-zh-camouflage'), pet },
  };
  /** 输出文件、版面宽高（CSS 像素）、像素比、内容、主题、语言 */
  const jobs = /** @type {Array<[string, number, number, number, string, Theme, Lang]>} */ ([]);
  for (const lang of /** @type {Lang[]} */ (['en', 'zh'])) {
    const suffix = lang === 'en' ? '' : '-zh';
    for (const theme of /** @type {Theme[]} */ (['light', 'dark'])) {
      jobs.push([`.github/assets/banner${suffix}-${theme}.png`, 1280, 640, 2, banner(S[lang], theme, lang), theme, lang]);
      jobs.push([`.github/assets/architecture${suffix}-${theme}.png`, 1200, ARCH_H, 2, architecture(theme, lang), theme, lang]);
    }
    jobs.push([`.github/assets/social-preview${suffix}.png`, 1280, 640, 1, banner(S[lang], 'light', lang), 'light', lang]);
  }
  for (const [out, w, h, dpr, body, theme, lang] of jobs) {
    const shot = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
    await shot.setContent(`<!doctype html><html lang="${lang === 'zh' ? 'zh-CN' : 'en'}"><meta charset="utf-8"><style>:root{--w:${String(w)}px;--h:${String(h)}px}${css(theme, lang)}</style><body>${body}</body></html>`);
    await shot.evaluate(() => globalThis.document.fonts.ready);
    await shot.screenshot({ path: join(REPO, out) });
    await shot.close();
    console.log(`${out}  ${String(w * dpr)}×${String(h * dpr)}`);
  }
  // Pet Studio：拓扑试验场上放一只书签精灵、一只变色龙，等它们落地走几步再拍；时钟定在下午（宠物有作息），随机数定种子
  const studio = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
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
  await studio.goto(`http://127.0.0.1:${String(port)}/index.html?kinds=bookmark,chameleon`);
  for (let i = 0; i < STUDIO_AT_SEC * 30; i++) await studio.clock.runFor(1000 / 30);
  await studio.screenshot({ path: join(REPO, '.github/assets/studio.png') });
  console.log('.github/assets/studio.png  2560×1600');
} finally {
  await browser.close();
  server.close();
}

/**
 * README 门面的拍摄台：空布景（set.html）里跑真实运行时，Playwright 假时钟逐帧推进，鼠标是真的鼠标事件，一帧一帧截下来。
 * 镜头不写死秒数：每条先空跑一遍，记下宠物做到哪一步是第几秒（marks），剪辑表用“某一步前后零点几秒”来写，
 * 宠物的动作以后变长变短，镜头跟着走。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

export const REPO = resolve(fileURLToPath(new URL('../../../..', import.meta.url)));
export const FPS = 30;
const DIST = join(REPO, 'apps/studio/dist');
const SANS_ZH = process.env.PAWGE_FILM_SANS_ZH;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ttf': 'font/ttf' };
const FONTS = `@font-face{font-family:"Smiley Sans";font-display:block;src:url(/__fonts/SmileySans-Oblique.src.woff2) format("woff2")}
@font-face{font-family:"Bricolage Grotesque";font-weight:400 800;font-display:block;src:url(/__site/bricolage-latin.woff2) format("woff2")}
${SANS_ZH ? '@font-face{font-family:"PingFang SC";font-weight:100 900;font-display:block;src:url(/__zh.ttf) format("truetype")}' : ''}`;
const HAND = '<svg id="__hand" data-pawge-ignore viewBox="-2 -2 24 34" style="position:fixed;z-index:2147483647;left:0;top:0;width:28px;height:41px;fill:#fff;stroke:#16130f;stroke-width:2.2;stroke-linejoin:round;pointer-events:none;transform:translate(-99px,-99px)"><path d="M0 0V23L6 18L10.5 27.5L15.5 25L11 16H19Z"/></svg>';
const inOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
export const linear = (x) => x;

export async function openRig() {
  const server = createServer(async (req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const file = url.startsWith('/__fonts/') ? join(REPO, 'apps/site/fonts', url.slice(9))
      : url.startsWith('/__site/') ? join(REPO, 'apps/site/public/fonts', url.slice(8))
        : url === '/__zh.ttf' && SANS_ZH ? SANS_ZH : join(DIST, url);
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  // 牧羊犬是三维的，没有显卡的机器上要软件画的 WebGL2
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  return { browser, origin: `http://127.0.0.1:${server.address().port}`, close: async () => { await browser.close(); server.close(); } };
}

/** 页面里看得到的随机数固定种子。两次拍出来仍会差几帧，偶尔差一个小动作，所以重拍以后都要再看一遍 */
const seedRandom = (seed) => {
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** 剪辑表里的时刻：秒数，或 [某一步, 差几秒] */
export function timeOf(at, marks) {
  if (typeof at === 'number') return at;
  const base = marks[at[0]];
  if (base === undefined) throw new Error(`没拍到“${at[0]}”这一步，只有 ${JSON.stringify(marks)}`);
  return base + (at[1] ?? 0);
}

export const frameFile = (dir, cut, frame) => join(dir, `${cut}-${String(frame).padStart(5, '0')}.png`);
/** 同一张网页，没有宠物也没有光标：动图首尾相接时从它这儿过一下 */
export const blankFile = (dir) => join(dir, 'blank.png');

/**
 * 跑一条。`keep` 给出要留的时间段 [从, 到, 第几刀]（按 marks 算好的秒数），不给就是空跑，只量 marks。
 * 两刀可以叠在同一段时间上，图按“第几刀-第几帧”各存各的。`trace` 每隔几帧打一行宠物在哪、在做什么，改镜头时用。
 * take：{ css, html, w, h, dx, dy, above, below, pets, spots, scale, hour, seed, settle, until, dur, marks: [[名字, (c) => 真假]], script: [[时刻, (c) => …]] }
 * 画面是 w × h，左右各加 dx、上下各加 dy 就成了宽银幕；take 里的坐标都从加边以前的左上角算起；above、below 是画面上下拍不到的那两截，给宠物留出头顶，也免得它把窗口底边当地面。spots 每只一处：[哪一块, 站在它的几分之几, 直接拎上去吗]，按钮宠物自己不去，要拎。hour 是网页上的钟点，until 等到这件事成了才开拍。
 */
export async function runTake(env, name, take, { keep, outDir, dpr = 2, trace = 0 } = {}) {
  const { dx = 0, above = 0 } = take, dy = (take.dy ?? 0) + above, w = take.w + 2 * dx, h = take.h + 2 * (dy - above);
  const context = await env.browser.newContext({ viewport: { width: w, height: above + h + (take.below ?? 160) }, deviceScaleFactor: keep ? dpr : 1, timezoneId: 'Asia/Shanghai', colorScheme: 'light' });
  const page = await context.newPage();
  page.on('pageerror', (e) => { console.error(`[${name}] 页面报错`, String(e).slice(0, 300)); });
  const start = Date.UTC(2026, 5, 20, (take.hour ?? 14) - 8);
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 1000);
  await page.addInitScript(seedRandom, take.seed ?? 0x9e3779b9);
  await page.goto(`${env.origin}/set.html`);
  await page.addStyleTag({ content: `${FONTS}\n*{box-sizing:border-box}html,body{margin:0;height:100%}#__set{position:absolute;left:${dx}px;top:${dy}px}${take.css}` });
  await page.evaluate((markup) => { globalThis.document.body.insertAdjacentHTML('afterbegin', markup); }, `<div id="__set">${take.html}</div>${HAND}`);
  await page.evaluate(() => Promise.all([...globalThis.document.fonts].map((f) => f.load())).then(() => globalThis.document.fonts.ready).then(() => null));

  const step = async (n) => { for (let i = 0; i < n; i++) await page.clock.runFor(1000 / FPS); };
  await page.evaluate((o) => { void globalThis.__set.start(o).then((slots) => { globalThis.__slots = slots; }); }, { pets: take.pets, lang: take.lang, scale: take.scale ?? 1 });
  for (let i = 0; i < 80 && !(await page.evaluate(() => Boolean(globalThis.__slots))); i++) await step(3);
  // 气泡藏起来：画面上不放字，第一次来的操作提示也不放
  await page.evaluate(() => {
    const style = globalThis.document.createElement('style');
    style.textContent = '.pawge-bubble{visibility:hidden!important}';
    globalThis.document.querySelector('pawge-stage-host').shadowRoot.append(style);
  });

  let now = 0;
  const marks = {};
  let glide = null;
  let down = false;
  const point = (x, y) => page.mouse.move(x + dx, y + dy);
  const pet = (i) => page.evaluate(([n, ox, oy]) => {
    const p = globalThis.__set.runtime.pets.get(globalThis.__slots[n]);
    const at = p?.getBounds?.(), s = p?.getInspectState?.();
    const b = at && { x: at.x - ox, y: at.y - oy, width: at.width, height: at.height };
    return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2, top: b.y, bottom: b.y + b.height, left: b.x, right: b.x + b.width, h: b.height, stance: s?.stance, skill: s?.activeSkill ? (s.activeSkill.id ?? s.activeSkill.skillId ?? '?') : null, action: s?.action, face: s?.expression } : null;
  }, [i, dx, dy]);
  const rect = (sel) => page.evaluate(([q, ox, oy]) => { const r = globalThis.document.querySelector(q)?.getBoundingClientRect(); return r ? { x: r.x - ox, y: r.y - oy, w: r.width, h: r.height } : null; }, [sel, dx, dy]);
  const direct = (method, i, args) => page.evaluate(([m, n, a]) => {
    const { director } = globalThis.__set.runtime.pawge, slotId = globalThis.__slots[n];
    if (m === 'goto') return director.goToElement(a.sel, { slotId });
    return director.castSkill(a.skill, { slotId, target: globalThis.document.querySelector(a.sel) });
  }, [method, i, args]);
  const c = {
    page, step, pet, rect, marks, now: () => now, mouse: { x: -99, y: -99 },
    goto: (i, sel) => direct('goto', i, { sel }),
    cast: (i, skill, sel) => direct('cast', i, { skill, sel }),
    /** 光标滑过去：to 是一个点，或 0..1 的函数 */
    move: (to, dur, ease = inOut) => { glide = { from: { ...c.mouse }, to, t0: now, dur, ease }; },
    press: async () => { down = true; await page.mouse.down(); },
    release: async () => { down = false; await page.mouse.up(); },
    /** 开拍以前用真鼠标把它挪到要站的地方，不入画 */
    carry: async (i, x, y) => {
      const b = await pet(i);
      if (!b) return;
      await point(b.x, b.y); await step(2); await page.mouse.down(); await step(3);
      for (let k = 1; k <= 10; k++) { await point(b.x + (x - b.x) * k / 10, b.y + (y - b.h / 2 - b.y) * k / 10); await step(2); }
      await step(8);
      const held = await pet(i);
      await point(x, y - b.h / 2 + (y - held.bottom)); await step(8); await page.mouse.up(); await step(3); await page.mouse.move(-20, -20);
    },
  };

  await step(Math.round(8 * FPS));
  let ready = !take.spots;
  for (let k = 0; k < 40 && !ready; k++) {
    ready = true;
    for (const [i, [sel, fx, put]] of take.spots.entries()) {
      const r = await rect(sel), b = await pet(i);
      if (!r || !b) { ready = false; continue; }
      const x = r.x + r.w * fx;
      if (Math.abs(b.bottom - r.y) < 16 && b.stance === 'grounded' && Math.abs(b.x - x) < 30) continue;
      ready = false;
      if ((put && k > 0) || Math.abs(b.bottom - r.y) < 30) await c.carry(i, x, r.y - 3); else await c.goto(i, sel);
    }
    if (!ready) await step(Math.round(1.6 * FPS));
  }
  if (!ready) throw new Error(`[${name}] 没站到开场位置：${JSON.stringify(await Promise.all(take.pets.map((_, i) => pet(i))))}`);
  await step(Math.round((take.settle ?? 2.5) * FPS));
  for (let k = 0; take.until && !(await take.until(c)); k++) {
    if (k > 600) throw new Error(`[${name}] 等了五分钟也没等到开拍的时候`);
    await step(FPS / 2);
  }

  if (outDir) { rmSync(outDir, { recursive: true, force: true }); mkdirSync(outDir, { recursive: true }); }
  const last = keep ? Math.max(...keep.map(([, b]) => b)) : take.dur;
  const todo = [...take.script].map(([at, run]) => ({ at, run }));
  const open = [...(take.marks ?? [])];
  for (let f = 0; f <= Math.round(last * FPS); f++) {
    now = f / FPS;
    while (open.length > 0 && (await open[0][1](c))) marks[open.shift()[0]] = now;
    for (const cue of todo.filter((q) => !q.done && (typeof q.at === 'number' || marks[q.at[0]] !== undefined) && timeOf(q.at, marks) <= now + 1e-6)) {
      // 点名被婉拒（正忙）就下一帧再点，两秒半还不行就报错
      cue.first ??= now;
      cue.done = (await cue.run(c)) !== false;
      if (!cue.done && now - cue.first > 2.5) throw new Error(`[${name}] ${JSON.stringify(cue.at)} 那一步一直被婉拒`);
    }
    if (glide) {
      const g = glide, q = g.dur <= 0 ? 1 : Math.min(1, (now - g.t0) / g.dur), e = g.ease(q);
      c.mouse = typeof g.to === 'function' ? g.to(q) : { x: g.from.x + (g.to.x - g.from.x) * e, y: g.from.y + (g.to.y - g.from.y) * e };
      await point(c.mouse.x, c.mouse.y);
      if (q >= 1) glide = null;
    }
    await page.evaluate(([x, y, d]) => { globalThis.document.getElementById('__hand').style.transform = `translate(${x}px,${y}px) scale(${d ? 0.9 : 1})`; }, [c.mouse.x + dx, c.mouse.y + dy, down]);
    if (trace > 0 && f % trace === 0) {
      const all = await Promise.all(take.pets.map((_, i) => pet(i)));
      console.log(name, now.toFixed(2), all.map((b, i) => (b ? `${take.pets[i][0]}(${b.x | 0},${b.bottom | 0} ${b.stance} ${b.skill ?? '-'} ${b.action} ${b.face})` : '-')).join('  '));
    }
    for (const [from, to, cut] of keep ?? []) {
      if (now < from - 1e-6 || now > to - 1e-6) continue;
      await page.screenshot({ path: frameFile(outDir, cut, f), clip: { x: 0, y: above, width: w, height: h }, animations: 'allow' });
    }
    await step(1);
  }
  if (outDir) {
    // 舞台自己写了 display !important，从外面藏不掉，得进它的 Shadow DOM 里藏
    await page.evaluate(() => {
      const { document } = globalThis, style = document.createElement('style');
      style.textContent = '*{display:none!important}';
      document.querySelector('pawge-stage-host').shadowRoot.append(style);
      document.getElementById('__hand').remove();
    });
    await page.screenshot({ path: blankFile(outDir), clip: { x: 0, y: above, width: w, height: h } });
  }
  await context.close();
  if (open.length > 0) console.warn(`[${name}] 没等到：${open.map((m) => m[0]).join('、')}`);
  return marks;
}

/** 只拍一块东西，透明底，三倍像素，四周留出投影 */
export async function snap(env, { css, html }, sel, out) {
  const page = await env.browser.newPage({ deviceScaleFactor: 3 });
  await page.goto(`${env.origin}/set.html`);
  await page.addStyleTag({ content: `${FONTS}\n*{box-sizing:border-box}${css}` });
  await page.evaluate((markup) => { globalThis.document.body.insertAdjacentHTML('afterbegin', markup); }, html);
  await page.evaluate(() => Promise.all([...globalThis.document.fonts].map((f) => f.load())).then(() => null));
  const r = await page.locator(sel).boundingBox();
  const clip = { x: r.x - 2, y: r.y - 2, width: Math.ceil(r.width) + 7, height: Math.ceil(r.height) + 7 };
  await page.screenshot({ path: out, omitBackground: true, clip });
  await page.close();
  console.log(`${out.split('/').at(-1)}  ${clip.width} × ${clip.height}`);
}

export const python = (script, args) => execFileSync('python3', [join(REPO, 'apps/studio/scripts/readme', script), ...args], { stdio: ['ignore', 'inherit', 'inherit'] });

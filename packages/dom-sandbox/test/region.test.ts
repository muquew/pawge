import type { RegionLease } from '@pawge/contracts';
import { diffDomSnapshots, takeDomSnapshot } from '@pawge/testkit';
import { afterEach, describe, expect, it } from 'vitest';
import { parseLinearGradient } from '../src/index.js';
import { cleanup, fixture, flushObservers, nextFrame, pawgeAnimations, rig, type Rig } from './helpers.js';

const $ = (sel: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
/** 镜片自己的玻璃：配深色字的、配浅色字的 */
const PAPER = [251, 248, 240];
const DARK = [34, 36, 42];
const BADGE = 'display:inline-block;padding:4px 10px;margin:20px;border-radius:12px;background:rgb(30, 120, 220);color:#fff;font:600 14px sans-serif;border:2px solid rgb(10, 60, 120);box-shadow:0 2px 4px rgba(0,0,0,.3)';

function inkAt(ctx: CanvasRenderingContext2D, x: number, y: number): readonly number[] {
  return [...ctx.getImageData(x, y, 1, 1).data];
}

describe('T2 整块租约（蓝图 5.3 整块代理）', () => {
  let r: Rig;
  afterEach(cleanup);

  it('画布复绘：简单盒走 paint；原物以 opacity:0 隐形留位、零回流；释放后 domSnapshot 恒等', async () => {
    fixture(`<span id="b" style="${BADGE}">New <b>3</b></span><div id="after">after</div>`);
    r = rig();
    const before = takeDomSnapshot();
    const afterTop = $('#after').getBoundingClientRect().top;
    const l = r.open('a').liftRegion(r.id($('#b')), { maxDurationMs: 2000 });
    expect(l?.strategy).toBe('paint');
    // 画布上的代理下一帧才画得出来：这一帧原物还在，不然它会闪一下
    expect(getComputedStyle($('#b')).opacity).toBe('1');
    await nextFrame();
    expect(getComputedStyle($('#b')).opacity).toBe('0');
    expect($('#after').getBoundingClientRect().top).toBe(afterTop);
    expect(r.sandbox.geometry.isFrozen(r.id($('#b')))).toBe(true);
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 100;
    const ctx = canvas.getContext('2d');
    if (!ctx || !l) throw new Error('setup');
    const rect = l.getCurrentOriginRect();
    l.moveProxy(100, 50, 0, 1, ctx);
    // 背景色（避开文字与边框）
    const px = inkAt(ctx, 100 - (rect?.width ?? 0) / 2 + 5, 50);
    expect(px[2]).toBeGreaterThan(150);
    expect(px[3]).toBe(255);
    l.release();
    expect(getComputedStyle($('#b')).opacity).toBe('1');
    await flushObservers();
    expect(diffDomSnapshots(before, takeDomSnapshot())).toEqual([]);
    expect(r.diagnostics).toEqual([]);
  });

  it('样式内联克隆：复杂子树走 clone；克隆体去掉脚本、id、事件与链接，置 inert / aria-hidden，释放后移除', async () => {
    fixture(`
      <a id="card" href="/x" style="display:block;width:220px;padding:8px;margin:20px;background:#fafafa;border:1px solid #ddd;color:rgb(200, 0, 0)" onclick="void 0">
        <div id="t" class="title" style="font:700 16px serif">Title</div>
        <ul><li>One</li><li>Two</li></ul>
        <script>void 0</script>
        <svg width="12" height="12"><use href="#ico"></use></svg>
      </a>
      <svg style="display:none"><symbol id="ico" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></symbol></svg>`);
    r = rig();
    const before = takeDomSnapshot();
    const l = r.open('a').liftRegion(r.id($('#card')), { maxDurationMs: 2000 });
    expect(l?.strategy).toBe('clone');
    const wrap = r.proxyHost.firstElementChild as HTMLElement | null;
    expect(wrap?.hasAttribute('inert')).toBe(true);
    expect(wrap?.getAttribute('aria-hidden')).toBe('true');
    const clone = wrap?.firstElementChild as HTMLElement | null;
    expect(clone?.tagName).toBe('A');
    expect(clone?.hasAttribute('href')).toBe(false);
    expect(clone?.hasAttribute('onclick')).toBe(false);
    expect(clone?.hasAttribute('id')).toBe(false);
    expect(clone?.querySelector('script')).toBeNull();
    expect(clone?.querySelector('[id]')).toBeNull();
    expect(clone?.querySelector('use')).toBeNull();
    expect(clone?.querySelector('circle')).not.toBeNull();
    expect(clone?.style.getPropertyValue('color')).toBe('rgb(200, 0, 0)');
    const orig = $('#card').getBoundingClientRect();
    const proxy = clone?.getBoundingClientRect();
    expect(Math.abs((proxy?.left ?? 0) - orig.left)).toBeLessThan(1);
    expect(Math.abs((proxy?.height ?? 0) - orig.height)).toBeLessThan(1.5);
    l?.moveProxy(orig.left + orig.width / 2 + 30, orig.top + orig.height / 2, 0.2, 1.1);
    await nextFrame();
    expect(wrap?.style.transform).toContain('rotate(');
    l?.release();
    expect(r.proxyHost.childElementCount).toBe(0);
    expect(pawgeAnimations()).toEqual([]);
    await flushObservers();
    expect(diffDomSnapshots(before, takeDomSnapshot())).toEqual([]);
  });

  it('网页缩放过的（zoom）：克隆体和原物一样大、字一样大，复绘的字号也按看见的算', () => {
    fixture(`<div style="zoom:0.8"><div id="card" style="width:240px;padding:8px;margin:20px;border:1px solid #ddd;font:16px sans-serif"><p id="p" style="margin:0">Some words here</p><ul><li>One</li></ul><svg width="12" height="12"></svg></div><span id="b" style="${BADGE}">New</span></div>`);
    r = rig();
    const s = r.open('a');
    const l = s.liftRegion(r.id($('#card')), { maxDurationMs: 2000 });
    expect(l?.strategy).toBe('clone');
    const clone = r.proxyHost.firstElementChild?.firstElementChild;
    for (const [made, from] of [[clone, $('#card')], [clone?.querySelector('p'), $('#p')]] as const) {
      const a = made?.getBoundingClientRect();
      const b = from.getBoundingClientRect();
      for (const k of ['left', 'top', 'width', 'height'] as const) expect(Math.abs((a?.[k] ?? 0) - b[k]), k).toBeLessThan(1);
    }
    l?.release();
    expect(s.liftGlyph(r.id($('#b')))?.typography.fontSizePx).toBeCloseTo(11.2, 1); // Firefox 把字号取成 1/60px 的整数倍
  });

  it('keepOrigin（放大镜）：原物照常显示；复绘只画进 clip 圆里，克隆体给 clip 之前什么都不露', async () => {
    fixture(`<span id="b" style="${BADGE}">New <b>3</b></span>
      <a id="card" href="/x" style="display:block;width:220px;padding:8px;margin:20px;background:#fafafa;border:1px solid #ddd"><ul><li>One</li><li>Two</li></ul></a>`);
    r = rig();
    const before = takeDomSnapshot();
    const s = r.open('a');
    const l = s.liftRegion(r.id($('#b')), { maxDurationMs: 2000, keepOrigin: true });
    expect(l?.strategy).toBe('paint');
    expect(getComputedStyle($('#b')).opacity).toBe('1');
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 100;
    const ctx = canvas.getContext('2d');
    if (!ctx || !l) throw new Error('setup');
    const rect = l.getCurrentOriginRect();
    const left = 100 - (rect?.width ?? 0) / 2 + 5;
    // a lens of radius 6 on the left end of the badge: background inside it, nothing outside it
    l.moveProxy(100, 50, 0, 1, ctx, { x: left, y: 50, r: 6 });
    expect(inkAt(ctx, left, 50)[3]).toBe(255);
    expect(inkAt(ctx, left + 20, 50)[3]).toBe(0);
    const c = s.liftRegion(r.id($('#card')), { maxDurationMs: 2000, keepOrigin: true });
    expect(c?.strategy).toBe('clone');
    expect(getComputedStyle($('#card')).opacity).toBe('1');
    const wrap = r.proxyHost.firstElementChild as HTMLElement | null;
    expect(wrap?.style.clipPath).toContain('circle(0px');
    const orig = $('#card').getBoundingClientRect();
    c?.moveProxy(orig.left + orig.width / 2, orig.top + orig.height / 2, 0, 2, undefined, { x: orig.left + orig.width / 2 + 20, y: orig.top + orig.height / 2, r: 30 });
    // the circle in the clone's own (unscaled) box: radius 30 / 2, centre 20 / 2 right of its middle
    expect(wrap?.style.clipPath).toBe(`circle(15px at ${String(orig.width / 2 + 10)}px ${String(orig.height / 2)}px)`);
    l.release();
    c?.release();
    expect(r.proxyHost.childElementCount).toBe(0);
    await flushObservers();
    expect(diffDomSnapshots(before, takeDomSnapshot())).toEqual([]);
    expect(r.diagnostics).toEqual([]);
  });

  it('keepOrigin（放大镜）：没有底色的一段字，镜片里先垫上它底下的颜色：放大的字不和原来的字叠在一起；真要搬走的不垫', () => {
    fixture(`<div style="background:rgb(250, 240, 220);padding:20px"><p id="p" style="width:200px;margin:0;font:16px/24px sans-serif">Plain words</p><div id="c" style="width:200px;font:16px/24px sans-serif"><p style="margin:0">One</p><p style="margin:0">Two</p></div></div>`);
    r = rig();
    const s = r.open('a');
    const canvas = Object.assign(document.createElement('canvas'), { width: 200, height: 100 });
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('setup');
    const l = s.liftRegion(r.id($('#p')), { maxDurationMs: 2000, keepOrigin: true });
    expect(l?.strategy).toBe('paint');
    // 镜片（半径 30）比这一行字高：上面伸出去的那点也是底色
    l?.moveProxy(100, 50, 0, 1.7, ctx, { x: 100, y: 50, r: 30 });
    expect(inkAt(ctx, 100, 24)).toEqual([250, 240, 220, 255]);
    expect(inkAt(ctx, 100, 10)[3]).toBe(0);
    l?.release();
    const c = s.liftRegion(r.id($('#c')), { maxDurationMs: 2000, keepOrigin: true });
    expect(c?.strategy).toBe('clone');
    expect((r.proxyHost.firstElementChild as HTMLElement | null)?.style.backgroundColor).toBe('rgb(250, 240, 220)');
    c?.release();
    const away = s.liftRegion(r.id($('#c')), { maxDurationMs: 2000 });
    expect((r.proxyHost.firstElementChild as HTMLElement | null)?.style.backgroundColor).toBe('');
    away?.release();
  });

  it('keepOrigin（放大镜）：整块搬不动的代码块（带复制按钮、着色着碎了、太大）照样有一份放大的字；按钮的地方空着，照不见的行不画', async () => {
    const tokens = Array.from({ length: 60 }, (_, i) => `<span style="color:rgb(${String(i)},0,0)">f${String(i)}()</span>;`).join(' ');
    fixture(`
      <div style="background:linear-gradient(red, blue)"><pre id="pic" style="width:300px;font:16px/24px monospace">on a picture<button>x</button></pre></div>
      <div style="background:#fff">
        <pre id="copy" style="position:relative;margin:20px;width:300px;padding:10px;background:rgb(240, 240, 250);font:16px/24px monospace;color:rgb(0, 0, 160)">MMMM    MMMM
<button style="position:absolute;right:0;top:0;width:60px;height:24px;border:0;padding:0;background:#c00;color:#fff">Copy</button></pre>
        <pre id="many" style="margin:20px;width:300px;padding:10px;font:16px/24px monospace;white-space:pre-wrap">${tokens}</pre>
        <pre id="tall" style="margin:0;width:100%;padding:10px;font:16px/24px monospace">${'line of code\n'.repeat(200)}</pre>
      </div>`);
    r = rig();
    const before = takeDomSnapshot();
    const s = r.open('a');
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 200 });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('setup');
    /** 镜片（半径 20）对着这块里的 (x, y)，放大两倍：镜片里和 want 差不多颜色的有多少点 */
    const seen = (sel: string, x: number, y: number, want: readonly number[]): number => {
      const el = $(sel);
      expect(s.liftRegion(r.id(el), { maxDurationMs: 2000 }), sel).toBeNull(); // 真要搬走的把戏还是不行
      const l = s.liftRegion(r.id(el), { maxDurationMs: 2000, keepOrigin: true });
      if (!l) throw new Error(`${sel} lifts nothing`);
      expect(getComputedStyle(el).opacity, sel).toBe('1');
      const { width, height } = el.getBoundingClientRect();
      ctx.clearRect(0, 0, 400, 200);
      l.moveProxy(200 - (x - width / 2) * 2, 100 - (y - height / 2) * 2, 0, 2, ctx, { x: 200, y: 100, r: 20 });
      l.release();
      const px = ctx.getImageData(180, 80, 40, 40).data;
      let n = 0;
      for (let i = 0; i < px.length; i += 4) if ((px[i + 3] ?? 0) > 250 && want.every((v, k) => Math.abs((px[i + k] ?? 0) - v) < 60)) n++;
      return n;
    };
    const INK = [0, 0, 160];
    const word = seen('#copy', 28, 22, INK);
    expect(word).toBeGreaterThan(100);
    // 对齐用的空格没有挤成一个：第二个词的头还在原来那儿
    ctx.font = '16px monospace';
    const cell = ctx.measureText('M').width;
    expect(seen('#copy', 10 + cell * 6, 22, INK)).toBeLessThan(20);
    expect(seen('#copy', 10 + cell * 10, 22, INK)).toBeGreaterThan(100);
    // 按钮那儿只有底色
    expect(seen('#copy', 290, 12, [204, 0, 0])).toBe(0);
    expect(seen('#copy', 290, 12, [240, 240, 250])).toBeGreaterThan(1000);
    expect(seen('#many', 40, 22, [0, 0, 0])).toBeGreaterThan(60);
    expect(seen('#tall', 40, 22, [0, 0, 0])).toBeGreaterThan(60);
    // 底下是渐变：照样给，镜片自己垫一层看得清字的玻璃
    expect(seen('#pic', 30, 12, [0, 0, 0])).toBeGreaterThan(60);
    expect(seen('#pic', 250, 12, PAPER)).toBeGreaterThan(1000);
    await flushObservers();
    expect(diffDomSnapshots(before, takeDomSnapshot())).toEqual([]);
    expect(r.diagnostics).toEqual([]);
    // 底色写成 oklch() 的（深色主题）：垫的就是那个颜色，不当成透明的、垫成白的
    $('#copy').style.background = 'oklch(0.3 0.05 260)';
    expect(seen('#copy', 290, 12, [32, 46, 74])).toBeGreaterThan(1000);
  });

  /** 镜片（半径 r）对着这块里的 (x, y) 不放大地照一下，画在 200×200 的画布正中 */
  const through = (l: RegionLease, x: number, y: number, r = 40): { readonly at: (dx: number, dy: number) => readonly number[]; readonly ink: (x0: number, x1: number, y0: number, y1: number, ground: readonly number[]) => number } => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 200, height: 200 });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const o = l.getCurrentOriginRect();
    if (!ctx || !o) throw new Error('setup');
    l.moveProxy(100 - x + o.width / 2, 100 - y + o.height / 2, 0, 1, ctx, { x: 100, y: 100, r });
    return {
      at: (dx, dy) => inkAt(ctx, 100 + dx, 100 + dy),
      ink: (x0, x1, y0, y1, ground) => {
        const px = ctx.getImageData(100 + x0, 100 + y0, x1 - x0, y1 - y0).data;
        let n = 0;
        for (let i = 0; i < px.length; i += 4) if (ground.some((v, k) => Math.abs((px[i + k] ?? 0) - v) > 60)) n++;
        return n;
      },
    };
  };
  const looked = (l: RegionLease | null): RegionLease => {
    if (!l) throw new Error('no lease');
    return l;
  };

  it('keepOrigin（放大镜）：镜片里一律不透明。叠着半透明底色的照样叠出来；底下是渐变、是图、是垫在后面的另一块，换成看得清字的玻璃', () => {
    const P = 'width:240px;margin:0;font:16px/24px sans-serif';
    fixture(`
      <div style="background:rgb(200, 220, 240)"><p id="tint" style="${P};background:rgba(255, 0, 0, 0.5)">Tinted words</p></div>
      <div style="background:linear-gradient(red, blue)"><p id="grad" style="${P};color:#111">Dark words</p></div>
      <div style="background:linear-gradient(red, blue)"><p id="light" style="${P};color:#fff">Light words</p></div>
      <div style="background:#fff;position:relative;color:#fff"><div style="position:absolute;inset:0;background:#246"></div><p id="behind" style="${P};position:relative">White on a sibling</p></div>
      <div style="background:linear-gradient(red, blue)"><div id="copied" style="width:240px;color:#fff"><p style="margin:0">One</p><p style="margin:0">Two</p></div></div>
      <div style="background:rgb(0, 0, 255)"><div style="background:rgba(255, 255, 255, 0.5)"><div id="layered" style="width:240px"><p style="margin:0">One</p><p style="margin:0">Two</p></div></div></div>`);
    r = rig();
    const s = r.open('a');
    const ground = (sel: string): readonly number[] => {
      const l = looked(s.liftRegion(r.id($(sel)), { maxDurationMs: 2000, keepOrigin: true }));
      const got = through(l, 200, 12).at(0, 0);
      l.release();
      return got;
    };
    for (const [i, v] of [228, 110, 120, 255].entries()) expect(Math.abs((ground('#tint')[i] ?? 0) - v)).toBeLessThan(3);
    expect(ground('#grad')).toEqual([...PAPER, 255]);
    expect(ground('#light')).toEqual([...DARK, 255]);
    expect(ground('#behind')).toEqual([...DARK, 255]);
    const wrapOf = (sel: string): CSSStyleDeclaration => {
      expect(s.liftRegion(r.id($(sel)), { maxDurationMs: 2000, keepOrigin: true })?.strategy).toBe('clone');
      return (r.proxyHost.lastElementChild as HTMLElement).style;
    };
    expect(wrapOf('#copied').backgroundColor).toBe(`rgb(${DARK.join(', ')})`);
    const layered = wrapOf('#layered');
    expect([layered.backgroundColor, layered.backgroundImage]).toEqual(['rgb(0, 0, 255)', 'linear-gradient(rgba(255, 255, 255, 0.5), rgba(255, 255, 255, 0.5))']);
  });

  it('keepOrigin（放大镜）：块里横着、竖着滚过的，照出来的是眼前的字；照着的时候接着滚也跟着', () => {
    const LONG = `${'.'.repeat(30)}MMMM${'.'.repeat(30)}`;
    const PRE = 'margin:0;width:200px;overflow:auto;background:#fff;color:#000;font:16px/24px monospace';
    fixture(`
      <pre id="paint" style="${PRE}">${LONG}</pre>
      <pre id="clone" style="${PRE}"><a href="#x">.</a>${LONG.slice(1)}</pre>
      <pre id="down" style="${PRE};height:72px">${'\n'.repeat(9)}MMMM\n${'\n'.repeat(20)}</pre>
      <div id="wrap" style="width:200px"><button>Copy</button><pre style="${PRE}">${LONG}</pre></div>`);
    r = rig();
    const s = r.open('a');
    const canvas = document.createElement('canvas').getContext('2d');
    if (!canvas) throw new Error('setup');
    canvas.font = '16px monospace';
    const cell = canvas.measureText('M').width;
    const WHITE = [255, 255, 255];
    for (const [sel, pre] of [['#paint', '#paint'], ['#wrap', '#wrap pre'], ['#clone', '#clone']] as const) {
      $(pre).scrollLeft = 0;
      const l = looked(s.liftRegion(r.id($(sel)), { maxDurationMs: 2000, keepOrigin: true }));
      for (const [left, inkier] of [[0, false], [Math.round(cell * 30), true]] as const) {
        $(pre).scrollLeft = left;
        if (l.strategy === 'clone') {
          l.moveProxy(100, 100, 0, 1);
          expect(r.proxyHost.querySelector('pre')?.scrollLeft).toBe(left);
          continue;
        }
        const y = $(pre).getBoundingClientRect().top - $(sel).getBoundingClientRect().top + 12;
        // 四个 M 这会儿就在左边那头；滚之前那儿只有几个点
        const ink = through(l, cell * 2, y).ink(-14, 14, -8, 0, WHITE);
        if (inkier) expect(ink, sel).toBeGreaterThan(80);
        else expect(ink, sel).toBeLessThan(10);
      }
      l.release();
    }
    // 租约签发之前就滚过的也一样
    $('#clone').scrollLeft = 60;
    looked(s.liftRegion(r.id($('#clone')), { maxDurationMs: 2000, keepOrigin: true }));
    expect(r.proxyHost.querySelector('pre')?.scrollLeft).toBe(60);
    $('#down').scrollTop = 8 * 24; // <pre> 开头的那个换行不算
    const d = looked(s.liftRegion(r.id($('#down')), { maxDurationMs: 2000, keepOrigin: true }));
    expect(through(d, cell * 2, 12).ink(-14, 14, -8, 4, WHITE)).toBeGreaterThan(80);
    $('#down').scrollTop = 0;
    expect(through(d, cell * 2, 12).ink(-14, 14, -8, 4, WHITE)).toBe(0);
  });

  it('keepOrigin（放大镜）：两端对齐的一行，照到行尾也还是眼前那几个字', () => {
    fixture('<p id="p" style="width:300px;margin:0;text-align:justify;background:#fff;color:#000;font:16px/24px monospace">.. .. .. .. MM extraordinarilyverylongwords end</p>');
    r = rig();
    const probe = document.createRange();
    const text = $('#p').firstChild as Text;
    probe.setStart(text, 12);
    probe.setEnd(text, 14);
    const [m, box] = [probe.getBoundingClientRect(), $('#p').getBoundingClientRect()];
    expect(box.right - m.right).toBeLessThan(2); // 这一行真的拉开了
    const l = looked(r.open('a').liftRegion(r.id($('#p')), { maxDurationMs: 2000, keepOrigin: true }));
    const mid = m.left + m.width / 2 - box.left;
    expect(through(l, mid, 12).ink(-9, 9, -8, 6, [255, 255, 255])).toBeGreaterThan(50);
    expect(through(l, mid - 24, 12).ink(-9, 9, -8, 0, [255, 255, 255])).toBe(0);
  });

  /** 这一处的字在屏幕上占的框，相对它那一块的左上角 */
  const spotOf = (sel: string, at: number, end: number): DOMRect => {
    const range = document.createRange();
    const text = document.createTreeWalker($(sel), NodeFilter.SHOW_TEXT).nextNode() as Text;
    range.setStart(text, at);
    range.setEnd(text, end);
    const [q, box] = [range.getBoundingClientRect(), $(sel).getBoundingClientRect()];
    return new DOMRect(q.x - box.x, q.y - box.y, q.width, q.height);
  };
  const WHITE = [255, 255, 255];

  it('keepOrigin（放大镜）：框被 transform / scale 缩小了的（嵌在页面里的幻灯片）：字照着缩小，一个个还在原来的地方；抄的那份也一样', () => {
    const P = 'margin:0;background:#fff;color:#000;font:30px/40px monospace';
    fixture(`
      <div style="transform:scale(0.5);transform-origin:0 0"><div style="scale:0.8;transform-origin:0 0">
        <p id="p" style="${P}">.. .. .. MM .. .. ..</p>
        <div id="c" style="${P};width:400px;padding:10px;border:5px solid #000"><p id="in" style="margin:0">Words that wrap over two lines or so</p><ul id="ul"><li>One</li></ul></div>
        <h2 id="h" style="${P}">Mm</h2>
      </div></div>`);
    r = rig();
    const s = r.open('a');
    const l = looked(s.liftRegion(r.id($('#p')), { maxDurationMs: 2000, keepOrigin: true }));
    const m = spotOf('#p', 9, 11);
    const see = through(l, m.x + m.width / 2, m.y + m.height / 2);
    expect(see.ink(-7, 7, -6, 6, WHITE)).toBeGreaterThan(30);
    // 两边是空格，上下是行距：照原来的字号画，会挤到这些地方来
    expect(see.ink(-14, -8, -20, 0, WHITE) + see.ink(8, 14, -20, 0, WHITE) + see.ink(-8, 8, -20, -8, WHITE)).toBe(0);
    looked(s.liftRegion(r.id($('#c')), { maxDurationMs: 2000 }));
    const copy = r.proxyHost.firstElementChild?.firstElementChild;
    for (const [made, from] of [[copy, $('#c')], [copy?.querySelector('p'), $('#in')], [copy?.querySelector('ul'), $('#ul')]] as const) {
      const [a, b] = [made?.getBoundingClientRect(), from.getBoundingClientRect()];
      for (const k of ['left', 'top', 'width', 'height'] as const) expect(Math.abs((a?.[k] ?? 0) - b[k]), k).toBeLessThan(1);
    }
    expect(s.liftGlyph(r.id($('#h')))?.typography.fontSizePx).toBeCloseTo(12, 1);
  });

  it('keepOrigin（放大镜）：样式放大的首字母照样大、后面的字不往它上面挤；一个词折成两行，每行照出来的是那一行的', () => {
    fixture(`<style>#cap::first-letter{font-size:60px;float:left;line-height:1}</style>
      <p id="cap" style="width:300px;margin:0;background:#fff;color:#000;font:16px/24px monospace">Mi  first words of a story</p>
      <p id="long" style="clear:both;width:100px;margin:0;background:#fff;color:#000;font:16px/24px monospace;word-break:break-all">${'.'.repeat(9)}MMMMMMMMMMMMMM</p>`);
    r = rig();
    const s = r.open('a');
    const cap = looked(s.liftRegion(r.id($('#cap')), { maxDurationMs: 2000, keepOrigin: true }));
    const [big, next] = [spotOf('#cap', 0, 1), spotOf('#cap', 1, 2)];
    expect(big.height).toBeGreaterThan(next.height * 2);
    const y = big.y + big.height / 2;
    // 大写字母顶上那一截：照原来的字号画就够不着这么高
    expect(through(cap, big.x + big.width / 2, y).ink(-12, 12, -18, -8, WHITE)).toBeGreaterThan(20);
    expect(through(cap, next.x + next.width / 2, next.y + next.height / 2).ink(-4, 4, -8, 6, WHITE)).toBeGreaterThan(5);
    const long = looked(s.liftRegion(r.id($('#long')), { maxDurationMs: 2000, keepOrigin: true }));
    // 头一行是一串点和一两个 M，第二行全是 M
    expect(through(long, 40, 12).ink(-30, 30, -8, 0, WHITE)).toBe(0);
    expect(through(long, 40, 36).ink(-30, 30, -8, 0, WHITE)).toBeGreaterThan(150);
  });

  it('keepOrigin（放大镜）：原物没藏没动，访客滚轮、点按、敲键都不用让位，几何也不冻结；真去选里面的字才收回', async () => {
    fixture('<p id="p" tabindex="0" style="width:300px;margin:0;font:16px/24px sans-serif">Some words to read</p>');
    r = rig();
    const id = r.id($('#p'));
    const s = r.open('a');
    const l = looked(s.liftRegion(id, { maxDurationMs: 2000, keepOrigin: true }));
    expect(r.sandbox.geometry.isFrozen(id)).toBe(false);
    $('#p').dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 }));
    $('#p').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    $('#p').dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' }));
    $('#p').focus();
    const b = $('#p').getBoundingClientRect();
    expect(r.sandbox.preemptAtPoint(b.left + 5, b.top + 5)).toBe(false);
    await nextFrame();
    expect(l.active).toBe(true);
    let why = '';
    l.onRevoked((x) => (why = x));
    document.getSelection()?.selectAllChildren($('#p'));
    await flushObservers();
    expect(why).toBe('user-preempt');
    // 本来就选着几个字再要放大镜：照样给，不一上来就收走
    const again = looked(s.liftRegion(id, { maxDurationMs: 2000, keepOrigin: true }));
    await flushObservers();
    expect(again.active).toBe(true);
    // 藏起原物的那种还是一碰就让
    again.release();
    document.getSelection()?.removeAllRanges();
    await flushObservers();
    const away = looked(s.liftRegion(id, { maxDurationMs: 2000 }));
    expect(r.sandbox.geometry.isFrozen(id)).toBe(true);
    $('#p').dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 }));
    expect(away.active).toBe(false);
  });

  it('keepOrigin（放大镜）：照着的时候原物换了字、变了大小，跟着重做一份；里面多出不许碰的东西才收回', async () => {
    fixture('<div id="c" style="width:240px;background:#fff"><p id="a" style="margin:0">One</p><p style="margin:0">Two</p></div><p id="p" style="width:200px;margin:0;background:#fff;color:#000;font:16px/24px monospace">....</p>');
    r = rig();
    const s = r.open('a');
    const c = looked(s.liftRegion(r.id($('#c')), { maxDurationMs: 2000, keepOrigin: true }));
    const p = looked(s.liftRegion(r.id($('#p')), { maxDurationMs: 2000, keepOrigin: true }));
    c.moveProxy(120, 30, 0, 2, undefined, { x: 120, y: 30, r: 30 });
    const kept = (r.proxyHost.firstElementChild as HTMLElement).style.cssText;
    $('#a').textContent = 'Changed';
    $('#c').style.width = '200px';
    $('#p').textContent = 'MMMM';
    await flushObservers();
    expect([c.active, p.active]).toEqual([true, true]);
    expect(r.proxyHost.childElementCount).toBe(1);
    const wrap = r.proxyHost.firstElementChild as HTMLElement;
    expect(wrap.querySelector('p')?.textContent).toBe('Changed');
    expect(wrap.style.width).toBe('200px');
    expect(kept).toContain(wrap.style.clipPath); // 换上来的先待在原来的镜片里，不空一帧
    expect(through(p, 18, 12).ink(-14, 14, -8, 0, [255, 255, 255])).toBeGreaterThan(80);
    $('#c').append(document.createElement('input'));
    $('#p').setAttribute('data-pawge-no-fx', '');
    await flushObservers();
    expect([c.active, p.active]).toEqual([false, false]);
    expect(r.proxyHost.childElementCount).toBe(0);
  });

  it('SVG 里按 id 引用的渐变、遮罩、裁切框在克隆体里照样管用：换成页面里没有的新名字，引用一起改', async () => {
    fixture(`
      <svg style="position:absolute" width="0" height="0"><defs><linearGradient id="far"><stop offset="0" class="stop"/></linearGradient><style>.stop{stop-color:rgb(0, 0, 255)}</style></defs></svg>
      <svg id="logo" width="100" height="40" viewBox="0 0 100 40" style="display:block">
        <defs>
          <linearGradient id="base"><stop offset="0" stop-color="rgb(0, 160, 0)"/></linearGradient>
          <linearGradient id="g" href="#base" x1="0" x2="1"/>
          <path id="half" d="M0 0h20v40h-20z"/><clipPath id="c"><use href="#half"/></clipPath>
          <mask id="m"><rect width="100" height="20" fill="#fff"/></mask>
        </defs>
        <rect width="40" height="40" fill="url(#g)" clip-path="url(#c)"/>
        <rect x="40" width="20" height="40" fill="url(#far)"/>
        <rect x="80" width="20" height="40" fill="rgb(255, 0, 0)" mask="url(#m)"/>
      </svg><a id="card" href="/x" style="display:block;width:100px"><ul><li>One</li></ul></a>`);
    r = rig();
    const before = takeDomSnapshot();
    const s = r.open('a');
    looked(s.liftRegion(r.id($('#logo')), { maxDurationMs: 2000 }));
    const wrap = r.proxyHost.firstElementChild as HTMLElement;
    const ids = [...wrap.querySelectorAll('[id]')].map((e) => e.id);
    expect(ids.length).toBe(5); // g、base、c、m、far：没被引用的（half 已经换进裁切框里）不留
    expect(new Set(ids).size).toBe(5);
    for (const id of ids) expect(document.getElementById(id)).toBeNull();
    // 浏览器照着这份克隆体画出来的样子
    const svg = wrap.querySelector('svg');
    if (!svg) throw new Error('no copy');
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.append(...wrap.querySelectorAll('svg:last-child > linearGradient'));
    const img = new Image();
    img.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await img.decode();
    const ctx = Object.assign(document.createElement('canvas'), { width: 100, height: 40 }).getContext('2d');
    if (!ctx) throw new Error('setup');
    ctx.drawImage(img, 0, 0);
    expect(inkAt(ctx, 10, 20)).toEqual([0, 160, 0, 255]);
    expect(inkAt(ctx, 30, 20)[3]).toBe(0); // 裁掉的那一半
    expect(inkAt(ctx, 50, 20)).toEqual([0, 0, 255, 255]);
    expect(inkAt(ctx, 90, 10)).toEqual([255, 0, 0, 255]);
    expect(inkAt(ctx, 90, 30)[3]).toBe(0); // 遮罩盖住的那一半
    s.close();
    expect(r.proxyHost.childElementCount).toBe(0);
    await flushObservers();
    expect(diffDomSnapshots(before, takeDomSnapshot())).toEqual([]);
  });

  it('脚本当 XML 读进来的 SVG（Inkscape 存的 rdf:RDF、别的命名空间的 use）、写着 @click 的 use：照样抄得出，不抛错', () => {
    const XML = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" width="40" height="30"><metadata><rdf:RDF><rdf:li rdf:about="url(#g)"/></rdf:RDF></metadata><linearGradient id="g"><stop stop-color="red"/></linearGradient><rect width="40" height="30" fill="url(#g)"/><use xmlns="urn:other" href="#g"/></svg>';
    fixture(`
      <span id="xml" style="display:inline-block;padding:6px;background:#eee"></span>
      <span id="vue" style="display:inline-block;padding:6px"><svg width="20" height="20"><circle id="dot" cx="10" cy="10" r="9"/><use href="#dot" @click="go" :class="on"/></svg></span>`);
    $('#xml').append(document.importNode(new DOMParser().parseFromString(XML, 'image/svg+xml').documentElement, true));
    r = rig();
    const s = r.open('a');
    for (const sel of ['#xml', '#vue']) for (const keepOrigin of [false, true]) {
      const l = looked(s.liftRegion(r.id($(sel)), { maxDurationMs: 2000, keepOrigin }));
      expect(l.strategy).toBe('clone');
      if (sel === '#xml') expect(r.proxyHost.querySelector('rect')?.getAttribute('fill')).toBe(`url("#${r.proxyHost.querySelector('linearGradient')?.id ?? '?'}")`);
      else expect(r.proxyHost.querySelectorAll('circle')).toHaveLength(2);
      l.release();
    }
    expect(r.diagnostics).toEqual([]);
  });

  it('怎么都抄不出来的一块：当作搬不动（记一笔诊断），不抛错、原物照常显示、不留下抄到一半的东西；照到一半抄不出来就收走', async () => {
    const LIST = 'width:220px;margin:0;font:16px/24px sans-serif';
    fixture(`<ul id="a" style="${LIST}"><li>One</li></ul><ul id="b" style="${LIST}"><li>Two</li></ul>`);
    r = rig();
    const s = r.open('a');
    const broken = (): never => {
      throw new Error('host says no');
    };
    $('#a').cloneNode = broken;
    for (const keepOrigin of [false, true]) expect(s.liftRegion(r.id($('#a')), { maxDurationMs: 2000, keepOrigin })).toBeNull();
    const l = looked(s.liftRegion(r.id($('#b')), { maxDurationMs: 2000, keepOrigin: true }));
    $('#b').cloneNode = broken;
    $('#b li').textContent = 'Changed';
    await flushObservers();
    await nextFrame();
    expect(l.active).toBe(false);
    expect(r.proxyHost.childElementCount).toBe(0);
    expect(getComputedStyle($('#a')).opacity).toBe('1');
    expect(r.sandbox.activeLeaseCount).toBe(0);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['DOM_SANDBOX_COPY', 'DOM_SANDBOX_COPY', 'DOM_SANDBOX_COPY']);
  });

  it('一张图片本身（徽章 <img>、内联 SVG）走 clone：画布复绘只画盒子和字，叼起来会只剩空位', () => {
    const star = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="52" height="52"><circle cx="26" cy="26" r="24" fill="gold"/></svg>');
    fixture(`<img id="badge" src="${star}" width="52" height="52" alt="Star" style="display:block;margin:20px"><svg id="ico" width="52" height="52" style="display:block"><circle cx="26" cy="26" r="20"/></svg>`);
    r = rig();
    const s = r.open('a');
    const l = s.liftRegion(r.id($('#badge')), { maxDurationMs: 2000 });
    expect(l?.strategy).toBe('clone');
    const clone = r.proxyHost.firstElementChild?.firstElementChild;
    expect(clone?.tagName).toBe('IMG');
    expect(clone?.getAttribute('src')).toBe(star);
    l?.release();
    const i = s.liftRegion(r.id($('#ico')), { maxDurationMs: 2000 });
    expect(i?.strategy).toBe('clone');
    i?.release();
  });

  it('不满足条件（含表单控件 / 媒体 / 自定义元素、过大）时不提供整块代理', () => {
    fixture(`
      <div id="v" style="width:200px;height:80px"><video></video></div>
      <div id="ce" style="width:200px;height:80px"><x-widget></x-widget></div>
      <div id="huge" style="width:100vw;height:50vh">big</div>`);
    r = rig();
    const s = r.open('a');
    expect(s.liftRegion(r.id($('#v')), { maxDurationMs: 1000 })).toBeNull();
    expect(s.liftRegion(r.id($('#ce')), { maxDurationMs: 1000 })).toBeNull();
    expect(s.liftRegion(r.id($('#huge')), { maxDurationMs: 1000 })).toBeNull();
  });

  it('宿主 cancel 了隐形动画：以 host-cancel 释放，代理体随之移除', async () => {
    fixture(`<span id="b" style="${BADGE}">x</span>`);
    r = rig();
    const l = r.open('a').liftRegion(r.id($('#b')), { maxDurationMs: 2000 });
    let why = '';
    l?.onRevoked((x) => (why = x));
    await nextFrame();
    for (const a of $('#b').getAnimations()) a.cancel();
    await nextFrame();
    expect(why).toBe('host-cancel');
  });
});

describe('渐变解析', () => {
  it('角度、方向关键字与色标位置', () => {
    expect(parseLinearGradient('linear-gradient(90deg, rgb(255, 0, 0) 0%, rgb(0, 0, 255) 100%)')).toEqual({ angleRad: Math.PI / 2, stops: [[0, 'rgb(255, 0, 0)'], [1, 'rgb(0, 0, 255)']] });
    expect(parseLinearGradient('linear-gradient(to right, red, blue)')?.angleRad).toBeCloseTo(Math.PI / 2);
    expect(parseLinearGradient('linear-gradient(rgb(1, 2, 3), rgb(4, 5, 6))')?.stops).toEqual([[0, 'rgb(1, 2, 3)'], [1, 'rgb(4, 5, 6)']]);
    expect(parseLinearGradient('radial-gradient(red, blue)')).toBeNull();
  });
});

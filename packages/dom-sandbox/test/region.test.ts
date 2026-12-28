import { diffDomSnapshots, takeDomSnapshot } from '@pawge/testkit';
import { afterEach, describe, expect, it } from 'vitest';
import { parseLinearGradient } from '../src/index.js';
import { cleanup, fixture, flushObservers, nextFrame, pawgeAnimations, rig, type Rig } from './helpers.js';

const $ = (sel: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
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

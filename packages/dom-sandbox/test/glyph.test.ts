import { diffDomSnapshots, takeDomSnapshot } from '@pawge/testkit';
import { userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it } from 'vitest';
import { highlightSupported } from '../src/index.js';
import { cleanup, fixture, flushObservers, frames, nextFrame, rig, type Rig } from './helpers.js';

const $ = (sel: string, root: ParentNode = document): HTMLElement => {
  const el = root.querySelector<HTMLElement>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const HEADING = 'font: 700 28px/1.3 serif; margin: 20px; color: rgb(20, 30, 40); background: #fff';
const hasHighlight = highlightSupported(window);

function highlightNames(): string[] {
  const reg = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
  return reg ? [...reg.keys()] : [];
}

describe('T2 文字租约（蓝图 5.3 文字代理）', () => {
  let r: Rig;
  afterEach(cleanup);

  it.runIf(hasHighlight)('隐去单字：只追加隐字表与注册共享高亮；释放后 domSnapshot 恒等', async () => {
    fixture(`<h1 id="h" style="${HEADING}">Pawge 你好</h1>`);
    const hostSheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [hostSheet];
    r = rig();
    const before = takeDomSnapshot();
    const l = r.open('a').liftGlyph(r.id($('#h')));
    expect(l).not.toBeNull();
    expect(l?.char).toBe('P');
    expect(l?.typography.color).toBe('rgb(20, 30, 40)');
    expect(l?.typography.fontSizePx).toBe(28);
    // 代理字下一帧才画得出来：这一帧原字还在，不然字会闪一下
    expect(highlightNames()).not.toContain('pawge-hidden');
    await nextFrame();
    expect(document.adoptedStyleSheets.length).toBe(2);
    expect(document.adoptedStyleSheets[0]).toBe(hostSheet);
    expect(highlightNames()).toContain('pawge-hidden');
    const rect = l?.getCurrentOriginRect();
    expect(rect?.width).toBeGreaterThan(5);
    l?.release();
    expect([...document.adoptedStyleSheets]).toEqual([hostSheet]);
    expect(highlightNames()).not.toContain('pawge-hidden');
    await flushObservers();
    expect(diffDomSnapshots(before, takeDomSnapshot())).toEqual([]);
    expect(r.sandbox.selfCheck()).toEqual([]);
    document.adoptedStyleSheets = [];
  });

  it('字宽写成百分比的（font-stretch）：拼出来的 font 画布认得，不退回 10px 的缺省字体', () => {
    fixture(['75%', '100%', '110%', 'condensed'].map((w, i) => `<h1 id="h${String(i)}" style="${HEADING};font-stretch:${w}">Pawge</h1>`).join(''));
    r = rig();
    const s = r.open('a');
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) throw new Error('setup');
    for (const [i, word] of [/\bcondensed/, /^(?!.*(condensed|expanded))/, /semi-expanded/, /\bcondensed/].entries()) {
      const l = s.liftGlyph(r.id($(`#h${String(i)}`)));
      ctx.font = '10px sans-serif';
      ctx.font = l?.typography.font ?? '';
      expect(ctx.font).toContain('28px');
      expect(l?.typography.font).toMatch(word);
      l?.release();
    }
  });

  it.runIf(hasHighlight)('还没来得及藏就放手：隐字表从没挂上，放手也不去动它', async () => {
    fixture(`<h1 id="h" style="${HEADING}">Quick</h1>`);
    r = rig();
    const before = takeDomSnapshot();
    r.open('a').liftGlyph(r.id($('#h')))?.release();
    await frames(2);
    expect(highlightNames()).not.toContain('pawge-hidden');
    expect(document.adoptedStyleSheets.length).toBe(0);
    expect(diffDomSnapshots(before, takeDomSnapshot())).toEqual([]);
  });

  it('字素切分：emoji、组合附加符号与汉字都作为完整一字；prefer end / nearPoint', () => {
    fixture(`<p id="p" style="${HEADING}">ab 👍🏽 é 字</p>`);
    r = rig();
    const s = r.open('a');
    const end = s.liftGlyph(r.id($('#p')), { prefer: 'end' });
    expect(end?.char).toBe('字');
    end?.release();
    const p = $('#p');
    const range = document.createRange();
    const text = p.firstChild as Text;
    const at = text.data.indexOf('👍');
    range.setStart(text, at);
    range.setEnd(text, at + '👍🏽'.length);
    const box = range.getBoundingClientRect();
    const near = s.liftGlyph(r.id(p), { prefer: 'nearPoint', x: box.left + box.width / 2, y: box.top + box.height / 2 });
    expect(near?.char).toBe('👍🏽');
    near?.release();
    const at2 = text.data.indexOf('é');
    range.setStart(text, at2);
    range.setEnd(text, at2 + 2);
    const box2 = range.getBoundingClientRect();
    const comb = s.liftGlyph(r.id(p), { prefer: 'nearPoint', x: box2.left + 1, y: box2.top + box2.height / 2 });
    expect(comb?.char).toBe('é');
  });

  it('text-transform 套用到代理字；复杂文字与连字处不可抠', () => {
    fixture(`
      <h2 id="up" style="${HEADING};text-transform:uppercase">pawge</h2>
      <p id="ar" lang="ar" style="${HEADING}">مرحبا</p>
      <p id="lig" style="${HEADING}">fi</p>`);
    r = rig();
    const s = r.open('a');
    const up = s.liftGlyph(r.id($('#up')));
    expect(up?.char).toBe('P');
    up?.release();
    expect(s.liftGlyph(r.id($('#ar')))).toBeNull();
    expect(s.liftGlyph(r.id($('#lig')))).toBeNull();
  });

  it.runIf(hasHighlight)('Ctrl+C 复制内容与原文逐字节一致，且复制让文字租约当帧让位', async () => {
    fixture(`<h1 id="h" style="${HEADING}">Copy me exactly</h1>`);
    r = rig();
    const original = $('#h').textContent;
    const l = r.open('a').liftGlyph(r.id($('#h')), { prefer: 'start' });
    let copied = null as string | null;
    let leaseActiveAtCopy = undefined as boolean | undefined;
    document.addEventListener('copy', () => {
      copied = document.getSelection()?.toString() ?? null;
      leaseActiveAtCopy = l?.active;
    }, { once: true });
    const sel = document.getSelection();
    const range = document.createRange();
    range.selectNodeContents($('#h'));
    sel?.removeAllRanges();
    sel?.addRange(range);
    await frames(2); // selectionchange 先到：选区触及租约即让位
    expect(l?.active).toBe(false);
    await userEvent.keyboard('{ControlOrMeta>}c{/ControlOrMeta}');
    await frames(1);
    // 个别无头引擎不为合成按键派发 copy：此时以复制命令触发同一路径
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- 测试兜底：没有别的同步触发 copy 的方式
    if (copied === null) document.execCommand('copy');
    expect(copied ?? sel?.toString()).toBe(original);
    if (leaseActiveAtCopy !== undefined) expect(leaseActiveAtCopy).toBe(false);
    sel?.removeAllRanges();
  });

  it.runIf(hasHighlight)('宿主整体重设 adoptedStyleSheets 挤掉隐字表：以 host-override 干净释放，不与宿主争抢', async () => {
    fixture(`<h1 id="h" style="${HEADING}">Override</h1><h1 id="h2" style="${HEADING}">Again</h1>`);
    r = rig();
    const s = r.open('a');
    const l = s.liftGlyph(r.id($('#h')));
    let why = '';
    l?.onRevoked((x) => (why = x));
    await nextFrame();
    const frameworkSheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [frameworkSheet];
    await frames(2);
    expect(why).toBe('host-override');
    expect([...document.adoptedStyleSheets]).toEqual([frameworkSheet]);
    expect(highlightNames()).not.toContain('pawge-hidden');
    // 之后的新租约照常追加，不改动宿主表
    const l2 = s.liftGlyph(r.id($('#h2')));
    expect(l2).not.toBeNull();
    await nextFrame();
    expect(highlightNames()).toContain('pawge-hidden');
    expect(document.adoptedStyleSheets[0]).toBe(frameworkSheet);
    l2?.release();
    expect([...document.adoptedStyleSheets]).toEqual([frameworkSheet]);
    document.adoptedStyleSheets = [];
  });

  it('宿主改写文字（活动 Range 失效或折叠）即以 host-mutation 释放，绝不隐错字', async () => {
    fixture(`<h1 id="h" style="${HEADING}">Mutate</h1>`);
    r = rig();
    const l = r.open('a').liftGlyph(r.id($('#h')));
    let why = '';
    l?.onRevoked((x) => (why = x));
    ($('#h').firstChild as Text).data = 'Changed';
    await flushObservers();
    expect(why).toBe('host-mutation');
    expect(l?.getCurrentOriginRect()).toBeNull();
  });

  it.runIf(hasHighlight)('Open Shadow 内的文字：隐字表按引用计数挂入该 shadowRoot，释放后移除', async () => {
    fixture(`<div id="host"></div>`);
    const sr = $('#host').attachShadow({ mode: 'open' });
    const h = document.createElement('h1');
    h.setAttribute('style', HEADING);
    h.append('Shadow text');
    sr.append(h);
    r = rig();
    const s = r.open('a');
    const l = s.liftGlyph(r.id(h));
    expect(l).not.toBeNull();
    await nextFrame();
    expect(sr.adoptedStyleSheets.length).toBe(1);
    expect(document.adoptedStyleSheets.length).toBe(0);
    l?.release();
    expect(sr.adoptedStyleSheets.length).toBe(0);
  });

  it('无 Highlight 回退：纯色背景下在代理层放同色遮罩片；非纯色背景不可抠', async () => {
    fixture(`
      <h1 id="solid" style="${HEADING};background:rgb(250, 240, 230)">Solid</h1>
      <h1 id="img" style="${HEADING};background:linear-gradient(red, blue)">Gradient</h1>`);
    r = rig({ highlightApi: false });
    const s = r.open('a');
    expect(s.canLease(r.id($('#img')), 'glyph')).toBe(false);
    const l = s.liftGlyph(r.id($('#solid')));
    expect(l).not.toBeNull();
    await nextFrame();
    const mask = r.proxyHost.lastElementChild as HTMLElement | null;
    expect(mask?.style.background).toBe('rgb(250, 240, 230)');
    const rect = l?.getCurrentOriginRect();
    expect(Math.abs(parseFloat(mask?.style.left ?? '0') - (rect?.x ?? 0))).toBeLessThan(1);
    expect(highlightNames()).not.toContain('pawge-hidden');
    l?.release();
    expect(r.proxyHost.childElementCount).toBe(0);
  });

  it('drawProxy 在 fxOver 画布上按原字体绘制代理字块', () => {
    fixture(`<h1 id="h" style="${HEADING}">W</h1>`);
    r = rig();
    const l = r.open('a').liftGlyph(r.id($('#h')));
    const canvas = document.createElement('canvas');
    canvas.width = 100;
    canvas.height = 100;
    const ctx = canvas.getContext('2d');
    if (!ctx || !l) throw new Error('setup');
    l.drawProxy(ctx, 50, 50, 0.3, 1.2);
    const data = ctx.getImageData(0, 0, 100, 100).data;
    let ink = 0;
    for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) > 0) ink++;
    expect(ink).toBeGreaterThan(50);
    l.release();
    ctx.clearRect(0, 0, 100, 100);
    l.drawProxy(ctx, 50, 50, 0, 1); // 释放后不再绘制
    expect(ctx.getImageData(0, 0, 100, 100).data.some((v) => v !== 0)).toBe(false);
  });
});

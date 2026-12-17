import { diffDomSnapshots, takeDomSnapshot } from '@pawge/testkit';
import { afterEach, describe, expect, it } from 'vitest';
import { composeTransform, luminanceOf, smoothKeyframes, supportsCompositeAdd, FlashGuard } from '../src/index.js';
import { cleanup, fixture, flushObservers, frames, nextFrame, pawgeAnimations, rig, type Rig } from './helpers.js';

const CARD = 'width:200px;height:50px;margin:20px;background:#fff;border:1px solid #ccc';
const $ = (sel: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};

describe('T1 合成租约（蓝图 5.2、5.5 第 4 条）', () => {
  let r: Rig;
  afterEach(cleanup);

  it('没有 WAAPI composite: add 的引擎（蓝图 11.5）：不签合成与裁剪租约，技能按阶梯降到 T0', () => {
    expect(supportsCompositeAdd(window)).toBe(true);
    // 旧引擎忽略未知的 composite 选项：读回来不是 'add'
    const fake = { KeyframeEffect: function KeyframeEffect() { return { composite: 'replace' }; }, Element: window.Element } as unknown as Window & typeof globalThis;
    expect(supportsCompositeAdd(fake)).toBe(false);
    expect(supportsCompositeAdd({ Element: window.Element } as unknown as Window & typeof globalThis)).toBe(false);
    fixture(`<div id="c" style="${CARD}">press me</div>`);
    r = rig({ compositeAdd: false });
    const s = r.open('a');
    expect(s.canLease(r.id($('#c')), 'composite')).toBe(false);
    expect(s.canLease(r.id($('#c')), 'clip')).toBe(false);
    expect(s.composite(r.id($('#c')), { maxDurationMs: 2000 })).toBeNull();
  });

  it('保持型效果：不写 style 属性、不回流兄弟；释放后 domSnapshot 与签发前恒等', async () => {
    fixture(`<div id="c" style="${CARD}">press me</div><div id="sib" style="${CARD}">sibling</div>`);
    r = rig();
    const before = takeDomSnapshot();
    const sibBefore = $('#sib').getBoundingClientRect().top;
    const l = r.open('a').composite(r.id($('#c')), { maxDurationMs: 2000 });
    expect(l).not.toBeNull();
    l?.set({ translate: '0px 6px', scale: '0.96', opacity: 0.8 });
    await nextFrame();
    const cs = getComputedStyle($('#c'));
    expect(cs.transform).not.toBe('none');
    expect(Number(cs.opacity)).toBeCloseTo(0.8, 2);
    expect($('#c').getAttribute('style')).toBe(CARD);
    expect($('#sib').getBoundingClientRect().top).toBe(sibBefore);
    for (let i = 0; i < 10; i++) {
      l?.set({ translate: `0px ${String(i)}px` });
      await nextFrame();
    }
    l?.release();
    expect(getComputedStyle($('#c')).transform).toBe('none');
    await flushObservers();
    expect(diffDomSnapshots(before, takeDomSnapshot())).toEqual([]);
    expect(r.diagnostics).toEqual([]);
  });

  it('叠加在宿主自身变换之上（composite: add），宿主 transition 不被触发', async () => {
    fixture(`<div id="c" style="${CARD};transform:rotate(10deg);transition:transform 2s">x</div>`);
    r = rig();
    let transitions = 0;
    $('#c').addEventListener('transitionrun', () => transitions++);
    const l = r.open('a').composite(r.id($('#c')), { maxDurationMs: 2000 });
    l?.set({ translate: '0px 8px' });
    await frames(2);
    const m = new DOMMatrix(getComputedStyle($('#c')).transform);
    expect(Math.atan2(m.b, m.a)).toBeCloseTo((10 * Math.PI) / 180, 3);
    expect(Math.hypot(m.e, m.f)).toBeGreaterThan(7);
    l?.release();
    await frames(2);
    expect(transitions).toBe(0);
    const back = new DOMMatrix(getComputedStyle($('#c')).transform);
    expect(back.e).toBeCloseTo(0, 3);
    expect(back.f).toBeCloseTo(0, 3);
    expect(Math.atan2(back.b, back.a)).toBeCloseTo((10 * Math.PI) / 180, 4);
  });

  it('play()：一次性关键帧结束后回到保持值；被撤销时 Promise 照常结算', async () => {
    fixture(`<div id="c" style="${CARD}">x</div>`);
    r = rig();
    const l = r.open('a').composite(r.id($('#c')), { maxDurationMs: 2000 });
    l?.set({ translate: '0px 4px' });
    await (l?.play([{ translate: '0px 0px' }, { translate: '0px 12px' }, { translate: '0px 0px' }], { durationMs: 80 }) ?? Promise.resolve());
    await nextFrame();
    expect(new DOMMatrix(getComputedStyle($('#c')).transform).f).toBeCloseTo(4, 1);
    const p = l?.play([{ opacity: 1 }, { opacity: 0.5 }], { durationMs: 5000 });
    l?.release();
    await expect(p).resolves.toBeUndefined();
    expect(pawgeAnimations()).toEqual([]);
  });

  it('宿主以 !important 锁定同一属性：首帧检测到不生效，以 host-override 释放', async () => {
    fixture(`<style>#c { transform: none !important; }</style><div id="c" style="${CARD}">x</div>`);
    r = rig();
    const l = r.open('a').composite(r.id($('#c')), { maxDurationMs: 2000 });
    let why = '';
    l?.onRevoked((x) => (why = x));
    l?.set({ translate: '0px 6px' });
    await frames(3);
    expect(why).toBe('host-override');
    expect(pawgeAnimations()).toEqual([]);
  });

  it('宿主或第三方脚本 cancel() 了 Pawge 的动画：以 host-cancel 释放', async () => {
    fixture(`<div id="c" style="${CARD}">x</div>`);
    r = rig();
    const l = r.open('a').composite(r.id($('#c')), { maxDurationMs: 2000 });
    let why = '';
    l?.onRevoked((x) => (why = x));
    l?.set({ rotate: '4deg' });
    for (const a of $('#c').getAnimations()) a.cancel();
    await frames(2);
    expect(why).toBe('host-cancel');
  });

  it('宿主已有 clip-path：canLease(clip) 为假，强行设置 clipPath 以 host-override 释放', () => {
    fixture(`<div id="c" style="${CARD};clip-path:inset(0 round 6px)">x</div>`);
    r = rig();
    const s = r.open('a');
    expect(s.canLease(r.id($('#c')), 'clip')).toBe(false);
    const l = s.composite(r.id($('#c')), { maxDurationMs: 2000 });
    let why = '';
    l?.onRevoked((x) => (why = x));
    l?.set({ clipPath: 'polygon(0 0, 90% 0, 100% 10%, 100% 100%, 0 100%)' });
    expect(why).toBe('host-override');
  });

  it('LeaseGeometryView：持有期间冻结并报告顶边中点位移，释放后解冻', async () => {
    fixture(`<div id="c" style="${CARD}">x</div>`);
    r = rig();
    const id = r.id($('#c'));
    const l = r.open('a').composite(id, { maxDurationMs: 2000 });
    expect(r.sandbox.geometry.isFrozen(id)).toBe(true);
    l?.set({ translate: '0px 5px' });
    await nextFrame();
    const off = r.sandbox.geometry.effectOffset(id);
    expect(off?.dy).toBeCloseTo(5, 1);
    expect(off?.dx).toBeCloseTo(0, 1);
    l?.set({ rotate: '90deg', transformOrigin: '50% 100%' });
    await nextFrame();
    const rot = r.sandbox.geometry.effectOffset(id);
    expect(rot?.rotRad).toBeCloseTo(Math.PI / 2, 3);
    l?.release();
    expect(r.sandbox.geometry.isFrozen(id)).toBe(false);
    expect(r.sandbox.geometry.effectOffset(id)).toBeNull();
  });

  it('transformOrigin 用一对平移包住自身变换实现，不改写宿主的 transform-origin', async () => {
    fixture(`<div id="c" style="${CARD}">x</div>`);
    r = rig();
    const l = r.open('a').composite(r.id($('#c')), { maxDurationMs: 2000 });
    const before = $('#c').getBoundingClientRect();
    l?.set({ rotate: '180deg', transformOrigin: 'left top' });
    await nextFrame();
    const after = $('#c').getBoundingClientRect();
    // 绕左上角转 180°：盒子翻到左上方
    expect(after.right).toBeCloseTo(before.left, 0);
    expect(after.bottom).toBeCloseTo(before.top, 0);
    expect(getComputedStyle($('#c')).transformOrigin).toBe('101px 26px');
    l?.release();
  });
});

describe('光敏安全（蓝图 5.5 第 7 条）', () => {
  it('实时 set：每秒大幅翻转超过 3 次的部分被平滑', () => {
    let t = 0;
    const g = new FlashGuard(false, () => t);
    const values: number[] = [];
    for (let i = 0; i < 10; i++) {
      t = i * 50;
      values.push(g.filter({ opacity: i % 2 === 0 ? 1 : 0 }).opacity ?? 1);
    }
    let flips = 0;
    for (let i = 1; i < values.length; i++) if (Math.abs((values[i] ?? 0) - (values[i - 1] ?? 0)) >= 0.5) flips++;
    expect(flips).toBeLessThanOrEqual(4);
  });

  it('大面积目标：亮度只能缓变', () => {
    const g = new FlashGuard(true, () => 0);
    expect(g.filter({ opacity: 0 }).opacity).toBeCloseTo(0.92, 5);
    expect(luminanceOf(g.filter({ filter: 'brightness(3)' })) ?? 0).toBeLessThan(1.2);
  });

  it('play 关键帧：1 秒内 10 次明暗交替被收拢到上限以内', () => {
    const frames = Array.from({ length: 11 }, (_, i) => ({ opacity: i % 2 === 0 ? 1 : 0 }));
    const out = smoothKeyframes(frames, 1000, false);
    let big = 0;
    for (let i = 1; i < out.length; i++) if (Math.abs((out[i]?.opacity ?? 0) - (out[i - 1]?.opacity ?? 0)) >= 0.5) big++;
    expect(big).toBeLessThanOrEqual(4);
  });
});

describe('合成样式换算', () => {
  it('独立变换属性折算为 transform 函数列表，原点用平移包住', () => {
    expect(composeTransform({ translate: '1px 2px', rotate: '3deg', scale: '1.1' }, null)).toBe('translate(1px, 2px) rotate(3deg) scale(1.1, 1.1)');
    expect(composeTransform({}, null)).toBe('none');
    expect(composeTransform({ rotate: '10deg', transformOrigin: '0 0' }, { width: 100, height: 40, hostOriginX: 50, hostOriginY: 20 })).toBe('translate(-50px, -20px) rotate(10deg) translate(50px, 20px)');
  });
});

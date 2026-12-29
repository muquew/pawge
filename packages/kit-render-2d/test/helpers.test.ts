import type { ContactMarker } from '@pawge/contracts';
import { frameInput } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BLINK_SEC, ExpressionBlender, GazeAndTurnSolver, HitTestHelper, PaletteRemapper, contrastRatio, darkThemeOutline, parseColor, ParticlePool, SpriteAnimator } from '../src/index.js';

describe('ParticlePool：120 粒子零 GC', () => {
  it('满了覆盖最老的；存活数不超过容量；寿命到期归零', () => {
    const pool = new ParticlePool(120, () => 0.5);
    for (let i = 0; i < 30; i++) pool.emit('spark', 0, 0, { count: 10, lifeSec: 1 });
    expect(pool.alive).toBe(120);
    pool.step(0.5);
    expect(pool.alive).toBe(120);
    pool.step(1);
    expect(pool.alive).toBe(0);
  });

  it('绘制返回包围盒；音符与爱心向上飘', () => {
    const pool = new ParticlePool(120, () => 0.5);
    pool.emit('heart', 100, 100, { count: 3, speed: 0, lifeSec: 2 });
    for (let i = 0; i < 30; i++) pool.step(1 / 60);
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return;
    const b = pool.render(ctx);
    expect(b).not.toBeNull();
    expect((b?.y ?? 0) + (b?.height ?? 0) / 2).toBeLessThan(100);
  });
});

describe('GazeAndTurnSolver', () => {
  it('眼珠平滑跟随注视点；转身过半时翻转；views 后端给出五档视角', () => {
    const g = new GazeAndTurnSolver({ random: () => 0.5 });
    g.reset(1);
    let s = g.state('flip');
    for (let i = 0; i < 60; i++) s = g.step(1 / 60, frameInput('idle', { x: 400, gazeTarget: { x: 100, y: 540 }, facing: -1 }), 540, 200, 'views');
    expect(s.eyeX).toBeLessThan(-0.9);
    expect(s.turn).toBeLessThan(0);
    expect(s.flip).toBe(-1);
    expect(s.view).toBeLessThan(0);
    for (let i = 0; i < 120; i++) s = g.step(1 / 60, frameInput('idle', { turnTarget: 1 }), 540, 200, 'views');
    expect(s.view).toBe(2);
  });
});

describe('ExpressionBlender', () => {
  it('切换表情在 0.15s 内交叉淡化，权重和为 1', () => {
    const e = new ExpressionBlender({ random: () => 0.5 });
    e.step(1 / 60, 'neutral', 'normal');
    let s = e.step(0.05, 'happy', 'normal');
    const sum = [...s.weights.values()].reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 9);
    expect(s.weights.get('happy')).toBeGreaterThan(0);
    expect(s.weights.get('neutral')).toBeGreaterThan(0);
    s = e.step(0.2, 'happy', 'normal');
    expect(s.weights.get('happy')).toBe(1);
    expect(s.dominant).toBe('happy');
  });

  it('眨眼频率随 blinkMode：fast > normal > slow；sleepy 不叠加眨眼', () => {
    const count = (mode: 'fast' | 'normal' | 'slow', expr = 'neutral'): number => {
      const e = new ExpressionBlender({ random: () => 0.5 });
      let blinks = 0;
      let open = true;
      for (let i = 0; i < 60 * 60; i++) {
        const s = e.step(1 / 60, expr, mode);
        if (open && s.eyeOpen < 0.5) blinks++;
        open = s.eyeOpen >= 0.5;
      }
      return blinks;
    };
    expect(count('fast')).toBeGreaterThan(count('normal'));
    expect(count('normal')).toBeGreaterThan(count('slow'));
    expect(count('normal', 'sleepy')).toBe(0);
    expect(BLINK_SEC).toBeLessThan(0.2);
  });
});

describe('PaletteRemapper', () => {
  const palette = { base: '#9aa3ad', accent: '#f2b84b', outline: '#5b6470', shade: '#7b848e' };

  it('解析三种写法，非法令牌报错', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255]);
    expect(parseColor('#102030')).toEqual([16, 32, 48]);
    expect(parseColor('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
    expect(() => parseColor('teal')).toThrow();
  });

  it('拟态：令牌平滑过渡到目标色的明暗变体，保持明暗关系；还原后回到原色', () => {
    const r = new PaletteRemapper(palette, { transitionSec: 0.4 });
    for (let i = 0; i < 120; i++) r.step(1 / 60, [40, 160, 60], 'light');
    const base = r.rgb('base');
    expect(Math.abs(base[0] - 40)).toBeLessThan(3);
    expect(Math.abs(base[1] - 160)).toBeLessThan(3);
    const lum = (c: readonly number[]): number => 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
    expect(lum(r.rgb('outline'))).toBeLessThan(lum(base));
    for (let i = 0; i < 120; i++) r.step(1 / 60, null, 'light');
    expect(r.rgb('base').map(Math.round)).toEqual(parseColor(palette.base));
    expect(r.css('base')).toBe('rgb(154,163,173)');
  });

  it('强度：只往目标色走一部分（心情色、睡着后慢慢随了台面），camo 固定色按同一比例', () => {
    const r = new PaletteRemapper(palette, { transitionSec: 0.2 });
    for (let i = 0; i < 120; i++) r.step(1 / 60, [40, 160, 60], 'light', 0.5);
    const full = new PaletteRemapper(palette, { transitionSec: 0.2 });
    for (let i = 0; i < 120; i++) full.step(1 / 60, [40, 160, 60], 'light');
    const orig = parseColor(palette.base);
    const half = r.rgb('base');
    const all = full.rgb('base');
    for (let k = 0; k < 3; k++) expect(half[k] ?? 0).toBeCloseTo(((orig[k] ?? 0) + (all[k] ?? 0)) / 2, 0);
    const light: [number, number, number] = [220, 230, 240];
    const camoHalf = r.camo(light);
    const camoAll = full.camo(light);
    for (let k = 0; k < 3; k++) expect(camoHalf[k] ?? 0).toBeCloseTo(((light[k] ?? 0) + (camoAll[k] ?? 0)) / 2, 0);
  });

  it('apart：不跟着变的颜色（眼白）只在目标色和它几乎一样时压暗，免得融进身子里没了', () => {
    const white: [number, number, number] = [255, 255, 255];
    const lum = (c: readonly number[]): number => 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
    const on = (to: [number, number, number], strength = 1): PaletteRemapper => {
      const r = new PaletteRemapper(palette, { transitionSec: 0.4 });
      for (let i = 0; i < 120; i++) r.step(1 / 60, to, 'light', strength);
      return r;
    };
    expect(new PaletteRemapper(palette).apart(white)).toEqual(white);
    expect(on([40, 160, 60]).apart(white)).toEqual(white);
    // 高兴时只带一层浅色：身子还是本色，眼白照旧
    expect(on([230, 245, 235], 0.3).apart(white)).toEqual(white);
    const card = on([255, 255, 255]);
    expect(lum(card.rgb('base')) - lum(card.apart(white))).toBeGreaterThan(60);
    expect(card.apart(white, true).map(Math.round)).toEqual(card.apart(white).map(Math.round));
    for (let i = 0; i < 120; i++) card.step(1 / 60, null, 'light');
    expect(card.apart(white).map(Math.round)).toEqual(white);
  });

  it('camo：原作固定色随拟态按同一明度规则映射，权重与令牌同一条曲线；还原后回到原色', () => {
    const r = new PaletteRemapper(palette, { transitionSec: 0.4 });
    const light: [number, number, number] = [220, 230, 240];
    expect(r.camo(light)).toEqual(light);
    expect(r.camo(light, true)).toEqual(light);
    expect(r.overrideWeight()).toBe(0);
    for (let i = 0; i < 120; i++) r.step(1 / 60, [40, 160, 60], 'light');
    expect(r.overrideWeight()).toBeGreaterThan(0.99);
    // 与主色同明度的固定色落在目标色上；更亮的固定色映射得更亮，色相跟着目标走
    const same = r.camo(parseColor(palette.base));
    expect(Math.abs(same[1] - 160)).toBeLessThan(4);
    const lit = r.camo(light);
    expect(lit[1]).toBeGreaterThan(same[1]);
    expect(lit[1]).toBeGreaterThan(lit[0]);
    expect(r.camo(light, true).map(Math.round)).toEqual(lit.map(Math.round));
    for (let i = 0; i < 120; i++) r.step(1 / 60, null, 'light');
    expect(r.overrideWeight()).toBeLessThan(0.01);
    expect(r.camo(light).map(Math.round)).toEqual(light);
    // 还原途中没有终点：goal 取原色
    expect(r.camo(light, true)).toEqual(light);
  });

  it('暗色主题描边：至少提亮 18%，深色描边自适应提到对 #111111 不低于 3:1', () => {
    const dark: [number, number, number] = [17, 17, 17];
    for (const hex of ['#3c3633', '#000000', '#5b6470', '#8a5a3a']) {
      const out = darkThemeOutline(parseColor(hex));
      expect(contrastRatio(out, dark)).toBeGreaterThanOrEqual(3);
    }
    // 已经达标的描边只按下限提亮，不额外变浅
    const light = parseColor('#8a8a8a');
    const lifted = darkThemeOutline(light);
    expect(lifted[0]).toBeCloseTo(0x8a + (255 - 0x8a) * 0.18, 5);
    const r = new PaletteRemapper({ ...palette, outline: '#3c3633' }, { transitionSec: 0 });
    r.step(1 / 60, null, 'dark');
    expect(contrastRatio(r.rgb('outline'), dark)).toBeGreaterThanOrEqual(3);
    r.step(1 / 60, null, 'light');
    expect(r.rgb('outline').map(Math.round)).toEqual([60, 54, 51]);
  });
});

describe('SpriteAnimator', () => {
  it('进入声明了标记的帧时发出标记，大 dt 跨多帧也不漏；非循环停在末帧', () => {
    const a = new SpriteAnimator();
    a.play('stomp', { frames: [{ durationMs: 50 }, { durationMs: 50 }, { durationMs: 50 }, { durationMs: 50 }], loop: false, markers: { footDown: 2, release: 3 } });
    expect(a.step(0.03)).toEqual([]);
    expect(a.step(0.2)).toEqual(['footDown', 'release']);
    expect(a.finished).toBe(true);
    expect(a.frame).toBe(3);
    a.play('walk', { frames: [{ durationMs: 100 }, { durationMs: 100 }], loop: true, markers: { footDown: 0 } });
    const got: ContactMarker[] = [];
    for (let i = 0; i < 60; i++) a.step(1 / 60, got);
    expect(got.length).toBe(5);
  });
});

describe('HitTestHelper', () => {
  it('128 × 128 离屏 alpha 拾取：圆内命中、包围盒角落不命中；平移后跟随', () => {
    const h = new HitTestHelper();
    const draw = (ctx: CanvasRenderingContext2D): void => {
      ctx.beginPath();
      ctx.arc(150, 150, 50, 0, Math.PI * 2);
      ctx.fill();
    };
    h.update({ x: 100, y: 100, width: 100, height: 100 }, 1, draw);
    expect(h.hitTest(150, 150)).toBe(true);
    expect(h.hitTest(105, 105)).toBe(false);
    expect(h.hitTest(250, 150)).toBe(false);
    h.translate({ x: 300, y: 100, width: 100, height: 100 });
    expect(h.hitTest(350, 150)).toBe(true);
    expect(h.hitTest(150, 150)).toBe(false);
  });
});

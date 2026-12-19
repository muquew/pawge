import { createPixelPuppet, darkThemeOutline, parseColor, toCss, validatePixelPack } from '@pawge/kit-render-2d';
import { createVerletChain } from '@pawge/kit-motion';
import { describePuppetConformance, frameInput, TEST_VIEWPORT, validateCapabilities } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { CHAMELEON_CHARACTER, CHAMELEON_CLIPS, CHAMELEON_EXPRESSIONS, CHAMELEON_PRIVATE_POSES, chameleonPixelPack, createChameleonPuppet } from '../src/index.js';

const character = CHAMELEON_CHARACTER;
const PACK = chameleonPixelPack();

function luminance(css: string): number {
  const lin = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = parseColor(css);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe('像素变色龙角色规格（蓝图 2.4、2.5）', () => {
  it('色板：叶绿主色、黄绿强调、蓝绿暗部与深青描边；描边对白底 >= 3:1，暗色主题运行时描边对黑底 >= 3:1', () => {
    expect(character.palette).toEqual({ base: '#74AB68', accent: '#F2E7C3', outline: '#2C2522', shade: '#3E7660' });
    expect(contrast(character.palette.outline, '#ffffff')).toBeGreaterThanOrEqual(3);
    expect(contrast(toCss(darkThemeOutline(parseColor(character.palette.outline))), '#111111')).toBeGreaterThanOrEqual(3);
  });

  it('heightPx 64，唯一方案是位打包像素（canvas2d）', () => {
    expect(character.heightPx).toBe(64);
    expect(character.variants).toEqual([{ id: 'pixel', nameKey: 'variant.pixel', renderMode: 'canvas2d' }]);
    expect(character.defaultVariant).toBe('pixel');
  });

  it('私有姿态与表情都有回退目标，且回退链终止在必备姿态 / 表情', () => {
    for (const p of [...character.poses, ...character.expressions].filter((x) => x.startsWith('x-'))) {
      const target = character.fallback[p];
      expect(target, p).toBeDefined();
      expect(target?.startsWith('x-')).toBe(false);
    }
  });
});

describe('像素变色龙的 PixelPack（蓝图 2.3、2.5.2）', () => {
  it('通过完整校验；整数像素倍率 2、8 位索引色', () => {
    expect(validatePixelPack(PACK)).toEqual([]);
    expect(PACK.pixelScale).toBe(2);
    expect(PACK.bitsPerPixel).toBe(8);
  });

  it('全部核心姿态、5.9 技能用到的动作姿态与四个私有姿态都有片段', () => {
    const need = ['windup', 'lick', 'pull', 'grab', 'carry', 'stomp', 'look', 'wave', 'shrug', ...CHAMELEON_PRIVATE_POSES];
    for (const p of [...character.poses.filter((x) => !x.startsWith('x-') && ['idle', 'walk', 'run', 'jump', 'fall', 'land', 'climb', 'hang', 'sit', 'lie', 'sleep', 'dragged', 'thrown', 'dizzy', 'peek', 'coverEyes', 'turnAway', 'interrupted'].includes(x)), ...need]) {
      expect(PACK.clips[p], p).toBeDefined();
    }
    expect(Object.keys(CHAMELEON_CLIPS).every((p) => (character.poses as ReadonlyArray<string>).includes(p))).toBe(true);
  });

  it('接触标记：吐舌在伸出与收回各发一次，步态落脚、跺脚、抓握、抛出都有标记', () => {
    expect(PACK.clips['x-tongueShot']?.markers).toMatchObject({ tongueReach: 2, tongueRetract: 5 });
    expect(PACK.clips['lick']?.markers).toMatchObject({ tongueReach: 1, tongueRetract: 3 });
    expect(PACK.clips['walk']?.markers?.footDown).toEqual([0, 3]);
    expect(PACK.clips['stomp']?.markers?.footDown).toBe(3);
    expect(PACK.clips['grab']?.markers?.grabClose).toBe(2);
    expect(PACK.clips['toss']?.markers?.release).toBe(2);
  });

  it('炮塔眼：一只大眼跟随视线；“东张西望”逐帧编排成整圈转动（前后上下都看到）', () => {
    expect(PACK.eyes?.length).toBe(1);
    expect(PACK.eyes?.[0]?.range).toBeGreaterThanOrEqual(2);
    const look = (PACK.clips['x-eyeSwivel']?.look ?? []).map((f) => f[0] ?? [0, 0]);
    expect(look.length).toBeGreaterThan(4);
    expect(Math.min(...look.map((l) => l[0]))).toBeLessThan(-0.5);
    expect(Math.max(...look.map((l) => l[0]))).toBeGreaterThan(0.5);
    expect(Math.min(...look.map((l) => l[1]))).toBeLessThan(-0.5);
    expect(Math.max(...look.map((l) => l[1]))).toBeGreaterThan(0.5);
  });

  it('全部 14 个表情（12 个核心 + 2 个私有）都有眼珠、表情层与嘴型；张嘴类片段不叠表情嘴', () => {
    for (const e of character.expressions) {
      const x = PACK.expressions?.[e];
      expect(x, e).toBeDefined();
      expect(x?.pupils?.length, e).toBe(1);
      expect(x?.mouth, e).toBeDefined();
    }
    expect(Object.keys(CHAMELEON_EXPRESSIONS).sort()).toEqual([...character.expressions].sort());
    for (const p of ['lick', 'pull', 'x-tongueShot', 'carry', 'catch']) expect(PACK.clips[p]?.mouth, p).toBe('baked');
  });

  it('捂眼与倒挂把眼睛画进躯体帧（不叠眼珠），背身闭眼', () => {
    expect(PACK.clips['coverEyes']?.eyes).toBe('hidden');
    expect(PACK.clips['x-tailHang']?.eyes).toBe('hidden');
    expect(PACK.clips['turnAway']?.eyes).toBe('closed');
  });

  it('拟态换色从头到尾扫过（paletteSweepSec > 0），身体全部走色板令牌，只有嘴腔、舌头、虹膜两色、瞳孔、高光与腮红是固定色', () => {
    expect(PACK.paletteSweepSec ?? 0).toBeGreaterThan(0);
    const fixed = PACK.palette.filter((c) => 'color' in c);
    expect(fixed.length).toBe(7);
    expect(PACK.palette.length - fixed.length).toBe(12);
  });

  it('能力声明合规；每个姿态都画出非空包围盒；站立高度等于 heightPx（±10%），脚底在原点', () => {
    const p = createChameleonPuppet('pixel');
    expect(validateCapabilities(p.capabilities, character)).toEqual([]);
    expect(p.capabilities.paletteOverride).toBe(true);
    p.mount(TEST_VIEWPORT);
    for (const pose of character.poses) {
      for (let i = 0; i < 3; i++) p.step(1 / 60, frameInput(pose));
      const b = p.getPaintBounds();
      expect(b && b.width > 0 && b.height > 0, pose).toBe(true);
    }
    for (let i = 0; i < 4; i++) p.step(1 / 60, frameInput('idle', { x: 400, y: 600 }));
    const b = p.getBounds();
    expect(b).not.toBeNull();
    if (b) {
      const h = b.height / TEST_VIEWPORT.scale;
      expect(h).toBeGreaterThan(character.heightPx * 0.9);
      expect(h).toBeLessThan(character.heightPx * 1.1);
      expect(Math.abs(b.y + b.height - 600)).toBeLessThan(3);
    }
    p.dispose();
  });

  it('拟态换色：色浪从头扫向尾巴，扫完后整只变成目标色的明暗变体，还原时再扫回来', () => {
    const p = createPixelPuppet({ character, pack: PACK, chainFactory: createVerletChain });
    const vp = { ...TEST_VIEWPORT, scale: 2 };
    p.mount(vp);
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 260;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2d');
    const at = { x: 200, y: 220 };
    const draw = (): Uint8ClampedArray => {
      ctx.clearRect(0, 0, 400, 260);
      p.render2D(ctx, vp);
      return ctx.getImageData(0, 0, 400, 260).data;
    };
    const greenish = (d: Uint8ClampedArray, x0: number, x1: number): number => {
      let g = 0;
      let n = 0;
      for (let y = 120; y < 220; y++)
        for (let x = x0; x < x1; x++) {
          const i = (y * 400 + x) * 4;
          if ((d[i + 3] ?? 0) < 200) continue;
          n++;
          if ((d[i + 1] ?? 0) > (d[i] ?? 0) + 30) g++;
        }
      return n === 0 ? 0 : g / n;
    };
    for (let i = 0; i < 10; i++) p.step(1 / 60, frameInput('idle', at));
    const before = draw();
    // 品牌化后的配色里墨色描边、浅色肚皮和眼睛占了四成多像素：过半是绿就算“整只是绿的”
    expect(greenish(before, 60, 340)).toBeGreaterThan(0.5);
    // 变成暖红色：扫到一半时头已变色、尾巴还是绿的
    const red = [210, 60, 50] as const;
    for (let i = 0; i < 17; i++) p.step(1 / 60, frameInput('idle', { ...at, paletteOverride: red }));
    const mid = draw();
    expect(greenish(mid, 240, 330)).toBeLessThan(greenish(mid, 70, 160));
    for (let i = 0; i < 60; i++) p.step(1 / 60, frameInput('idle', { ...at, paletteOverride: red }));
    expect(greenish(draw(), 60, 340)).toBeLessThan(0.1);
    for (let i = 0; i < 90; i++) p.step(1 / 60, frameInput('idle', at));
    expect(greenish(draw(), 60, 340)).toBeGreaterThan(0.5);
    p.dispose();
  });
});

describePuppetConformance('像素变色龙 · pixel', { create: () => createChameleonPuppet('pixel'), character, renderMode: 'canvas2d' });

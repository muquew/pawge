import { createPixelPuppet, darkThemeOutline, decodePixelFrame, parseColor, toCss, validatePixelPack } from '@pawge/kit-render-2d';
import { createVerletChain } from '@pawge/kit-motion';
import { describePuppetConformance, frameInput, TEST_VIEWPORT, validateCapabilities } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { CHAMELEON_CHARACTER, CHAMELEON_CLIPS, CHAMELEON_EXPRESSIONS, CHAMELEON_PIXEL_INDEX, CHAMELEON_PRIVATE_POSES, chameleonPixelPack, createChameleonPuppet } from '../src/index.js';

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
  it('色板取原作：叶绿主色、粉色头冠、蓝绿暗部与深紫墨线；描边对白底 >= 3:1，暗色主题运行时描边对黑底 >= 3:1', () => {
    expect(character.palette).toEqual({ base: '#30B173', accent: '#F89CC0', outline: '#211F30', shade: '#1C8C82' });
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
  it('通过完整校验；整数像素倍率 2、4 位索引色（原作 11 色）', () => {
    expect(validatePixelPack(PACK)).toEqual([]);
    expect(PACK.pixelScale).toBe(2);
    expect(PACK.bitsPerPixel).toBe(4);
  });

  it('全部核心姿态、5.9 技能用到的动作姿态与四个私有姿态都有片段', () => {
    const need = ['windup', 'lick', 'pull', 'grab', 'carry', 'stomp', 'look', 'wave', 'shrug', ...CHAMELEON_PRIVATE_POSES];
    for (const p of [...character.poses.filter((x) => !x.startsWith('x-') && ['idle', 'walk', 'run', 'jump', 'fall', 'land', 'climb', 'hang', 'sit', 'lie', 'sleep', 'dragged', 'thrown', 'dizzy', 'peek', 'coverEyes', 'turnAway', 'interrupted'].includes(x)), ...need]) {
      expect(PACK.clips[p], p).toBeDefined();
    }
    expect(Object.keys(CHAMELEON_CLIPS).every((p) => (character.poses as ReadonlyArray<string>).includes(p))).toBe(true);
  });

  it('接触标记：吐舌在伸出与收回各发一次，步态落脚、跺脚、抓握、抛出都有标记', () => {
    expect(PACK.clips['x-tongueShot']?.markers).toMatchObject({ tongueReach: 4, tongueRetract: 6 });
    expect(PACK.clips['lick']?.markers).toMatchObject({ tongueReach: 1, tongueRetract: 3 });
    expect(PACK.clips['walk']?.markers?.footDown).toEqual([1, 5]);
    expect(PACK.clips['stomp']?.markers?.footDown).toBe(2);
    expect(PACK.clips['grab']?.markers?.grabClose).toBe(2);
    expect(PACK.clips['toss']?.markers?.release).toBe(2);
  });

  it('两只眼：近处的大眼跟随视线，头冠前的远眼自顾自地游移；“东张西望”逐帧画出眼珠转到后、上、下、前（像素格上的白眼窗挪遍四个方向）', () => {
    expect(PACK.eyes?.length).toBe(2);
    expect(PACK.eyes?.[0]?.range).toBeGreaterThanOrEqual(1);
    expect(PACK.eyes?.[1]?.range).toBeGreaterThanOrEqual(1);
    expect(PACK.eyes?.[1]?.independence).toBeGreaterThan(0.5);
    const white = CHAMELEON_PIXEL_INDEX['w'];
    // 近处大眼的白眼窗：只数头部左半（远眼那一小条白在头冠前，x >= 46）
    const windows = (PACK.clips['x-eyeSwivel']?.frames ?? []).map((f) => {
      const px = decodePixelFrame(PACK.frames[f] ?? '', PACK.width, PACK.height, PACK.bitsPerPixel);
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (let i = 0; i < px.length; i++) {
        const x = i % PACK.width;
        if (px[i] !== white || x >= 46) continue;
        sx += x;
        sy += Math.floor(i / PACK.width);
        n++;
      }
      return n > 0 ? [sx / n, sy / n] : [0, 0];
    });
    expect(windows.length).toBeGreaterThanOrEqual(4);
    const xs = windows.map((w) => w[0] ?? 0);
    const ys = windows.map((w) => w[1] ?? 0);
    // 前后至少挪 2 格、上下至少挪 2 格（站高 32 格的身子上，眼珠在 8 格宽的眼框里转）
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThanOrEqual(2);
  });

  it('全部 14 个表情（12 个核心 + 2 个私有）都有眼珠、表情层与嘴型；张嘴类片段不叠表情嘴', () => {
    for (const e of character.expressions) {
      const x = PACK.expressions?.[e];
      expect(x, e).toBeDefined();
      expect(x?.pupils?.length, e).toBe(2);
      expect(x?.mouth, e).toBeDefined();
    }
    expect([...CHAMELEON_EXPRESSIONS].sort()).toEqual([...character.expressions].sort());
    for (const p of ['lick', 'pull', 'x-tongueShot', 'grab', 'catch']) expect(PACK.clips[p]?.mouth, p).toBe('baked');
  });

  it('捂眼、背身、攀爬、被拎起与倒挂用画好眼睛的帧（不叠眼睛）；捂眼与背身的帧里眼睛是闭着的', () => {
    for (const p of ['coverEyes', 'turnAway', 'climb', 'dragged', 'x-tailHang', 'hang']) expect(PACK.clips[p]?.eyes, p).toBe('hidden');
    const white = CHAMELEON_PIXEL_INDEX['w'];
    for (const p of ['coverEyes', 'turnAway']) {
      for (const f of PACK.clips[p]?.frames ?? []) {
        const px = decodePixelFrame(PACK.frames[f] ?? '', PACK.width, PACK.height, PACK.bitsPerPixel);
        expect(px.includes(white ?? -1), p).toBe(false);
      }
    }
  });

  it('倒挂与被拎起是整只倒过来的：每帧里头冠在眼睛下面，尾巴在最上面，整只是一块连着的剪影', () => {
    const white = CHAMELEON_PIXEL_INDEX['w'] ?? -1;
    for (const f of [...(PACK.clips['x-tailHang']?.frames ?? []), ...(PACK.clips['dragged']?.frames ?? [])]) {
      const px = decodePixelFrame(PACK.frames[f] ?? '', PACK.width, PACK.height, PACK.bitsPerPixel);
      const rows = (pred: (v: number) => boolean): number[] => {
        const out: number[] = [];
        for (let y = 0; y < PACK.height; y++) for (let x = 0; x < PACK.width; x++) if (pred(px[y * PACK.width + x] ?? 0)) out.push(y);
        return out;
      };
      const eye = rows((v) => v === white);
      const all = rows((v) => v !== 0);
      expect(eye.length).toBeGreaterThan(0);
      // the lowest painted row (the crest) is well below the eye, the top row (the tail hook) well above it
      expect(Math.max(...all) - Math.max(...eye)).toBeGreaterThanOrEqual(6);
      expect(Math.min(...eye) - Math.min(...all)).toBeGreaterThanOrEqual(20);
      // one piece: every painted pixel is 4-connected to the rest
      const seen = new Uint8Array(px.length);
      const start = px.findIndex((v) => v !== 0);
      const stack = [start];
      seen[start] = 1;
      let n = 0;
      while (stack.length > 0) {
        const i = stack.pop() ?? 0;
        n++;
        const x = i % PACK.width;
        for (const j of [i - PACK.width, i + PACK.width, x > 0 ? i - 1 : -1, x < PACK.width - 1 ? i + 1 : -1]) {
          if (j < 0 || j >= px.length || seen[j] === 1 || (px[j] ?? 0) === 0) continue;
          seen[j] = 1;
          stack.push(j);
        }
      }
      expect(n).toBe(all.length);
    }
  });

  it('拟态换色从头到尾扫过（paletteSweepSec > 0）；身体颜色要么走色板令牌，要么是跟着拟态变的原作配色，只有眼白不变', () => {
    expect(PACK.paletteSweepSec ?? 0).toBeGreaterThan(0);
    expect(PACK.palette.filter((c) => 'token' in c).length).toBe(4);
    const still = PACK.palette.filter((c) => 'color' in c && c.camo !== true);
    expect(still).toEqual([{ color: '#ffffff', apart: true }]);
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
    // 头在右、尾巴在左：按画出来的包围盒取左右各三分之一
    let x0 = 400;
    let x1 = 0;
    for (let y = 0; y < 260; y++)
      for (let x = 0; x < 400; x++)
        if ((before[(y * 400 + x) * 4 + 3] ?? 0) > 200) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
        }
    const third = Math.round((x1 - x0) / 3);
    const tail: [number, number] = [x0, x0 + third];
    const head: [number, number] = [x1 - third, x1];
    // 原作配色里墨线、粉色头冠和尾巴占了大约一半像素：四成以上是绿就算“整只是绿的”
    expect(greenish(before, x0, x1)).toBeGreaterThan(0.4);
    // 变成暖红色：扫到一半时头已变色、尾巴还是绿的
    const red = [210, 60, 50] as const;
    for (let i = 0; i < 17; i++) p.step(1 / 60, frameInput('idle', { ...at, paletteOverride: red }));
    const mid = draw();
    expect(greenish(mid, ...head)).toBeLessThan(greenish(mid, ...tail) + greenish(mid, x0 + third, x1 - third));
    for (let i = 0; i < 60; i++) p.step(1 / 60, frameInput('idle', { ...at, paletteOverride: red }));
    expect(greenish(draw(), x0, x1)).toBeLessThan(0.05);
    for (let i = 0; i < 90; i++) p.step(1 / 60, frameInput('idle', at));
    expect(greenish(draw(), x0, x1)).toBeGreaterThan(0.4);
    p.dispose();
  });
});

describePuppetConformance('像素变色龙 · pixel', { create: () => createChameleonPuppet('pixel'), character, renderMode: 'canvas2d' });

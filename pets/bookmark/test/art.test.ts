import type { PuppetAdapter } from '@pawge/contracts';
import { darkThemeOutline, parseColor, toCss } from '@pawge/kit-render-2d';
import { describePuppetConformance, frameInput, TEST_VIEWPORT, validateCapabilities } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { onCard, solve, type Figure } from '../src/art/figure.js';
import { evalPose, POSE_NAMES, timing } from '../src/art/poses.js';
import { ribbonPath } from '../src/art/ribbon.js';
import { blendRig, mirrored, type Rig } from '../src/art/rig.js';
import { BOOKMARK_CHARACTER, createBookmarkPuppet } from '../src/index.js';

const character = BOOKMARK_CHARACTER;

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

const create = (): PuppetAdapter => createBookmarkPuppet('paper');

describe('书签精灵角色规格（蓝图 2.4、2.5）', () => {
  it('色板取自原图：纸白、珊瑚红丝带、墨线与纸背；描边对白底 >= 3:1，暗色主题运行时描边对黑底 >= 3:1', () => {
    expect(character.palette).toEqual({ base: '#FFF0E9', accent: '#F26B61', outline: '#323130', shade: '#EBDBD0' });
    expect(contrast(character.palette.outline, '#ffffff')).toBeGreaterThanOrEqual(3);
    expect(contrast(toCss(darkThemeOutline(parseColor(character.palette.outline))), '#111111')).toBeGreaterThanOrEqual(3);
  });

  it('私有姿态与表情都有回退目标，且回退链终止在必备姿态 / 表情', () => {
    for (const p of [...character.poses, ...character.expressions].filter((x) => x.startsWith('x-'))) {
      const target = character.fallback[p];
      expect(target, p).toBeDefined();
      expect(target?.startsWith('x-')).toBe(false);
    }
  });

  it('heightPx 72，只有一种造型：照原设定图描的矢量纸片（canvas2d）', () => {
    expect(character.heightPx).toBe(72);
    expect(character.variants).toEqual([{ id: 'paper', nameKey: 'variant.paper', renderMode: 'canvas2d' }]);
    expect(character.defaultVariant).toBe('paper');
  });
});

describe('书签精灵的躯体', () => {
  it('纸飞机：机头朝着飞的方向，绕圈到两头时缩成窄窄一条再镜像；原地蹦一下的不缩', () => {
    const p = create();
    p.mount(TEST_VIEWPORT);
    const fly = (vx: number, vy: number, facing: -1 | 1, frames = 30): { width: number; height: number } => {
      for (let i = 0; i < frames; i++) p.step(1 / 60, frameInput('x-plane', { vx, vy, facing }));
      const b = p.getBounds();
      if (!b) throw new Error('没有包围盒');
      return b;
    };
    const level = fly(300, 0, 1);
    expect(level.width).toBeGreaterThan(level.height);
    // 竖圈飞到正朝上的那一刻：整架立起来，不缩
    const up = fly(0, -300, 1);
    expect(up.height).toBeCloseTo(level.width, -1);
    expect(up.width).toBeLessThan(up.height);
    const again = fly(300, 0, 1);
    expect(again.width).toBeCloseTo(level.width, 0);
    expect(fly(25, 0, 1, 12).width).toBeLessThan(level.width * 0.35);
    expect(fly(-300, 0, -1).width).toBeCloseTo(level.width, 0);
    p.step(1 / 60, frameInput('idle'));
    for (let i = 0; i < 60; i++) p.step(1 / 60, frameInput('idle'));
    expect(fly(0, -200, 1).width).toBeCloseTo(level.width, 0);
    p.dispose();
  });

  it('能力声明合规，每个姿态（含回退）都画出非空包围盒', () => {
    const p = create();
    expect(validateCapabilities(p.capabilities, character)).toEqual([]);
    p.mount(TEST_VIEWPORT);
    for (const pose of character.poses) {
      for (let i = 0; i < 3; i++) p.step(1 / 60, frameInput(pose));
      const b = p.getPaintBounds();
      expect(b && b.width > 0 && b.height > 0, pose).toBe(true);
    }
    p.dispose();
  });

  it('站立高度等于 heightPx（±10%），脚底在原点', () => {
    const p = create();
    p.mount(TEST_VIEWPORT);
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
});

describePuppetConformance('书签精灵 · paper', { create, character, renderMode: 'canvas2d' });

describe('丝带垂到地面：往脚后面卷回去，不在线上挤成一团，也不往旁边的字上铺', () => {
  type Pt = { readonly x: number; readonly y: number };
  const lengthOf = (pts: ReadonlyArray<Pt>): number => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - (pts[i]?.x ?? 0), p.y - (pts[i]?.y ?? 0)), 0);
  /** 从 x 处垂下 70px 的丝带，lean 是往右偏的角度 */
  const hanging = (x: number, lean = 0): Pt[] => Array.from({ length: 10 }, (_, i) => ({ x: x + i * 7.8 * Math.sin(lean), y: 700 + i * 7.8 * Math.cos(lean) }));
  const ground = { x: 400, y: 755, pose: 'idle', groundDistancePx: 0 };
  /** 相邻两小段最大的拐角：折得太急，燕尾就被折掉了 */
  const sharpest = (path: ReadonlyArray<Pt>): number => {
    let most = 0;
    for (let i = 2; i < path.length; i++) {
      const [a, b, c] = [path[i - 2], path[i - 1], path[i]];
      if (!a || !b || !c) continue;
      const turn = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
      most = Math.max(most, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))));
    }
    return most;
  };

  it('比离地高度长：多出来的那截往身子这边卷，总长不变，不沉到地面下，拐得圆', () => {
    for (const side of [-1, 1] as const) {
      const chain = hanging(400 + side * 30);
      const path = ribbonPath(chain, 1, ground, 1);
      expect(Math.max(...path.map((p) => p.y))).toBeLessThan(ground.y);
      expect(lengthOf(path)).toBeCloseTo(lengthOf(chain), 0);
      expect(((path.at(-1)?.x ?? 0) - (chain[0]?.x ?? 0)) * side).toBeLessThan(-15);
      expect(sharpest(path)).toBeLessThan(0.35);
    }
  });

  it('走路时往外飘着（甚至往上扬）也不折：不比它自己飘的更靠外', () => {
    for (const lean of [0.6, 1.2, 1.7]) {
      const chain = hanging(430, lean);
      const path = ribbonPath(chain, 1, ground, 1);
      expect(Math.max(...path.map((p) => p.x))).toBeLessThanOrEqual(Math.max(...chain.map((p) => p.x)) + 0.01);
      expect(sharpest(path.slice(4)), String(lean)).toBeLessThan(0.45);
    }
  });

  it('转身时绳结从身后换到另一边：卷起的那截跟着收短，不会一帧之间甩到对面', () => {
    const end = (x: number): number => ribbonPath(hanging(x), 1, ground, 1).at(-1)?.x ?? 0;
    expect(Math.abs(end(401) - end(399))).toBeLessThan(8);
  });

  it('脚不在地上（爬墙、被拎着）就照样垂着；离地有多高就垂多低', () => {
    const chain = hanging(420);
    const end = (input: typeof ground): number => ribbonPath(chain, 1, input, 1).at(-1)?.y ?? 0;
    expect(end({ ...ground, pose: 'climb' })).toBeCloseTo(770.2, 0);
    expect(end({ ...ground, pose: 'dragged', groundDistancePx: 300 })).toBeCloseTo(770.2, 0);
    expect(end({ ...ground, pose: 'fall', groundDistancePx: 4 })).toBeLessThan(759);
  });
});

describe('动作：脚踩得住，手脚不脱节，转身不跳', () => {
  /** 站立高度 612 的图纸像素换成角色像素 */
  const K = 72 / 612;
  const at = (pose: string, share: number): Rig => {
    const time = share * timing(pose).duration;
    return evalPose(pose, { time, poseTime: time, input: { gaitPhase: share } } as unknown as Parameters<typeof evalPose>[1]);
  };
  const finite = (f: Figure): boolean => [f.nearHand, f.farHand, ...f.nearArm.line, ...f.farArm.line, ...f.nearLeg.line, ...f.farLeg.line, onCard(f.card, 0, 501)].every(([x, y]) => Number.isFinite(x) && Number.isFinite(y));

  it('走路时踩在地上的那只脚跟着地面走：身子每走一步，它一点不打滑', () => {
    // 一个步态周期走 0.6 个身高（kit-motion），脚落地后的前半段在身子坐标里应该等速往后退
    const cycle = 0.6 * 612;
    for (const [foot, start] of [['nFx', 0], ['fFx', 0.5]] as const) {
      const first = at('walk', start + 0.01)[foot];
      for (let q = 0.05; q < 0.5; q += 0.05) {
        const slip = at('walk', (start + q) % 1)[foot] + (q - 0.01) * cycle - first;
        expect(Math.abs(slip) * K, `${foot} ${q.toFixed(2)}`).toBeLessThan(0.6);
      }
    }
  });

  it('每个姿态的每一刻，手脚和身子都算得出来，循环的头尾接得上', () => {
    for (const pose of POSE_NAMES) {
      for (let i = 0; i <= 20; i++) expect(finite(solve(at(pose, Math.min(0.999, i / 20)))), `${pose} ${String(i)}`).toBe(true);
    }
    for (const pose of ['walk', 'run', 'climb']) {
      const a = at(pose, 0);
      const b = at(pose, 0.9999);
      for (const k of ['hip', 'lean', 'bend', 'nFx', 'nFy', 'fFx', 'fFy', 'nA', 'fA', 'nHy', 'fHy'] as const) expect(Math.abs(a[k] - b[k]), `${pose} ${k}`).toBeLessThan(3);
    }
  });

  it('转身翻面的那一刻左右对称：镜像前后是同一个样子', () => {
    for (const pose of ['idle', 'walk', 'run', 'wave', 'push']) {
      const r = at(pose, 0.3);
      const half = blendRig(r, mirrored(r), 0.5);
      const other = mirrored(half);
      for (const k of ['x', 'lean', 'bend', 'nA', 'nB', 'fA', 'fB', 'nFx', 'fFx', 'nFy', 'fFy', 'clip'] as const) expect(half[k], `${pose} ${k}`).toBeCloseTo(other[k], 6);
      expect(half.yaw).toBeCloseTo(0, 6);
    }
  });
});

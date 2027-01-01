import type { PuppetAdapter, PuppetFrameInput } from '@pawge/contracts';
import { darkThemeOutline, parseColor, toCss } from '@pawge/kit-render-2d';
import { createFakeSkillContext, createFakeWorld, createRecordingContext2D, createSnapshot, describePuppetConformance, frameInput, platform, TEST_VIEWPORT, validateCapabilities } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { FOLD_SEC, UNFOLD_SEC } from '../src/art/body.js';
import { onCard, solve, type Figure } from '../src/art/figure.js';
import { evalPose, PEEK_UP_SEC, POSE_NAMES, timing } from '../src/art/poses.js';
import { ribbonPath } from '../src/art/ribbon.js';
import { blendRig, mirrored, REST, type Rig } from '../src/art/rig.js';
import { throughEdge } from '../src/art/slot.js';
import { BOOKMARK_CHARACTER, createBookmarkPuppet, createBookmarkSkills } from '../src/index.js';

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
  it('从窗口边探头（x-peekUp）：头一帧就整个藏在边后面，先露眼睛，再露出脸和两只手，最后跳出来站好', () => {
    const p = create();
    p.mount(TEST_VIEWPORT);
    const floor = frameInput('x-peekUp').y;
    /** 边上面露出来多高 */
    const shown = (): number => {
      const b = p.getBounds();
      return b === null || b.width === 0 ? 0 : Math.max(0, floor - b.y);
    };
    const until = (sec: number): number => {
      for (; t < sec; t += 1 / 60) p.step(1 / 60, frameInput('x-peekUp', { turnTarget: 1 }));
      return shown();
    };
    let t = 0;
    const standing = create();
    standing.mount(TEST_VIEWPORT);
    for (let i = 0; i < 30; i++) standing.step(1 / 60, frameInput('idle', { turnTarget: 1 }));
    const tall = floor - (standing.getBounds()?.y ?? 0);
    expect(until(1 / 60)).toBeLessThan(tall * 0.05);
    const eyes = until(1.2);
    const face = until(2.4);
    expect(eyes).toBeGreaterThan(tall * 0.3);
    expect(face).toBeGreaterThan(eyes + 3);
    expect(face).toBeLessThan(tall * 0.75);
    // 脚还在边后面：边上不先露出一块影子
    expect(p.hidesFeet?.()).toBe(true);
    expect(until(PEEK_UP_SEC) / tall).toBeCloseTo(1, 1);
    expect(p.hidesFeet?.()).toBe(false);
    expect(standing.hidesFeet?.()).toBe(false);
    p.dispose();
    standing.dispose();
  });

  it.each(['idle', 'fall', 'jump', 'walk'])('在画外等过一会儿才被放上台面的（%s），露面的头一帧也整个藏着，不先站出来一下再缩回去', (waiting) => {
    const p = create();
    p.mount(TEST_VIEWPORT);
    const { y } = frameInput('x-peekUp');
    for (let i = 0; i < 20; i++) p.step(1 / 60, frameInput(waiting, { y: TEST_VIEWPORT.height + 150, turnTarget: 1 }));
    for (let i = 0; i < 12; i++) {
      p.step(1 / 60, frameInput('x-peekUp', { turnTarget: 1 }));
      expect(y - (p.getBounds()?.y ?? y), `第 ${String(i + 1)} 帧`).toBeLessThan(8);
    }
    p.dispose();
  });

  it('纸飞机是一折一折折出来的：先收成一张立着的纸，对折成窄窄一条，再放平展开；落地倒着拆，全程贴着地', () => {
    const p = create();
    p.mount(TEST_VIEWPORT);
    const at = (pose: string, sec: number): { width: number; height: number; below: number } => {
      for (let i = 0; i < Math.round(sec * 60); i++) p.step(1 / 60, frameInput(pose, { vx: 0, vy: 0, facing: 1 }));
      const b = p.getBounds();
      if (!b) throw new Error('没有包围盒');
      return { width: b.width, height: b.height, below: b.y + b.height - frameInput(pose).y };
    };
    const standing = at('idle', 1);
    const sheet = at('x-plane', FOLD_SEC * 0.3);
    expect(sheet.height).toBeLessThan(standing.height);
    expect(sheet.height).toBeGreaterThan(sheet.width);
    const dart = at('x-plane', FOLD_SEC * 0.38);
    expect(dart.width).toBeLessThan(sheet.width * 0.7);
    expect(dart.height).toBeGreaterThan(dart.width * 2);
    const plane = at('x-plane', FOLD_SEC * 0.32 + 0.3);
    expect(plane.width).toBeGreaterThan(plane.height * 1.4);
    // 落地：翅膀先合上立起来，最后才伸出手脚
    const shut = at('land', UNFOLD_SEC * 0.36);
    expect(shut.height).toBeGreaterThan(shut.width * 1.5);
    expect(at('land', UNFOLD_SEC * 0.64 + 0.3).height).toBeGreaterThan(shut.height);
    for (const b of [sheet, dart, plane, shut]) expect(Math.abs(b.below)).toBeLessThan(3);
  });

  it('纸飞机：机头朝着飞的方向，绕圈到两头时缩成窄窄一条再镜像；原地蹦一下的不缩', () => {
    const p = create();
    p.mount(TEST_VIEWPORT);
    const fly = (vx: number, vy: number, facing: -1 | 1, frames = 30): { width: number; height: number } => {
      for (let i = 0; i < frames; i++) p.step(1 / 60, frameInput('x-plane', { vx, vy, facing }));
      const b = p.getBounds();
      if (!b) throw new Error('没有包围盒');
      return b;
    };
    // 先折好
    fly(0, 0, 1, Math.ceil(FOLD_SEC * 60) + 1);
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
    expect(fly(0, -200, 1, Math.ceil(FOLD_SEC * 60) + 1).width).toBeCloseTo(level.width, 0);
    p.dispose();
  });

  it('纸飞机落下来贴着卡片滑的那一小段：机身放低挨着卡片，和停着时一样，不悬在上面几像素', () => {
    // 机身最高处离卡片多高：落下来 0.12 秒以后，还在滑（vx）和已经停住的
    const top = (vx: number): { flying: number; down: number } => {
      const p = create();
      p.mount(TEST_VIEWPORT);
      const step = (pose: string, sec: number, over: Parameters<typeof frameInput>[1]): number => {
        for (let i = 0; i < Math.round(sec * 60); i++) p.step(1 / 60, frameInput(pose, over));
        return p.getBounds()?.height ?? 0;
      };
      step('x-plane', FOLD_SEC + 0.1, {});
      const flying = step('x-plane', 0.5, { vx: 320, vy: 10, groundDistancePx: 40 });
      const down = step('land', 0.12, { vx });
      p.dispose();
      return { flying, down };
    };
    const { flying, down } = top(220);
    expect(down).toBeLessThan(flying - 4);
    expect(Math.abs(down - top(0).down)).toBeLessThan(1);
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

  it('说话的气泡挂在回形针上面，不压着回形针；折成纸飞机时没有回形针竖着，就挂在机身上沿', () => {
    const p = create();
    p.mount(TEST_VIEWPORT);
    const over = (pose: string): { head: number; box: number; paint: number } => {
      for (let i = 0; i < 90; i++) p.step(1 / 60, frameInput(pose, { x: 400, y: 600 }));
      const head = p.getHeadAnchor?.();
      const box = p.getBounds();
      const paint = p.getPaintBounds();
      if (!head || !box || !paint) throw new Error('没有包围盒');
      return { head: head.y, box: box.y, paint: paint.y };
    };
    for (const pose of ['idle', 'sit']) {
      const at = over(pose);
      // 回形针露在碰撞框上面的那一截（站高的六分之一以上）全让开；也不比画出来的顶更高
      expect(at.box - at.head, pose).toBeGreaterThan((character.heightPx / 6) * TEST_VIEWPORT.scale);
      expect(at.head, pose).toBeGreaterThanOrEqual(at.paint);
    }
    const plane = over('x-plane');
    expect(plane.head).toBeCloseTo(plane.box, 0);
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
    return evalPose(pose, { time, poseTime: time, gaze: { eyeX: 0, eyeY: 0 }, input: { gaitPhase: share } } as unknown as Parameters<typeof evalPose>[1]);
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

/** 一张画布上的书签精灵：脚在 FEET，一帧一帧走，看得到画出来的像素 */
const FEET = { x: 160, y: 170 };
const STAGE = { width: 320, height: 260 };

interface Look {
  /** 碰撞框的顶比脚底高多少 */
  readonly tall: number;
  /** 碰撞框的底比脚底低多少 */
  readonly under: number;
  /** 画出来的最高一行 */
  readonly top: number;
  /** 丝带的像素 */
  readonly coral: number;
  /** 脚底线以下的像素 */
  readonly below: number;
  /** 脚底线往上一截里，墨线往左、往右最远到哪 */
  readonly left: number;
  readonly right: number;
}

function studio(roomBelow = STAGE.height - FEET.y): { step: (pose: string, over?: Partial<PuppetFrameInput>, sec?: number) => void; look: () => Look } {
  const canvas = document.createElement('canvas');
  canvas.width = STAGE.width;
  canvas.height = STAGE.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2d');
  const viewport = { ...TEST_VIEWPORT, visible: { x: 0, y: 0, width: STAGE.width, height: FEET.y + roomBelow } };
  const p = create();
  p.mount(viewport);
  return {
    step(pose, over = {}, sec = 1 / 60) {
      for (let i = 0; i < Math.max(1, Math.round(sec * 60)); i++) p.step(1 / 60, frameInput(pose, { ...FEET, ...over }));
    },
    look() {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, STAGE.width, STAGE.height);
      p.render2D?.(ctx, viewport);
      const px = ctx.getImageData(0, 0, STAGE.width, STAGE.height).data;
      let top = STAGE.height;
      let coral = 0;
      let below = 0;
      let left = 0;
      let right = 0;
      for (let i = 0; i < STAGE.width * STAGE.height; i++) {
        const [r, g, b] = [px[i * 4] ?? 0, px[i * 4 + 1] ?? 0, px[i * 4 + 2] ?? 0];
        if (r + g + b > 700) continue;
        const y = Math.floor(i / STAGE.width);
        top = Math.min(top, y);
        if (r - b > 90) coral++;
        if (r + g + b < 200 && y < FEET.y - 2 && y >= FEET.y - 32) {
          left = Math.max(left, FEET.x - (i % STAGE.width));
          right = Math.max(right, (i % STAGE.width) - FEET.x);
        }
        if (y > FEET.y + 1) below++;
      }
      const box = p.getBounds();
      if (!box) throw new Error('没有包围盒');
      return { tall: FEET.y - box.y, under: box.y + box.height - FEET.y, top, coral, below, left, right };
    },
  };
}

/** 先摆好 `from` 两秒半，再换成 `to`，之后每一帧长什么样 */
function filmed(from: string, to: string, frames: number, over: (i: number) => Partial<PuppetFrameInput> = () => ({})): Look[] {
  const s = studio();
  s.step(from, {}, 2.5);
  return Array.from({ length: frames }, (_, i) => {
    s.step(to, over(i));
    return s.look();
  });
}

describe('卡片里和坐着的样子：起身、下去、被拎走，都是一个完整的身子', () => {
  it('从卡片里出来、坐着躺着站起来，都要花一点时间；被戳、被拎、跳起来还是立刻', () => {
    const up = (from: string, to: string, frame: number): number => {
      const all = filmed(from, to, 60);
      const [first, last] = [all[0]?.tall ?? 0, all.at(-1)?.tall ?? 0];
      return ((all[frame]?.tall ?? 0) - first) / (last - first);
    };
    for (const [from, sec] of [['x-standInCard', 0.5], ['x-sleepInCard', 0.55], ['sit', 0.36], ['read', 0.38]] as const) {
      expect(up(from, 'idle', 12), `${from} 0.2 秒`).toBeLessThan(0.8);
      expect(up(from, 'idle', Math.ceil(sec * 60) + 2), `${from} 站好`).toBeGreaterThan(0.95);
    }
    const quick = filmed('x-standInCard', 'x-poked', 60);
    expect(Math.abs((quick[13]?.tall ?? 0) - (quick[15]?.tall ?? 0))).toBeLessThan(3);
    expect(quick[13]?.tall ?? 0).toBeGreaterThan((quick[0]?.tall ?? 0) + 20);
  });

  it('丝带跟着身子一起出来、一起进去，没有哪一帧突然多出一截', () => {
    for (const [from, to] of [['x-standInCard', 'idle'], ['idle', 'x-standInCard'], ['x-sleepInCard', 'idle']] as const) {
      const coral = filmed(from, to, 45).map((l) => l.coral);
      const most = Math.max(...coral.slice(1).map((c, i) => Math.abs(c - (coral[i] ?? 0))));
      expect(most, `${from} → ${to}`).toBeLessThan(60);
    }
  });

  it('进卡片：扶在边上的手等身子沉下去才露出来，露着的时候旁边没有胳膊；出来时先撑着边，再伸手', () => {
    for (const from of ['idle', 'x-adjustClip']) {
      const all = filmed(from, 'x-standInCard', 60);
      const full = all[0]?.tall ?? 0;
      const settled = all.at(-1);
      const paws = all.filter((l) => l.below > 25);
      expect(paws.length, from).toBeGreaterThan(20);
      // 手露出来的时候身子已经下去四分之一以上，两边也不比站定以后更宽：胳膊已经收进去了
      for (const l of paws) {
        expect(l.tall, from).toBeLessThan(full * 0.75);
        expect(l.left, `${from} 左`).toBeLessThanOrEqual((settled?.left ?? 0) + 2);
        expect(l.right, `${from} 右`).toBeLessThanOrEqual((settled?.right ?? 0) + 2);
      }
    }
    const out = filmed('x-standInCard', 'idle', 45);
    // 撑着边升上去不止一点，手才松开
    expect(Math.max(...out.filter((l) => l.below > 25).map((l) => l.tall))).toBeGreaterThan((out[0]?.tall ?? 0) + 12);
  });

  it('手从卡片边上挪到别处（看书时指着字、扶回形针），半路上胳膊是平常那么长，不直挺挺地甩出去一大截', () => {
    const at = (pose: string, t: number): Rig => evalPose(pose, { time: t, poseTime: t, gaze: { eyeX: 0, eyeY: 0 }, input: { gaitPhase: 0 } } as unknown as Parameters<typeof evalPose>[1]);
    /** 肩膀到手心，两只手里没按着什么的那只（按着的可以抻长一点去够） */
    const loose = (r: Rig): number[] => {
      const f = solve(r);
      return ([[f.nearArm, f.nearHand, r.nPut], [f.farArm, f.farHand, r.fPut]] as const).filter(([, , put]) => put < 0.4).map(([arm, hand]) => {
        const [a, b] = [arm.line[0] ?? hand, arm.line.at(-1) ?? hand];
        return Math.hypot(hand[0] - (a[0] + b[0]) / 2, hand[1] - (a[1] + b[1]) / 2);
      });
    };
    const usual = Math.max(...loose(REST));
    for (const [from, to] of [['x-sleepInCard', 'read'], ['x-standInCard', 'read'], ['x-standInCard', 'x-adjustClip'], ['read', 'x-standInCard']] as const) {
      const between = Array.from({ length: 60 }, (_, i) => loose(throughEdge(at(from, 2), at(to, 0.5), (i + 0.5) / 60)));
      expect(between.flat().length, `${from} → ${to}`).toBeGreaterThan(5);
      expect(Math.max(...between.flat()), `${from} → ${to}`).toBeLessThan(usual * 1.15);
    }
  });

  it('从卡片里被拎出来：第一帧起就是整个身子，不先往下掉，也没有手留在原地', () => {
    for (const from of ['x-standInCard', 'x-sleepInCard']) {
      const before = filmed(from, from, 1)[0];
      // 手抓在头上，脚底那一点跟着弹簧往下走半个身高
      const all = filmed(from, 'dragged', 16, (i) => ({ y: FEET.y + 36 * (1 - Math.exp(-(i + 1) / 3)), vy: 200, groundDistancePx: 0 }));
      for (const [i, l] of all.entries()) expect(l.top, `${from} ${String(i)}`).toBeLessThanOrEqual((before?.top ?? 0) + 2);
      // 卡片边往下马上就有身子，不是一条齐齐的切口加两只手
      expect(all[1]?.below ?? 0, from).toBeGreaterThan(120);
    }
  });

  it('窗口下沿上没有地方垂腿：坐着、看书、打盹都是坐在地上，脚踩着那条线；下面有地方就照旧垂着', () => {
    for (const pose of ['sit', 'read', 'x-curlSleep']) {
      const floor = studio(0);
      const card = studio();
      floor.step(pose, {}, 3);
      card.step(pose, {}, 3);
      const [a, b] = [floor.look(), card.look()];
      expect(b.under, pose).toBeGreaterThan(5);
      expect(a.under, pose).toBeLessThanOrEqual(1);
      expect(a.below, pose).toBeLessThanOrEqual(12);
      // 抬高的是腿那么长，不是站起来
      expect(a.tall - b.tall, pose).toBeGreaterThan(4);
      expect(a.tall, pose).toBeLessThan(character.heightPx * 0.92);
    }
    const floor = studio(0);
    floor.step('idle', {}, 1);
    expect(floor.look().tall).toBeGreaterThan(character.heightPx * 0.95);
  });
});

describe('拿着家伙干活的时候眼睛看着它', () => {
  interface Glance {
    /** 眼珠往它朝着的方向偏多少、往下偏多少（-1..1） */
    readonly ahead: number;
    readonly down: number;
    /** 第几帧 */
    readonly at: number;
  }

  /** 两只眼珠画在哪儿：照实际画的那几个圆算 */
  function glance(p: PuppetAdapter, at: number): Glance | null {
    const rec = createRecordingContext2D();
    p.render2D?.(rec.ctx, TEST_VIEWPORT);
    const pupils = rec.calls.filter((c) => c.method === 'ellipse' && c.args[2] === c.args[3] && Number(c.args[2]) > 8 && (c.args[0] !== 0 || c.args[1] !== 0));
    if (pupils.length !== 2) return null;
    const mean = (i: number): number => pupils.reduce((sum, c) => sum + Number(c.args[i]), 0) / 2;
    return { ahead: mean(0) / 13, down: (-3 - mean(1)) / 11, at };
  }

  /** 真的演一遍：字在 `words` 那儿，它站在 y = 400 的一条线上。返回动手那几秒里每一帧的眼神 */
  async function perform(id: string, words: { x: number; y: number; width: number; height: number }, from?: number, facing: -1 | 1 = 1): Promise<Glance[]> {
    const target = platform('words', words, { semantic: 'text' });
    const line = platform('line', { x: 300, y: 400, width: 600, height: 2 }, { semantic: 'media' });
    const fw = createFakeWorld({ snapshot: createSnapshot({ platforms: [target, line] }) });
    Object.assign(fw.world.domSandbox, { textLines: () => [{ x: words.x, y: words.y, width: words.width, height: 24 }] });
    const s = createBookmarkSkills().find((x) => x.meta.id === id);
    if (!s) throw new Error(id);
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: target.id, origin: 'user' });
    const p = create();
    p.mount(TEST_VIEWPORT);
    const loco = fc.ctx.locomotion;
    const go = loco.navigateToPlatform.bind(loco);
    const state = loco.getState.bind(loco);
    go(line.id);
    if (from !== undefined) loco.moveToPoint(from);
    // 够不着，只能站在线上演
    Object.assign(loco, { navigateToPlatform: (...args: Parameters<typeof go>) => args[0] === line.id && go(...args), moveToPoint: () => false, getState: () => ({ ...state(), facing }) });
    const st = { done: false };
    const run = s.execute({ ...fc.ctx, puppet: p }).finally(() => {
      st.done = true;
    });
    const canvas = document.createElement('canvas').getContext('2d');
    if (!canvas) throw new Error('2d');
    const seen: Glance[] = [];
    for (let i = 0; i < 1800 && !st.done; i++) {
      await fc.pump(1 / 60);
      const { x, y } = loco.getState();
      const pose = fc.poses.at(-1) ?? { pose: 'idle', expression: undefined };
      p.step(1 / 60, frameInput(pose.pose, { x, y, facing, expression: pose.expression ?? 'neutral', blinkMode: 'slow' }));
      for (const l of fc.liveLayers) l.renderForegroundProps?.(canvas, fw.world.getSnapshot(), TEST_VIEWPORT);
      if (fc.stages.at(-1) !== 'sustain' || pose.pose !== 'x-lead') continue;
      const g = glance(p, i);
      if (g) seen.push(g);
    }
    await run;
    p.dispose();
    return seen;
  }

  const middle = (all: ReadonlyArray<Glance>): Glance => all[Math.floor(all.length / 2)] ?? { ahead: 0, down: 0, at: 0 };

  it.each(['stamp', 'highlight', 'magnifier'])('%s：字在脚下就往下看，在头上就往上看，一点点转过去', async (id) => {
    const below = await perform(id, { x: 500, y: 470, width: 160, height: 24 });
    expect(below.length).toBeGreaterThan(20);
    expect(middle(below).down).toBeGreaterThan(0.35);
    const above = await perform(id, { x: 500, y: 180, width: 160, height: 24 });
    expect(middle(above).down).toBeLessThan(-0.35);
    for (const all of [below, above]) {
      // 眨着眼的那几帧看不见眼珠，不算
      const steps = all.slice(1).map((g, i) => (g.at - (all[i]?.at ?? 0) > 1 ? 0 : Math.hypot(g.ahead - (all[i]?.ahead ?? 0), g.down - (all[i]?.down ?? 0))));
      expect(Math.max(...steps)).toBeLessThan(0.2);
    }
  });

  it('划一长行：笔从一头划到另一头，眼睛跟着从一边看到另一边，朝哪边站都一样', async () => {
    for (const facing of [1, -1] as const) {
      const all = await perform('highlight', { x: 340, y: 470, width: 520, height: 24 }, 600, facing);
      const side = all.map((g) => g.ahead * facing);
      expect(Math.min(...side), String(facing)).toBeLessThan(-0.5);
      expect(Math.max(...side), String(facing)).toBeGreaterThan(0.5);
      expect(side.indexOf(Math.min(...side))).toBeLessThan(side.lastIndexOf(Math.max(...side)));
    }
  });
});

describe('用力扔出去：翻着跟头，脚先着地', () => {
  const G = 1800;
  const STEP = 1 / 60;
  const mod = (deg: number): number => deg - 360 * Math.round(deg / 360);

  /** 翻到第几度了：照画的时候真转的那一下算 */
  function spin(p: PuppetAdapter): number {
    const rec = createRecordingContext2D();
    p.render2D?.(rec.ctx, TEST_VIEWPORT);
    const i = rec.calls.findIndex((c, k) => c.method === 'rotate' && rec.calls[k - 1]?.method === 'translate' && rec.calls[k - 1]?.args[1] === 320);
    return i < 0 ? 0 : (-Number(rec.calls[i]?.args[0]) * 180) / Math.PI;
  }

  interface Throw {
    /** 松手时离地多高，往下、往旁边多快 */
    readonly height: number;
    readonly down: number;
    readonly across: number;
    /** 身子知不知道什么时候落地：'told' 说准了，'below' 只知道脚下有多高，'wrong' 以为离地还远 */
    readonly ground?: 'told' | 'below' | 'wrong';
    /** 飞到第几秒被接住 */
    readonly caught?: number;
  }

  /** 拎着、扔出去、落地（或者半空被接住）：每一帧翻到第几度、是什么姿态、身子有没有陷到地底下 */
  function thrown({ height, down, across, ground = 'told', caught }: Throw): { spin: number; pose: string; under: number }[] {
    const p = create();
    p.mount(TEST_VIEWPORT);
    const facing = across < 0 ? -1 : 1;
    const at = (t: number): number => 600 - height + down * t + (G / 2) * t * t;
    const took = (Math.sqrt(down * down + 2 * G * height) - down) / G;
    const out: { spin: number; pose: string; under: number }[] = [];
    const see = (pose: string, over: Partial<PuppetFrameInput>): void => {
      p.step(STEP, frameInput(pose, { facing, ...over }));
      const b = p.getBounds();
      out.push({ spin: spin(p), pose, under: b ? b.y + b.height - 600 : 0 });
    };
    for (let i = 0; i < 40; i++) p.step(STEP, frameInput('dragged', { y: at(0), facing, groundDistancePx: height }));
    let t = STEP;
    for (; t < Math.min(took, caught ?? Infinity); t += STEP) {
      const far = 600 - at(t);
      see('thrown', { y: at(t), vx: across, vy: down + G * t, groundDistancePx: ground === 'wrong' ? 4000 : far, ...(ground === 'told' ? { landsInSec: took - t } : {}) });
    }
    for (let i = 0; i < 30; i++) {
      if (caught !== undefined) see('dragged', { y: at(caught), groundDistancePx: 600 - at(caught) });
      else see(i * STEP < 0.18 ? 'land' : 'dizzy', { y: 600 });
    }
    p.dispose();
    return out;
  }

  const THROWS: ReadonlyArray<Throw> = [
    { height: 60, down: -500, across: 2000 },
    { height: 60, down: -500, across: -2000 },
    { height: 40, down: -200, across: 1500 },
    { height: 200, down: 0, across: -1500 },
    { height: 300, down: -900, across: 1500 },
    { height: 20, down: 100, across: -1800 },
    { height: 120, down: -300, across: 2000, ground: 'below' },
  ];

  it('高的低的、往左往右，落地那一刻都站得直；越翻越慢，不突然转快', () => {
    for (const how of THROWS) {
      const all = thrown(how);
      const name = JSON.stringify(how);
      const flown = all.filter((f) => f.pose === 'thrown');
      const down = all.find((f) => f.pose === 'land');
      expect(Math.abs(mod(flown.at(-1)?.spin ?? 180)), name).toBeLessThan(12);
      expect(Math.abs(mod(down?.spin ?? 180)), name).toBeLessThan(12);
      const rate = all.slice(1).map((f, i) => mod(f.spin - (all[i]?.spin ?? 0)));
      // 一帧最多转二十来度，一帧比一帧快慢也差不多
      expect(Math.max(...rate.map(Math.abs)), name).toBeLessThan(24);
      expect(Math.max(...rate.slice(1).map((r, i) => Math.abs(r - (rate[i] ?? 0)))), name).toBeLessThan(5);
    }
  });

  it('飞得够久的真翻了跟头，不是直直地掉下来', () => {
    for (const how of THROWS.filter((h) => h.height + Math.max(0, -h.down) / 6 > 100)) {
      const all = thrown(how).filter((f) => f.pose === 'thrown');
      expect(all.some((f) => Math.abs(mod(f.spin)) > 150), JSON.stringify(how)).toBe(true);
    }
  });

  it('没料到这儿有台面、头朝下落了地：顺着劲滚起来，不是一两帧里站直，也不从地底下转过去', () => {
    let rolled = 0;
    for (const height of [30, 45, 60, 80, 100, 130, 160]) {
      const all = thrown({ height, down: -200, across: 2000, ground: 'wrong' });
      const landed = all.filter((f) => f.pose !== 'thrown');
      const start = Math.abs(mod(landed[0]?.spin ?? 0));
      if (start > 60) rolled++;
      const rate = landed.slice(1).map((f, i) => Math.abs(mod(f.spin - (landed[i]?.spin ?? 0))));
      expect(Math.max(...rate), String(height)).toBeLessThan(30);
      expect(Math.abs(mod(landed[20]?.spin ?? 180)), String(height)).toBeLessThan(5);
      for (const f of landed.slice(4)) expect(f.under, String(height)).toBeLessThan(3);
    }
    expect(rolled).toBeGreaterThan(1);
  });

  it('翻到一半被接住：接着转完，挂在手里', () => {
    for (const caught of [0.12, 0.2, 0.28, 0.36, 0.44]) {
      const all = thrown({ height: 60, down: -500, across: 2000, caught });
      const held = all.filter((f) => f.pose === 'dragged');
      const rate = held.slice(1).map((f, i) => Math.abs(mod(f.spin - (held[i]?.spin ?? 0))));
      expect(Math.max(...rate), String(caught)).toBeLessThan(26);
      expect(Math.abs(mod(held.at(-1)?.spin ?? 180)), String(caught)).toBeLessThan(25);
    }
  });
});

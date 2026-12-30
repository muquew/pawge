import type { ContactMarker, PhysicsChain, PhysicsChainFactory, PuppetAdapter } from '@pawge/contracts';
import { createRecordingContext2D, describePuppetConformance, frameInput, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import {
  AtlasPuppet,
  createAtlasPuppet,
  createPixelPuppet,
  createProceduralVectorPuppet,
  createRigPuppet,
  createSoftBody,
  decodePixelFrame,
  encodePixelFrame,
  PixelPuppet,
  RigPuppet,
  validateAtlasPack,
  validatePixelPack,
  type PixelPackV1,
  validateRigPack,
} from '../src/index.js';
import { ATLAS_COLOR, buildAtlasFixture } from './fixtures/atlas.js';
import { FIXTURE_CHARACTER } from './fixtures/character.js';
import { buildPixelFixture, PX_H, PX_W } from './fixtures/pixel.js';
import { buildRigFixture } from './fixtures/rig.js';

const RIG = buildRigFixture();
const PIXEL = buildPixelFixture();
const ATLAS = await buildAtlasFixture();

const character = FIXTURE_CHARACTER;
const BACKENDS: ReadonlyArray<readonly [string, () => PuppetAdapter]> = [
  ['ProceduralVectorPuppet', () => createProceduralVectorPuppet({ character })],
  ['RigPuppet', () => createRigPuppet({ character, pack: RIG })],
  ['PixelPuppet', () => createPixelPuppet({ character, pack: PIXEL })],
  ['AtlasPuppet', () => createAtlasPuppet({ character, pack: ATLAS })],
];

for (const [name, create] of BACKENDS) describePuppetConformance(name, { create, character });

/** 真实画布：视口坐标 (0, 0) 起、尺寸 w × h */
function canvas(w = 800, h = 800): { ctx: CanvasRenderingContext2D; alphaAt(x: number, y: number): number; rgbAt(x: number, y: number): [number, number, number] } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d');
  return {
    ctx,
    alphaAt: (x, y) => ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data[3] ?? 0,
    rgbAt: (x, y) => {
      const d = ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0];
    },
  };
}

function run(p: PuppetAdapter, pose: string, seconds: number, over: Parameters<typeof frameInput>[1] = {}, fps = 60): void {
  const n = Math.round(seconds * fps);
  for (let i = 0; i < n; i++) p.step(1 / fps, frameInput(pose, over));
}

describe('四种后端的共同语义', () => {
  it.each(BACKENDS)('%s：标记次数与帧率无关（walk 步相驱动，30 / 60 / 144fps 各走 3 个步态周期）', (_n, create) => {
    const counts: number[] = [];
    for (const fps of [30, 60, 144]) {
      const p = create();
      p.mount(TEST_VIEWPORT);
      let c = 0;
      p.onMarker?.((m) => {
        if (m === 'footDown') c++;
      });
      const frames = fps * 3;
      p.step(1 / fps, frameInput('walk', { gaitPhase: 0.001, vx: 95 }));
      c = 0;
      for (let i = 1; i <= frames; i++) p.step(1 / fps, frameInput('walk', { gaitPhase: 0.001 + i / fps, vx: 95 }));
      counts.push(c);
      p.dispose();
    }
    expect(new Set(counts).size).toBe(1);
    expect(counts[0]).toBe(6);
  });

  it.each(BACKENDS)('%s：不支持的姿态沿 fallback 回退（kick → stomp），stomp 的 footDown 照常发出', (_n, create) => {
    const p = create();
    p.mount(TEST_VIEWPORT);
    const seen: ContactMarker[] = [];
    p.onMarker?.((m) => seen.push(m));
    run(p, 'kick', 2);
    expect(seen).toContain('footDown');
    p.dispose();
  });

  it.each(BACKENDS)('%s：朝左时绘制盒以脚底中心为轴镜像', (_n, create) => {
    const p = create();
    p.mount(TEST_VIEWPORT);
    run(p, 'press', 0.4, { facing: 1, x: 400 });
    const r = p.getBounds();
    const q = create();
    q.mount(TEST_VIEWPORT);
    run(q, 'press', 0.4, { facing: -1, x: 400 });
    const l = q.getBounds();
    expect(r && l).toBeTruthy();
    // 像素后端按整像素对齐，容差一个像素块
    if (r && l) expect(Math.abs(l.x - (800 - (r.x + r.width)))).toBeLessThanOrEqual(3);
    p.dispose();
    q.dispose();
  });

  it.each(BACKENDS.filter(([n]) => n !== 'AtlasPuppet'))('%s：像素级拾取——躯体内命中，绘制盒角落的透明处不命中', (_n, create) => {
    const p = create();
    p.mount(TEST_VIEWPORT);
    run(p, 'idle', 0.5, { x: 400, y: 600 });
    const b = p.getBounds();
    const pb = p.getPaintBounds();
    expect(b && pb).toBeTruthy();
    if (b && pb) {
      expect(p.hitTest(400, b.y + b.height * 0.55)).toBe(true);
      expect(p.hitTest(pb.x + 1, pb.y + 1)).toBe(false);
      expect(p.hitTest(pb.x - 10, pb.y + pb.height / 2)).toBe(false);
    }
    p.dispose();
  });

  it.each(BACKENDS)('%s：真实画布上 idle 绘出非空像素，脚底一行有像素、脚底以下两像素外为空', async (name, create) => {
    const p = create();
    p.mount(TEST_VIEWPORT);
    if (p instanceof AtlasPuppet) await p.ready;
    run(p, 'idle', 0.3, { x: 400, y: 600 });
    const c = canvas();
    p.render2D?.(c.ctx, TEST_VIEWPORT);
    let foot = 0;
    for (let x = 370; x <= 430; x++) foot = Math.max(foot, c.alphaAt(x, 598));
    expect(foot, `${name} 脚底`).toBeGreaterThan(0);
    let below = 0;
    for (let x = 370; x <= 430; x++) below = Math.max(below, c.alphaAt(x, 605));
    expect(below, `${name} 脚底以下`).toBe(0);
    p.dispose();
  });
});

describe('物理链注入（实施计划 G14）', () => {
  it('RigPuppet 与 PixelPuppet 用注入的工厂创建链、以根节点驱动，并把冲量转给链', () => {
    const made: Array<{ steps: number; impulses: number }> = [];
    const factory: PhysicsChainFactory = (spec) => {
      const rec = { steps: 0, impulses: 0 };
      made.push(rec);
      const nodes = Array.from({ length: spec.segments + 1 }, (_v, i) => ({ x: i * spec.segmentLengthPx, y: 0 }));
      const chain: PhysicsChain = {
        nodes,
        angles: new Array<number>(spec.segments).fill(0),
        reset(root) {
          nodes.forEach((n, i) => {
            n.x = root.x + i * spec.segmentLengthPx;
            n.y = root.y;
          });
        },
        step(_dt, root) {
          rec.steps++;
          nodes.forEach((n, i) => {
            n.x = root.x + i * spec.segmentLengthPx;
            n.y = root.y;
          });
        },
        impulse() {
          rec.impulses++;
        },
      };
      return chain;
    };
    for (const p of [new RigPuppet({ character, pack: RIG, chainFactory: factory }), new PixelPuppet({ character, pack: PIXEL, chainFactory: factory })]) {
      p.mount(TEST_VIEWPORT);
      run(p, 'idle', 0.5);
      p.triggerImpulse('poke');
      run(p, 'idle', 0.1);
      p.dispose();
    }
    expect(made).toHaveLength(2);
    for (const r of made) {
      expect(r.steps).toBeGreaterThan(30);
      expect(r.impulses).toBe(1);
    }
  });

  it('物理按固定步长走、根部落后时，画出来的链仍从挂点开始，不和身子脱开', () => {
    // 一条不会自己跟上的链：画的时候要由后端把它挪回挂点
    const lagging: PhysicsChainFactory = (spec) => {
      const nodes = Array.from({ length: spec.segments + 1 }, () => ({ x: 0, y: 0 }));
      return {
        nodes,
        angles: new Array<number>(spec.segments).fill(0),
        reset(root) {
          nodes.forEach((n, i) => {
            n.x = root.x;
            n.y = root.y + i * spec.segmentLengthPx;
          });
        },
        step() {},
        impulse() {},
      };
    };
    const drawn: Array<ReadonlyArray<{ readonly x: number; readonly y: number }>> = [];
    const p = createProceduralVectorPuppet({
      character,
      chainFactory: lagging,
      body: {
        ...createSoftBody(),
        chains: [{ id: 'tail', layer: 'front', width: [4, 2], token: 'accent', spec: { segments: 3, segmentLengthPx: 6, restAngleRad: 0, stiffness: 0.5, damping: 0.5, gravityScale: 0, maxBendRad: 1 } }],
        chainAnchor(_id, _state, out) {
          out.x = 0;
          out.y = 0;
          out.angle = 0;
        },
        drawChain(_ctx, _slot, nodes) {
          drawn.push(nodes.map((n) => ({ x: n.x, y: n.y })));
        },
      },
    });
    p.mount(TEST_VIEWPORT);
    p.step(1 / 60, frameInput('idle', { x: 400, y: 600 }));
    p.step(1 / 60, frameInput('idle', { x: 440, y: 570 }));
    p.render2D(canvas().ctx, TEST_VIEWPORT);
    const nodes = drawn.at(-1);
    expect(nodes?.[0]?.x).toBeCloseTo(440, 3);
    expect(nodes?.[0]?.y).toBeCloseTo(570, 3);
    // 整条一起挪，形状不变
    expect((nodes?.[3]?.y ?? 0) - (nodes?.[0]?.y ?? 0)).toBeGreaterThan(0);
    expect(nodes?.[3]?.x).toBeCloseTo(440, 3);
    p.dispose();
  });

  it('链节画进绘制盒（getPaintBounds 包含链尖）', () => {
    const p = createRigPuppet({ character, pack: RIG });
    p.mount(TEST_VIEWPORT);
    run(p, 'idle', 0.3, { x: 400, y: 600 });
    const pb = p.getPaintBounds();
    const b = p.getBounds();
    expect(pb && b).toBeTruthy();
    // 丝带从后脑向后垂下，绘制盒向后延伸超过碰撞盒
    if (pb && b) expect(pb.x).toBeLessThan(b.x - 4);
    p.dispose();
  });
});

describe('RigPuppet', () => {
  it('两骨 IK：手尖到达目标点（误差 ≤ 0.5 单位），弯向随片段的 bend 切换', () => {
    const elbowSide = (pose: string, target: readonly [number, number]): number => {
      const p = new RigPuppet({ character, pack: RIG });
      p.mount(TEST_VIEWPORT);
      run(p, pose, 0.5);
      const up = p.bone('armU');
      const low = p.bone('armL');
      expect(up && low).toBeTruthy();
      if (!up || !low) return 0;
      expect(Math.hypot(low.tipX - target[0], low.tipY - target[1])).toBeLessThanOrEqual(0.5);
      p.dispose();
      // 肘部在“肩 → 目标”连线的哪一侧
      return Math.sign((target[0] - up.x) * (low.y - up.y) - (target[1] - up.y) * (low.x - up.x));
    };
    const cover = elbowSide('coverEyes', [12, -62]);
    // press 在 t = 0.5s 时处于 (19, -36) → (18, -38) 的插值段
    const p = new RigPuppet({ character, pack: RIG });
    p.mount(TEST_VIEWPORT);
    run(p, 'press', 0.5);
    const tip = p.bone('armL');
    p.dispose();
    const u = (0.5 - 0.2) / 0.6;
    const press = elbowSide('press', [19 + (18 - 19) * u, -36 + (-38 + 36) * u]);
    expect(tip).toBeTruthy();
    expect(cover).not.toBe(0);
    expect(press).toBe(-cover);
  });

  it('蒙皮躯干：前倾时整条闭合路径连续变形（零接缝），顶部随躯干前移、底部几乎不动', () => {
    const p = createRigPuppet({ character, pack: RIG });
    p.mount(TEST_VIEWPORT);
    run(p, 'peek', 0.5, { x: 400, y: 600 });
    const rec = createRecordingContext2D();
    p.render2D(rec.ctx, TEST_VIEWPORT);
    const firstBez = rec.calls.findIndex((c) => c.method === 'bezierCurveTo');
    const move = rec.calls.slice(0, firstBez).reverse().find((c) => c.method === 'moveTo');
    const bez = rec.calls[firstBez];
    expect(move && bez).toBeTruthy();
    if (!move || !bez) return;
    // 躯干是一条路径：M → C → L → C → Z
    const seq = rec.calls.slice(firstBez - 1, firstBez + 5).map((c) => c.method);
    expect(seq).toEqual(expect.arrayContaining(['moveTo', 'bezierCurveTo', 'lineTo', 'bezierCurveTo', 'closePath']));
    const [bx, by] = move.args as [number, number];
    const tx = Number(bez.args[4]);
    // 静止时底部 (-14, -22)、左上 (-8, -53)；前倾 0.3rad 绕髋 (0, -20)：底部离髋近，位移约 4，顶部约 10
    const bottomShift = Math.hypot(bx + 14, by + 22);
    expect(bottomShift).toBeLessThan(5);
    expect(tx + 8).toBeGreaterThan(bottomShift * 1.8);
    p.dispose();
  });

  it('多视角：turnTarget 转到正侧时换上侧面附件，回正后换回', () => {
    const p = createRigPuppet({ character, pack: RIG });
    expect(p.capabilities.turn).toBe('views');
    p.mount(TEST_VIEWPORT);
    const headRy = (): number[] => {
      const rec = createRecordingContext2D();
      p.render2D(rec.ctx, TEST_VIEWPORT);
      return rec.calls.filter((c) => c.method === 'ellipse').map((c) => Number(c.args[3]));
    };
    run(p, 'idle', 1, { turnTarget: 1 });
    expect(headRy()).toContain(11); // headSide
    run(p, 'idle', 1, { turnTarget: 0 });
    expect(headRy()).toContain(13); // head（正面）
    p.dispose();
  });

  it('片段交叉淡化：切换姿态后的前几帧处在两姿态之间', () => {
    const p = createRigPuppet({ character, pack: RIG });
    p.mount(TEST_VIEWPORT);
    run(p, 'idle', 1);
    const stand = p.getBounds()?.height ?? 0;
    run(p, 'sit', 1);
    const sit = p.getBounds()?.height ?? 0;
    run(p, 'idle', 1);
    p.step(1 / 60, frameInput('sit'));
    p.step(1 / 60, frameInput('sit'));
    const mid = p.getBounds()?.height ?? 0;
    expect(sit).toBeLessThan(stand - 6);
    expect(mid).toBeGreaterThan(sit + 1);
    expect(mid).toBeLessThan(stand);
    p.dispose();
  });

  it('表情替换插槽附件并交叉淡化：切换瞬间两套眼睛各按权重画一次，淡化结束只剩新表情', () => {
    const p = createRigPuppet({ character, pack: RIG });
    expect(p.capabilities.expressions).toEqual(expect.arrayContaining(['neutral', 'happy', 'joy', 'sleepy']));
    p.mount(TEST_VIEWPORT);
    const eyeQuads = (): number => {
      const rec = createRecordingContext2D();
      p.render2D(rec.ctx, TEST_VIEWPORT);
      return rec.calls.filter((c) => c.method === 'quadraticCurveTo').length;
    };
    run(p, 'idle', 0.5, { expression: 'neutral', blinkMode: 'slow' });
    expect(eyeQuads()).toBe(0);
    p.step(1 / 60, frameInput('idle', { expression: 'happy', blinkMode: 'slow' }));
    expect(eyeQuads()).toBe(2); // 淡化中：happy 的两道弧 + neutral 的竖线
    run(p, 'idle', 0.5, { expression: 'happy', blinkMode: 'slow' });
    expect(eyeQuads()).toBe(2);
    p.dispose();
  });
});

describe('RigPack 校验', () => {
  it('夹具合格', () => {
    expect(validateRigPack(RIG)).toEqual([]);
  });

  it('接受 #rrggbb 字面固定色（眼白、金属等不随调色板映射）', () => {
    const r = RIG as unknown as Record<string, unknown>;
    const withLiteral = { ...r, attachments: { ...(r['attachments'] as object), arm: { type: 'path', d: 'M 0 0 L 1 1', fill: '#FFFFFF', stroke: '#cfcbc7' } } };
    expect(validateRigPack(withLiteral)).toEqual([]);
    expect(() => createRigPuppet({ character, pack: withLiteral })).not.toThrow();
  });

  it('配饰槽位只扩绘制包围盒，不进碰撞框', () => {
    const r = RIG as unknown as { attachments: object; slots: Array<Record<string, unknown>> };
    const antenna = { ...r, attachments: { ...r.attachments, antenna: { type: 'path', d: 'M 0 0 L 0 -400', stroke: 'outline' } }, slots: [...r.slots, { id: 'antenna', bone: 'root', attachment: 'antenna', accessory: true }] };
    expect(validateRigPack(antenna)).toEqual([]);
    const plain = createRigPuppet({ character, pack: RIG });
    const withAcc = createRigPuppet({ character, pack: antenna });
    for (const p of [plain, withAcc]) {
      p.mount(TEST_VIEWPORT);
      p.step(1 / 60, frameInput('idle', { x: 400, y: 600 }));
    }
    expect(withAcc.getBounds()).toEqual(plain.getBounds());
    const paint = withAcc.getPaintBounds();
    const base = plain.getPaintBounds();
    expect(paint && base && paint.y < base.y - 100).toBe(true);
    expect(validateRigPack({ ...antenna, slots: [...r.slots, { id: 'antenna', bone: 'root', attachment: 'antenna', accessory: 'yes' }] }).join('\n')).toContain('accessory');
  });

  it('视角变形：正侧面压窄纸身、按 clipLeft 裁掉远侧，碰撞框随之变窄', () => {
    const r = RIG as unknown as { attachments: object; slots: Array<Record<string, unknown>> };
    const squeezed = {
      ...r,
      slots: r.slots.map((s) => ({ ...s, views: undefined, viewTransform: { threeQuarter: { sx: 0.7 }, side: { sx: 0.4, dx: 2, clipLeft: -3 } } })),
    };
    expect(validateRigPack(squeezed)).toEqual([]);
    const p = createRigPuppet({ character, pack: squeezed });
    expect(p.capabilities.turn).toBe('views');
    p.mount(TEST_VIEWPORT);
    run(p, 'idle', 1, { turnTarget: 0 });
    const front = p.getBounds();
    run(p, 'idle', 1, { turnTarget: 1 });
    const side = p.getBounds();
    expect(front && side).toBeTruthy();
    if (!front || !side) return;
    expect(side.width).toBeLessThan(front.width * 0.6);
    const rec = createRecordingContext2D();
    p.render2D(rec.ctx, TEST_VIEWPORT);
    expect(rec.calls.some((c) => c.method === 'clip')).toBe(true);
    const bad = (t: unknown): string => validateRigPack({ ...r, slots: r.slots.map((s) => ({ ...s, viewTransform: t })) }).join('\n');
    expect(bad({ side: { sx: 0 } })).toContain('sx');
    expect(bad({ back: {} })).toContain('视角 back');
    expect(bad({ side: { hidden: 1 } })).toContain('hidden');
    p.dispose();
  });

  it.each([
    ['父骨骼排在后面', (r: Record<string, unknown>) => ({ ...r, bones: [...(r['bones'] as unknown[])].reverse() }), '父骨骼'],
    ['蒙皮权重数量不符', (r: Record<string, unknown>) => ({ ...r, attachments: { ...(r['attachments'] as object), body: { type: 'skinnedPath', d: 'M 0 0 L 1 1', weights: [[['hip', 1]]] } } }), 'weights 数量'],
    ['权重和不为 1', (r: Record<string, unknown>) => ({ ...r, attachments: { ...(r['attachments'] as object), body: { type: 'skinnedPath', d: 'M 0 0 L 1 1', weights: [[['hip', 1]], [['hip', 0.5]]] } } }), '权重和'],
    ['缺 idle', (r: Record<string, unknown>) => ({ ...r, clips: { walk: (r['clips'] as Record<string, unknown>)['walk'] } }), 'idle'],
    ['非标准标记', (r: Record<string, unknown>) => ({ ...r, clips: { ...(r['clips'] as object), wave: { duration: 1, loop: true, markers: { bonk: 0.5 } } } }), 'bonk'],
    ['IK 下臂父骨骼不对', (r: Record<string, unknown>) => ({ ...r, clips: { ...(r['clips'] as object), press: { duration: 1, loop: true, ik: [{ bones: ['legL', 'armL'], target: [[0, 0, 0]], bend: 1 }] } } }), '父骨骼必须是'],
    ['关键帧时间倒序', (r: Record<string, unknown>) => ({ ...r, clips: { ...(r['clips'] as object), wave: { duration: 1, loop: true, bones: { armU: { rotate: [[0.5, 1], [0.2, 0]] } } } } }), '递增'],
    ['路径无法解析', (r: Record<string, unknown>) => ({ ...r, attachments: { ...(r['attachments'] as object), arm: { type: 'path', d: '10 10 L 2 2' } } }), '无法解析'],
    ['非法颜色写法', (r: Record<string, unknown>) => ({ ...r, attachments: { ...(r['attachments'] as object), arm: { type: 'path', d: 'M 0 0 L 1 1', fill: 'red' } } }), '色板令牌'],
    ['短写字面色', (r: Record<string, unknown>) => ({ ...r, attachments: { ...(r['attachments'] as object), arm: { type: 'path', d: 'M 0 0 L 1 1', stroke: '#f00' } } }), '#rrggbb'],
  ])('拒收：%s', (_label, mutate, needle) => {
    const problems = validateRigPack(mutate(RIG as unknown as Record<string, unknown>));
    expect(problems.join('\n')).toContain(needle);
    expect(() => createRigPuppet({ character, pack: mutate(RIG as unknown as Record<string, unknown>) })).toThrow(/RigPack 不合格/);
  });
});

describe('PixelPuppet', () => {
  it('位打包往返：1 / 2 / 4 / 8 位都无损', () => {
    for (const bpp of [1, 2, 4, 8] as const) {
      const n = 37 * 5;
      const src = Uint8Array.from({ length: n }, (_v, i) => (i * 7 + 3) % (1 << bpp));
      expect(Array.from(decodePixelFrame(encodePixelFrame(src, bpp), 37, 5, bpp))).toEqual(Array.from(src));
    }
  });

  it('整像素：在小数坐标、scale 1.3 下绘制，像素网格尺寸为整数且无半透明边', () => {
    const vp = { ...TEST_VIEWPORT, scale: 1.3 };
    const p = new PixelPuppet({ character, pack: PIXEL });
    p.mount(vp);
    run(p, 'idle', 0.1, { x: 400, y: 600 });
    const c = canvas();
    c.ctx.translate(0.37, 0.61); // 管线吸附之前的小数偏移由管线负责；这里只验证躯体自身的像素块是整像素
    c.ctx.setTransform(1, 0, 0, 1, 0, 0);
    p.render2D(c.ctx, vp);
    const data = c.ctx.getImageData(340, 480, 120, 125).data;
    let partial = 0;
    for (let i = 3; i < data.length; i += 4) {
      const a = data[i] ?? 0;
      if (a > 0 && a < 255) partial++;
    }
    expect(partial).toBe(0);
    p.dispose();
  });

  it('getPoseFrame：报正在播的片段与片段内帧序号；包里没有的姿态报实际回落到的片段', () => {
    const p = new PixelPuppet({ character, pack: PIXEL });
    p.mount(TEST_VIEWPORT);
    expect(p.getPoseFrame()).toBeNull();
    const seen = new Set<number>();
    for (let i = 0; i < 30; i++) {
      run(p, 'idle', 1 / 60, { x: 400, y: 600 });
      const pf = p.getPoseFrame();
      expect(pf?.pose).toBe('idle');
      seen.add(pf?.frame ?? -1);
    }
    // 占位包的 idle 两帧轮播：半秒内两帧都播到，且序号是片段内的位置而不是帧库下标
    expect([...seen].sort()).toEqual([0, 1]);
    run(p, 'kick', 0.05, { x: 400, y: 600 });
    const fell = p.getPoseFrame()?.pose ?? '';
    expect(fell).not.toBe('kick');
    expect(Object.keys(PIXEL.clips)).toContain(fell);
    p.dispose();
  });

  it('调色板插值：拟态时令牌色向目标色过渡，固定色（眼白）不变', () => {
    const p = new PixelPuppet({ character, pack: PIXEL });
    expect(p.capabilities.paletteOverride).toBe(true);
    p.mount(TEST_VIEWPORT);
    run(p, 'idle', 0.05, { x: 400, y: 600 });
    const before = canvas();
    p.render2D(before.ctx, TEST_VIEWPORT);
    run(p, 'idle', 2, { x: 400, y: 600, paletteOverride: [40, 200, 60] });
    const after = canvas();
    p.render2D(after.ctx, TEST_VIEWPORT);
    // 躯干中部（主色）
    const g = 2;
    const bodyX = 400 + (6 - 12) * g;
    const bodyY = 600 + (14 - 32) * g;
    const b0 = before.rgbAt(bodyX, bodyY);
    const b1 = after.rgbAt(bodyX, bodyY);
    expect(b1[1]).toBeGreaterThan(b0[1] + 20);
    // 眼白（索引 5，固定 #fff）
    // 身体高光是固定白（索引 5）；idle 两帧分别在第 5、6 行，取当前帧可能的两个位置之一为白即可
    const shineX = 400 + (7.5 - 12) * g;
    const shine = [5.5, 6.5].map((row) => after.rgbAt(shineX, 600 + (row - 32) * g));
    const eyeX = shineX;
    const eyeY = 600 + ((shine[0]?.[0] === 255 ? 5.5 : 6.5) - 32) * g;
    expect(after.rgbAt(eyeX, eyeY)).toEqual([255, 255, 255]);
    p.dispose();
  });

  it('心情色（moodTints）：没有拟态时按表情往心情色走一部分，换回无心情的表情后复原；拟态优先', () => {
    const pack = { ...PIXEL, moodTints: { shy: { color: '#ff3399', strength: 0.6 } } };
    expect(validatePixelPack(pack)).toEqual([]);
    expect(validatePixelPack({ ...PIXEL, moodTints: { shy: { color: 'pink', strength: 0.6 } } }).join('\n')).toContain('moodTints');
    expect(validatePixelPack({ ...PIXEL, moodTints: { shy: { color: '#ff3399', strength: 2 } } }).join('\n')).toContain('moodTints');
    const p = new PixelPuppet({ character, pack });
    p.mount(TEST_VIEWPORT);
    const g = 2;
    const bodyX = 400 + (6 - 12) * g;
    const bodyY = 600 + (14 - 32) * g;
    const sample = (expression: string, extra: Parameters<typeof frameInput>[1] = {}): [number, number, number] => {
      run(p, 'idle', 2, { x: 400, y: 600, expression, ...extra });
      const c = canvas();
      p.render2D(c.ctx, TEST_VIEWPORT);
      return c.rgbAt(bodyX, bodyY);
    };
    const plain = sample('neutral');
    const shy = sample('shy');
    expect(shy[0]).toBeGreaterThan(plain[0] + 20);
    expect(sample('neutral')).toEqual(plain);
    const camo = sample('shy', { paletteOverride: [40, 200, 60] });
    expect(camo[1]).toBeGreaterThan(camo[0]);
    p.dispose();
  });

  it('心情色不改标了 mood: false 的颜色（头冠、描边），真正拟态时照样改', () => {
    const pack: PixelPackV1 = { ...PIXEL, palette: PIXEL.palette.map((c) => ({ ...c, mood: false })), moodTints: { shy: { color: '#ff3399', strength: 0.6 } } };
    expect(validatePixelPack(pack)).toEqual([]);
    expect(validatePixelPack({ ...PIXEL, palette: [{ token: 'base', mood: 'no' }] }).join('\n')).toContain('mood');
    const p = new PixelPuppet({ character, pack });
    p.mount(TEST_VIEWPORT);
    const g = 2;
    const sample = (expression: string, extra: Parameters<typeof frameInput>[1] = {}): [number, number, number] => {
      run(p, 'idle', 2, { x: 400, y: 600, expression, ...extra });
      const c = canvas();
      p.render2D(c.ctx, TEST_VIEWPORT);
      return c.rgbAt(400 + (6 - 12) * g, 600 + (14 - 32) * g);
    };
    const plain = sample('neutral');
    expect(sample('shy')).toEqual(plain);
    const camo = sample('shy', { paletteOverride: [40, 200, 60] });
    expect(camo).not.toEqual(plain);
    p.dispose();
  });

  it('PixelPack 校验：夹具合格；颜色超出位深、帧数据不足、叠加帧越界都被拒收', () => {
    expect(validatePixelPack(PIXEL)).toEqual([]);
    expect(validatePixelPack({ ...PIXEL, bitsPerPixel: 2 }).join('\n')).toContain('最多 3 色');
    expect(validatePixelPack({ ...PIXEL, frames: ['AAAA', ...PIXEL.frames.slice(1)] }).join('\n')).toContain('数据不足');
    expect(validatePixelPack({ ...PIXEL, blink: { frame: 99, x: 0, y: 0 } }).join('\n')).toContain('不存在的帧');
    expect(validatePixelPack({ ...PIXEL, palette: [{ color: 'red' }] }).join('\n')).toContain('固定色');
  });
  /**
   * 炮塔眼夹具：在占位包上加两只单像素眼（红 / 绿）、一张嘴型叠加帧（蓝），
   * 第二只眼完全独立游移；peek 片段用 look 让两只眼各看一边；lick 片段的嘴型画在躯体帧里。
   */
  function turretPack(): PixelPackV1 {
    const one = (x: number, y: number, c: number): string => {
      const px = new Uint8Array(PX_W * PX_H);
      px[y * PX_W + x] = c;
      return encodePixelFrame(px, 4);
    };
    const base = PIXEL.frames.length;
    return {
      ...PIXEL,
      palette: [...PIXEL.palette, { color: '#ff0000' }, { color: '#00ff00' }, { color: '#0000ff' }],
      frames: [...PIXEL.frames, one(14, 8, 6), one(8, 8, 7), one(14, 9, 1), one(8, 9, 1), one(12, 20, 8), one(0, 0, 0)],
      blink: undefined,
      pupils: undefined,
      eyes: [
        { x: 14, y: 8, frame: base, closed: base + 2, range: 2, independence: 0 },
        { x: 8, y: 8, frame: base + 1, closed: base + 3, range: 2, independence: 1 },
      ],
      expressions: { neutral: { frame: base + 5, x: 0, y: 0, over: true, mouth: { frame: base + 4, x: 0, y: 0 } } },
      clips: {
        ...PIXEL.clips,
        peek: { frames: [0], durationMs: 200, loop: true, look: [[[1, 0], [-1, 0]]] },
        lick: { ...(PIXEL.clips['lick'] ?? { frames: [0], durationMs: 100, loop: true }), mouth: 'baked', expressions: undefined } as never,
      },
    };
  }
  /** 找出某个纯色像素块所在的资产格（x, y）；找不到返回 null */
  const find = (c: ReturnType<typeof canvas>, rgb: readonly [number, number, number]): readonly [number, number] | null => {
    const d = c.ctx.getImageData(370, 530, 60, 75).data;
    for (let i = 0; i < d.length; i += 4)
      if (d[i] === rgb[0] && d[i + 1] === rgb[1] && d[i + 2] === rgb[2]) {
        const k = i / 4;
        return [Math.floor((370 + (k % 60) - 400) / 2) + 12, Math.floor((530 + Math.floor(k / 60) - 600) / 2) + 32];
      }
    return null;
  };

  it('炮塔眼校验：眼帧越界、independence 越界、表情眼珠数量不符、look 每帧眼数不符都被拒收', () => {
    const t = turretPack();
    expect(validatePixelPack(t)).toEqual([]);
    expect(validatePixelPack({ ...t, eyes: [{ x: 1, y: 1, frame: 999, closed: 0, range: 1, independence: 0 }] }).join('\n')).toContain('不存在的帧');
    expect(validatePixelPack({ ...t, eyes: [{ x: 1, y: 1, frame: 0, closed: 0, range: 1, independence: 2 }] }).join('\n')).toContain('independence');
    expect(validatePixelPack({ ...t, expressions: { neutral: { frame: 0, x: 0, y: 0, pupils: [0] } } }).join('\n')).toContain('pupils 长度');
    expect(validatePixelPack({ ...t, clips: { ...t.clips, peek: { frames: [0], durationMs: 100, loop: true, look: [[[0, 0]]] } } }).join('\n')).toContain('look 每帧');
  });

  it('炮塔眼：第一只眼跟视线；片段 look 让两只眼各看一边；嘴型叠加层在 baked 片段里不画', () => {
    const p = new PixelPuppet({ character, pack: turretPack(), random: () => 0.5 });
    p.mount(TEST_VIEWPORT);
    // 视线向右：第一只眼的瞳孔向右移（最多 range = 2 格）
    run(p, 'idle', 1, { x: 400, y: 600, gazeTarget: { x: 1400, y: 560 } });
    const a = canvas();
    p.render2D(a.ctx, TEST_VIEWPORT);
    expect(find(a, [255, 0, 0])?.[0]).toBeGreaterThan(14);
    // 嘴型（蓝）在普通片段里画出来
    expect(find(a, [0, 0, 255])).not.toBeNull();
    // 两只眼各看一边
    run(p, 'peek', 1, { x: 400, y: 600 });
    const b = canvas();
    p.render2D(b.ctx, TEST_VIEWPORT);
    expect(find(b, [255, 0, 0])?.[0]).toBe(16);
    expect(find(b, [0, 255, 0])?.[0]).toBe(6);
    // baked：嘴型画在躯体帧里，表情嘴不叠
    run(p, 'lick', 0.05, { x: 400, y: 600 });
    const c = canvas();
    p.render2D(c.ctx, TEST_VIEWPORT);
    expect(find(c, [0, 0, 255])).toBeNull();
    p.dispose();
  });

  it('拟态扫色（paletteSweepSec）：换色时新颜色从右（头）向左扫过，扫完后整体到位', () => {
    const p = new PixelPuppet({ character, pack: { ...PIXEL, paletteSweepSec: 0.5 } });
    p.mount(TEST_VIEWPORT);
    run(p, 'idle', 0.2, { x: 400, y: 600 });
    run(p, 'idle', 0.25, { x: 400, y: 600, paletteOverride: [230, 40, 30] });
    const mid = canvas();
    p.render2D(mid.ctx, TEST_VIEWPORT);
    const red = (c: ReturnType<typeof canvas>, x: number): number => c.rgbAt(400 + (x - 12) * 2 + 1, 600 + (16 - 32) * 2 + 1)[0];
    // 半程：头那侧（x = 19）已变红，尾那侧（x = 4）还是原色（新颜色从头一圈圈往外漫）
    expect(red(mid, 19)).toBeGreaterThan(red(mid, 4) + 40);
    run(p, 'idle', 1, { x: 400, y: 600, paletteOverride: [230, 40, 30] });
    const end = canvas();
    p.render2D(end.ctx, TEST_VIEWPORT);
    expect(Math.abs(red(end, 19) - red(end, 5))).toBeLessThan(25);
    p.dispose();
  });

  it('扫到一半又换色：没扫到的地方还是屏幕上原来的颜色，两道各漫各的，哪一块都不一下子跳过去', () => {
    const p = new PixelPuppet({ character, pack: { ...PIXEL, chains: [], paletteSweepSec: 1 } });
    p.mount(TEST_VIEWPORT);
    const red: [number, number, number] = [230, 40, 30];
    const tail = (): [number, number, number] => {
      const c = canvas();
      p.render2D(c.ctx, TEST_VIEWPORT);
      return c.rgbAt(400 + (4 - 12) * 2 + 1, 600 + (16 - 32) * 2 + 1);
    };
    run(p, 'idle', 0.2, { x: 400, y: 600 });
    const own = tail();
    run(p, 'idle', 0.45, { x: 400, y: 600, paletteOverride: red });
    expect(tail()).toEqual(own);
    // 头已经红了，尾巴还没轮到，这时又要变回去
    const seen: string[] = [];
    for (let i = 0; i < 120; i++) {
      run(p, 'idle', 1 / 60, { x: 400, y: 600 });
      const now = tail().join();
      if (now !== seen[seen.length - 1]) seen.push(now);
    }
    // 尾巴：原色 → 头一道漫到时一次变红 → 后一道漫到时变回来，没有别的颜色
    expect(seen).toHaveLength(3);
    expect([seen[0], seen[2]]).toEqual([own.join(), own.join()]);
    expect(Number(seen[1]?.split(',')[0])).toBeGreaterThan(own[0] + 60);
    p.dispose();
  });

  it.each([0, 1])('心情色褪掉的时候（扫色 %d 秒）：标了 mood: false 的颜色一直是原色，不沾上一点', (paletteSweepSec) => {
    const pack: PixelPackV1 = { ...PIXEL, chains: [], paletteSweepSec, moodTints: { shy: { color: '#30ff30', strength: 0.8 } }, palette: PIXEL.palette.map((c) => ('token' in c && c.token === 'base' ? { ...c, mood: false } : c)) };
    const p = new PixelPuppet({ character, pack });
    p.mount(TEST_VIEWPORT);
    const seen = new Set<string>();
    const at = (expression: string, sec: number): void => {
      for (let i = 0; i < sec * 60; i++) {
        run(p, 'idle', 1 / 60, { x: 400, y: 600, expression });
        const c = canvas();
        p.render2D(c.ctx, TEST_VIEWPORT);
        seen.add(c.rgbAt(400 + (4 - 12) * 2 + 1, 600 + (16 - 32) * 2 + 1).join());
      }
    };
    at('neutral', 0.1);
    at('shy', 0.6);
    at('neutral', 0.5);
    at('shy', 0.5);
    at('neutral', 1.5);
    expect([...seen]).toHaveLength(1);
    p.dispose();
  });

  it('固定色 camo：标了 camo 的原作配色跟着拟态换色，没标的保持原样（高光白不该变色）', () => {
    const swap = (camo: boolean): PixelPackV1 => ({ ...PIXEL, palette: PIXEL.palette.map((c) => ('token' in c && c.token === 'base' && c.tone === undefined ? { color: '#7fb0d8', camo } : c)) });
    const body = (pack: PixelPackV1): [number, number, number] => {
      const p = new PixelPuppet({ character, pack });
      p.mount(TEST_VIEWPORT);
      run(p, 'idle', 1.5, { x: 400, y: 600, paletteOverride: [230, 40, 30] });
      const c = canvas();
      p.render2D(c.ctx, TEST_VIEWPORT);
      p.dispose();
      return c.rgbAt(400 + (19 - 12) * 2 + 1, 600 + (16 - 32) * 2 + 1);
    };
    const followed = body(swap(true));
    const fixed = body(swap(false));
    expect(followed[0]).toBeGreaterThan(followed[2] + 80);
    expect(fixed).toEqual([0x7f, 0xb0, 0xd8]);
  });
});

describe('AtlasPuppet', () => {
  it('createImageBitmap(Blob) 解码：零网络请求、零 <img>；解码前画剪影占位，解码后画图集像素', async () => {
    const resourcesBefore = performance.getEntriesByType('resource').length;
    const p = new AtlasPuppet({ character, pack: ATLAS });
    p.mount(TEST_VIEWPORT);
    run(p, 'idle', 0.05, { x: 400, y: 600 });
    expect(p.decoded).toBe(false);
    const placeholder = canvas();
    p.render2D(placeholder.ctx, TEST_VIEWPORT);
    expect(placeholder.alphaAt(400, 560)).toBeGreaterThan(0);
    await p.ready;
    expect(p.decoded).toBe(true);
    run(p, 'idle', 0.05, { x: 400, y: 600 });
    const c = canvas();
    p.render2D(c.ctx, TEST_VIEWPORT);
    const [r, g, b] = c.rgbAt(400, 580);
    expect(Math.abs(r - ATLAS_COLOR[0])).toBeLessThan(4);
    expect(Math.abs(g - ATLAS_COLOR[1])).toBeLessThan(4);
    expect(Math.abs(b - ATLAS_COLOR[2])).toBeLessThan(4);
    expect(performance.getEntriesByType('resource').length).toBe(resourcesBefore);
    expect(document.querySelectorAll('img')).toHaveLength(0);
    p.dispose();
  });

  it('tintable 图集：拟态时以 source-atop 着色，只染不透明像素', async () => {
    const p = new AtlasPuppet({ character, pack: ATLAS });
    p.mount(TEST_VIEWPORT);
    await p.ready;
    run(p, 'idle', 1.5, { x: 400, y: 600, paletteOverride: [30, 200, 60] });
    const c = canvas();
    p.render2D(c.ctx, TEST_VIEWPORT);
    const [r, g] = c.rgbAt(400, 580);
    expect(g).toBeGreaterThan(r);
    expect(c.alphaAt(400 + 40, 580)).toBe(0);
    p.dispose();
  });

  it('dispose 后迟到的解码结果被丢弃', async () => {
    const p = new AtlasPuppet({ character, pack: ATLAS });
    p.mount(TEST_VIEWPORT);
    const ready = p.ready;
    p.dispose();
    await ready;
    expect(p.decoded).toBe(false);
  });

  it('AtlasPack 校验：夹具合格；URL 形式的图集、越界帧都被拒收', () => {
    expect(validateAtlasPack(ATLAS)).toEqual([]);
    expect(validateAtlasPack({ ...ATLAS, image: { ...ATLAS.image, data: 'https://cdn.example/atlas.png' } }).join('\n')).toContain('不能是 URL');
    expect(validateAtlasPack({ ...ATLAS, image: { ...ATLAS.image, data: 'data:image/png;base64,AAAA' } }).join('\n')).toContain('不能是 URL');
    expect(validateAtlasPack({ ...ATLAS, frames: [{ x: 9999, y: 0, w: 10, h: 10, ax: 0, ay: 0 }] }).join('\n')).toContain('超出图集范围');
  });
});

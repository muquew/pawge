import type { PhysicsChain, PhysicsChainFactory, PuppetFrameInput } from '@pawge/contracts';
import { describePuppetConformance, describeRenderPipelineConformance, frameInput, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createToonGltfPuppet, createWebGLBodyPipeline, loadToonModel, type ToonGltfPuppet } from '../src/index.js';
import { createTestFx } from './fixtures/test-fx.js';
import { buildToonFixture, tinyPng, TOON_CHARACTER } from './fixtures/toon-fixture.js';

const MODEL = loadToonModel(buildToonFixture());
const make = (over: Partial<Parameters<typeof createToonGltfPuppet>[0]> = {}): ToonGltfPuppet => createToonGltfPuppet({ character: TOON_CHARACTER, model: MODEL, random: () => 0.5, ...over });

function run(p: ToonGltfPuppet, frames: number, input: Partial<PuppetFrameInput> = {}, pose = 'idle'): void {
  for (let i = 0; i < frames; i++) p.step(1 / 60, frameInput(pose, { x: 400, y: 600, ...input }));
}

describePuppetConformance('ToonGltfPuppet', { create: () => make(), character: TOON_CHARACTER, renderMode: 'webgl2' });
describeRenderPipelineConformance('WebGLBodyPipeline（替身画布）', { create: () => createWebGLBodyPipeline({ fx: createTestFx() }), createPuppet: () => make(), renderMode: 'webgl2' });

describe('ToonGltfPuppet 行为', () => {
  it('配饰材质只扩绘制包围盒，不进碰撞框', () => {
    const plain = make();
    const acc = make({ model: loadToonModel(buildToonFixture({ accessoryMaterials: ['body'] })) });
    for (const p of [plain, acc]) {
      p.mount(TEST_VIEWPORT);
      run(p, 3);
    }
    const a = acc.getBounds();
    const b = plain.getBounds();
    expect(a && b && a.height < b.height * 0.6).toBe(true);
    expect(acc.getPaintBounds()).toEqual(plain.getPaintBounds());
    plain.dispose();
    acc.dispose();
  });

  it('能力：连续转身、声明的姿态 / 表情 / 标记都在角色规格之内，kick 沿 fallback 回退到 stomp', () => {
    const p = make();
    expect(p.capabilities.turn).toBe('continuous');
    expect(p.capabilities.paletteOverride).toBe(true);
    expect(p.capabilities.poses).not.toContain('kick');
    expect(p.capabilities.expressions).toEqual(expect.arrayContaining(['neutral', 'happy', 'surprised', 'sleepy']));
    p.mount(TEST_VIEWPORT);
    run(p, 2, {}, 'kick');
    expect(p.pose).toBe('stomp');
    p.dispose();
  });

  it('脚底中心对齐输入坐标，高度 = heightPx × scale；scale 2 时高度翻倍', () => {
    const p = make();
    p.mount(TEST_VIEWPORT);
    run(p, 30, { turnTarget: 0 });
    const b = p.getBounds();
    expect(b).not.toBeNull();
    if (!b) return;
    expect(b.y + b.height).toBeCloseTo(600, 0);
    expect(b.x + b.width / 2).toBeCloseTo(400, 0);
    expect(b.height).toBeGreaterThan(68);
    expect(b.height).toBeLessThan(78);
    p.resize({ ...TEST_VIEWPORT, scale: 2 });
    run(p, 30, { turnTarget: 0 });
    const b2 = p.getBounds();
    expect(b2?.height ?? 0).toBeGreaterThan(b.height * 1.9);
    p.dispose();
  });

  it('连续转身：正面与侧面的投影不同，朝左与朝右镜像对称', () => {
    const p = make();
    p.mount(TEST_VIEWPORT);
    run(p, 90, { turnTarget: 0 });
    const front = p.nodeScreenPosition('tail2');
    run(p, 90, { turnTarget: 1, facing: 1 });
    const right = p.nodeScreenPosition('tail2');
    run(p, 90, { turnTarget: -1, facing: -1 });
    const left = p.nodeScreenPosition('tail2');
    expect(front && right && left).toBeTruthy();
    if (!front || !right || !left) return;
    // 正面时尾巴藏在身后，侧面时向后伸出；朝右时尾巴在左边
    expect(Math.abs(front.x - 400)).toBeLessThan(3);
    expect(right.x).toBeLessThan(400 - 20);
    expect(left.x).toBeGreaterThan(400 + 20);
    expect(Math.abs(right.x - 400 + (left.x - 400))).toBeLessThan(2);
    p.dispose();
  });

  it('表情：形态键（surprised 鼓起）改变轮廓，显隐表情切换眼睛，眨眼按 blinkMode 发生', () => {
    const p = make();
    p.mount(TEST_VIEWPORT);
    run(p, 30, { turnTarget: 0, expression: 'neutral' });
    const w0 = p.getBounds()?.width ?? 0;
    run(p, 30, { turnTarget: 0, expression: 'surprised' });
    const w1 = p.getBounds()?.width ?? 0;
    expect(w1).toBeGreaterThan(w0 * 1.15);
    // happy 显示另一组眼睛：在眼睛的位置上仍能命中
    run(p, 30, { turnTarget: 0, expression: 'happy' });
    const eye = p.nodeScreenPosition('eyesHappy');
    expect(eye).not.toBeNull();
    if (eye) expect(p.hitTest(eye.x + 0.09 * 72, eye.y)).toBe(true);
    p.dispose();
  });

  it('射线拾取：躯体中心命中、包围盒外与躯体旁的空白处不命中', () => {
    const p = make();
    p.mount(TEST_VIEWPORT);
    run(p, 30, { turnTarget: 0 });
    expect(p.hitTest(400, 600 - 36)).toBe(true);
    expect(p.hitTest(400, 600 - 71)).toBe(true);
    expect(p.hitTest(400 + 30, 600 - 70)).toBe(false); // 头顶收窄处的旁边
    expect(p.hitTest(900, 100)).toBe(false);
    p.dispose();
  });

  it('物理链：注入的链把尾巴骨骼转到链给出的屏幕角度；不注入时只播动画', () => {
    // 一条“直直向下”的假链
    const down: PhysicsChainFactory = (spec) => {
      const nodes = Array.from({ length: spec.segments + 1 }, () => ({ x: 0, y: 0 }));
      const angles = new Array<number>(spec.segments).fill(Math.PI / 2);
      const chain: PhysicsChain = { nodes, angles, reset: () => undefined, step: () => undefined, impulse: () => undefined };
      return chain;
    };
    const p = make({ chainFactory: down });
    p.mount(TEST_VIEWPORT);
    run(p, 20, { turnTarget: 1 });
    const t0 = p.nodeScreenPosition('tail0');
    const t2 = p.nodeScreenPosition('tail2');
    expect(t0 && t2).toBeTruthy();
    if (t0 && t2) {
      expect(Math.abs(t2.x - t0.x)).toBeLessThan(3);
      expect(t2.y).toBeGreaterThan(t0.y + 10);
    }
    const q = make();
    q.mount(TEST_VIEWPORT);
    run(q, 20, { turnTarget: 1 });
    const u0 = q.nodeScreenPosition('tail0');
    const u2 = q.nodeScreenPosition('tail2');
    if (u0 && u2) expect(Math.abs(u2.y - u0.y)).toBeLessThan(3);
    p.dispose();
    q.dispose();
  });

  /** 换了 extras 的占位角色；sit 是它坐着的片段 */
  const built = (over: Record<string, unknown>, sit: Record<string, unknown> = {}): ToonGltfPuppet => {
    const p = make({ model: loadToonModel(buildToonFixture({ extras: (e) => ({ ...e, clips: { ...(e['clips'] as object), sit: { animation: 'pose', ...sit } }, ...over }) })) });
    p.mount(TEST_VIEWPORT);
    return p;
  };
  const at = (p: ToonGltfPuppet, node: string): { x: number; y: number } => p.nodeScreenPosition(node) ?? { x: Number.NaN, y: Number.NaN };
  const apart = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

  it('过场：进出一个姿态先演完过场再接上，只对列出的姿态；没列出的直接换', () => {
    const plain = built({});
    const passing = built({}, { enter: { animation: 'jump', after: ['idle'] }, leave: { animation: 'jump', before: ['idle'] } });
    /** 两只做同样的事，身子最多差了多远（过场借的是跳起来的那一段） */
    const gap = (frames: number, pose: string): number => {
      let most = 0;
      for (let i = 0; i < frames; i++) {
        for (const p of [plain, passing]) run(p, 1, { turnTarget: 1 }, pose);
        most = Math.max(most, apart(at(plain, 'hips'), at(passing, 'hips')));
      }
      return most;
    };
    expect(gap(90, 'idle')).toBeLessThan(0.1);
    expect(gap(60, 'sit')).toBeGreaterThan(1);
    expect(gap(60, 'sit')).toBeLessThan(0.1);
    expect(gap(60, 'idle')).toBeGreaterThan(1);
    run(plain, 240, { turnTarget: 1 }, 'walk');
    run(passing, 240, { turnTarget: 1 }, 'walk');
    expect(gap(60, 'sit')).toBeLessThan(0.1);
    plain.dispose();
    passing.dispose();
  });

  it('过场演到一半改了主意：从身子这会儿的样子接着演；正站起来的接着站，都不从头再来', () => {
    const passing = built({}, { enter: { animation: 'jump', after: ['idle'] }, leave: { animation: 'jump', before: ['idle', 'walk'] } });
    const long = passing.model.animations.get('jump')?.duration ?? 0;
    /** 摆着这个姿势，过场还要演几帧 */
    const left = (pose: string): number => {
      for (let i = 0; i < 600; i++) {
        run(passing, 1, { turnTarget: 1 }, pose);
        if (!passing.inPassage()) return i;
      }
      return Number.POSITIVE_INFINITY;
    };
    run(passing, 60, { turnTarget: 1 }, 'idle');
    expect(passing.inPassage()).toBe(false);
    run(passing, Math.round(long * 60 * 0.3), { turnTarget: 1 }, 'sit');
    expect(passing.inPassage()).toBe(true);
    // 从现在这副样子那一帧接着演，不从头来
    expect(left('idle')).toBeLessThan(long * 60 * 0.8);
    left('sit');
    run(passing, Math.round(long * 60 * 0.5), { turnTarget: 1 }, 'idle');
    expect(passing.inPassage()).toBe(true);
    expect(left('walk')).toBeLessThan(long * 60 * 0.6);
    passing.dispose();
  });

  it('减少动态效果：尾巴跟着摇得小、摇得慢', () => {
    /** 两秒里尾巴来回走的路 */
    const wag = (amplitude: number): number => {
      const p = built({ expressions: { joy: { sway: { hz: 2, bones: { tail0: [0, 35, 0] } } } } });
      run(p, 180, { turnTarget: 0, expression: 'joy', chainMoodScale: { stiffness: 1, amplitude } });
      let way = 0;
      let last = at(p, 'tail2').x;
      for (let i = 0; i < 120; i++) {
        run(p, 1, { turnTarget: 0, expression: 'joy', chainMoodScale: { stiffness: 1, amplitude } });
        way += Math.abs(at(p, 'tail2').x - last);
        last = at(p, 'tail2').x;
      }
      p.dispose();
      return way;
    };
    expect(wag(0.3)).toBeLessThan(wag(1) * 0.2);
  });

  it('表情转动部位：歪头只动头，摇尾巴来回摆，都叠在姿态上；表情收了就回到原处', () => {
    const p = built({ expressions: { curious: { bones: { head: [0, 0, 20] } }, joy: { sway: { hz: 2, bones: { tail0: [0, 35, 0] } } } } });
    run(p, 120, { turnTarget: 0 });
    /** 眼睛在头的哪一侧：呼吸带着整个头上下，不算 */
    const aside = (): number => at(p, 'eyes').x - at(p, 'head').x;
    const straight = aside();
    const head = at(p, 'head').x;
    run(p, 60, { turnTarget: 0, expression: 'curious' });
    expect(Math.abs(aside() - straight)).toBeGreaterThan(0.5);
    expect(Math.abs(at(p, 'head').x - head)).toBeLessThan(0.1);
    const xs: number[] = [];
    run(p, 60, { turnTarget: 0, expression: 'joy' });
    for (let i = 0; i < 60; i++) {
      run(p, 1, { turnTarget: 0, expression: 'joy' });
      xs.push(at(p, 'tail2').x - 400);
    }
    expect(Math.max(...xs)).toBeGreaterThan(3);
    expect(Math.min(...xs)).toBeLessThan(-3);
    run(p, 90, { turnTarget: 0 });
    expect(Math.abs(aside() - straight)).toBeLessThan(0.3);
    p.dispose();
  });

  it('镜头抬高时脚仍在地面线上，朝前的部位画低一些', () => {
    const flat = built({ view: { distance: 2, above: 0 } });
    const raised = built({ view: { distance: 2, above: 0.3 } });
    for (const p of [flat, raised]) run(p, 60, { turnTarget: 0 });
    expect(at(raised, 'Armature').y).toBeCloseTo(600, 0);
    expect(at(raised, 'eyes').y).toBeGreaterThan(at(flat, 'eyes').y + 1);
    flat.dispose();
    raised.dispose();
  });

  it('冲量压扁后回弹，倾斜只影响绘制盒不影响碰撞盒', () => {
    const p = make();
    p.mount(TEST_VIEWPORT);
    run(p, 30, { turnTarget: 0 });
    const h0 = p.getBounds()?.height ?? 0;
    p.triggerImpulse('land', 1);
    run(p, 4, { turnTarget: 0 });
    expect(p.getBounds()?.height ?? 0).toBeLessThan(h0 * 0.95);
    run(p, 120, { turnTarget: 0 });
    expect(p.getBounds()?.height ?? 0).toBeCloseTo(h0, 0);
    run(p, 5, { turnTarget: 0, squashStretch: { sx: 1, sy: 1, tiltRad: 0.4 } });
    const b = p.getBounds();
    const paint = p.getPaintBounds();
    expect(b?.height ?? 0).toBeCloseTo(h0, 0);
    expect(paint?.width ?? 0).toBeGreaterThan((b?.width ?? 0) + 10);
    p.dispose();
  });

  it('内联 PNG 贴图经 createImageBitmap 解码；dispose 后释放', async () => {
    const png = await tinyPng();
    const p = createToonGltfPuppet({ character: TOON_CHARACTER, model: buildToonFixture({ texture: png }) });
    await p.ready;
    expect(p.model.images.length).toBe(1);
    p.dispose();
  });
});

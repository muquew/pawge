import { createFakeSkillContext, createFakeWorld, createSnapshot, entityId, platform, withPlatform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { FOLD_BLEED_PX, FOLD_MAX_PX, FOLD_MAX_RATIO, LENS_GRIP, MAGNIFY, Spring, createSkillEffects, drawDecal, elasticStyle, foldClipPath, lensRadius, pickTarget, strokeAt } from '../src/index.js';
import { effectRig, num, richSnapshot, transformsOf } from './effects-helpers.js';

const CLEAN = (r: ReturnType<typeof effectRig>): void => {
  expect(r.fw.sandbox.activeLeaseCount, '残留租约').toBe(0);
  expect(r.fc.liveLayers.size, '残留道具层').toBe(0);
};

describe('弹簧与样式（纯函数）', () => {
  it('材质弹簧：峰值归一为 1、回摆后静止；硬材质回得更快；stiffness 0 不形变', () => {
    const paper = new Spring(140, 12);
    const control = new Spring(420, 20);
    expect(paper.at(paper.peakSec)).toBeCloseTo(1, 5);
    expect(paper.at(paper.settleSec + 0.01)).toBe(0);
    expect(control.settleSec).toBeLessThan(paper.settleSec);
    expect(Math.min(...Array.from({ length: 60 }, (_, i) => paper.at(i / 60)))).toBeLessThan(0); // 有回摆
    expect(new Spring(0, 0).at(0.1)).toBe(0);
  });

  it('press 只下沉不左右移；tilt 绕接触点旋转；bump 横向晃', () => {
    const rect = { x: 100, y: 200, width: 200, height: 40 };
    const p = elasticStyle('press', 1, 4, { x: 150, y: 200 }, rect, 1);
    expect(p.translate).toBe('0px 4.00px');
    expect(p.transformOrigin).toBe('50.0px 100%');
    const t = elasticStyle('tilt', 1, 0.1, { x: 120, y: 200 }, rect, -1);
    expect(t.rotate).toBe('-0.1000rad');
    expect(t.transformOrigin).toBe('20.0px 0.0px');
    expect(elasticStyle('bump', -1, 2, { x: 0, y: 0 }, rect, 1).translate).toBe('-2.00px 0px');
  });

  it('折角 clip-path 只切掉一个三角', () => {
    expect(foldClipPath(200, 100, 'top-right', 30, 0)).toBe('polygon(0.0px 0.0px, 170.0px 0.0px, 200.0px 30.0px, 200.0px 100.0px, 0.0px 100.0px)');
    // 默认四周放出一圈：卡片自己的外阴影不被裁掉，折线沿 45° 延长到放出的边上
    expect(foldClipPath(200, 100, 'top-right', 30, 10)).toBe('polygon(-10.0px -10.0px, 160.0px -10.0px, 210.0px 40.0px, 210.0px 110.0px, -10.0px 110.0px)');
  });
});

describe('DomElasticReactor（press / tilt / bump）', () => {
  it('composite：按钮被踩下沉后回弹，宠物被弹起；结束零残留', async () => {
    const r = effectRig('composite', 'button');
    const out = await r.play((fx) => fx.press({ strength: 1, rebound: true }));
    expect(out).toEqual({ tier: 'composite', degraded: false, aborted: false });
    const ys = transformsOf(r).map((s) => num(s['translate'], /^0px (-?[\d.]+)px$/));
    expect(Math.max(...ys)).toBeGreaterThan(3); // control 上限 4px
    expect(Math.max(...ys)).toBeLessThanOrEqual(4.001);
    expect(Math.min(...ys)).toBeLessThan(0); // 回弹过头
    expect(r.fc.ctx.locomotion).toBeDefined();
    CLEAN(r);
  });

  it('体重系数缩放力度：小宠物踩得浅', async () => {
    const big = effectRig('composite', 'card-a');
    await big.play((fx) => fx.press({ strength: 1 }));
    const small = effectRig('composite', 'card-a');
    const fxSmall = small.fx;
    Object.defineProperty(fxSmall, 'massFactor', { value: 0.5 });
    await small.play((fx) => fx.press({ strength: 1 }));
    const depth = (r: ReturnType<typeof effectRig>): number => Math.max(...transformsOf(r).map((s) => num(s['translate'], /^0px (-?[\d.]+)px$/)));
    expect(depth(small)).toBeLessThan(depth(big) * 0.6);
  });

  it('tilt / bump 在合成层分别产生旋转与横移', async () => {
    const t = effectRig('composite', 'card-b');
    await t.play((fx) => fx.tilt({ strength: 1, direction: -1 }));
    expect(Math.min(...transformsOf(t).map((s) => num(s['rotate'], /^(-?[\d.]+)rad$/)))).toBeLessThan(-0.05);
    const b = effectRig('composite', 'code');
    await b.play((fx) => fx.bump({ strength: 1 }));
    const xs = transformsOf(b).map((s) => num(s['translate'], /^(-?[\d.]+)px 0px$/));
    expect(Math.max(...xs)).toBeGreaterThan(1);
    expect(Math.max(...xs)).toBeLessThanOrEqual(2.001); // code 只做 ≤ 2px 晃动
  });

  it('tilt 一直拽着（hold）：靠近宠物的那一头挪过去、歪下来，松手弹几下回原位；拽到哪每帧报出来', async () => {
    const r = effectRig('composite', 'button');
    const rect = { x: 980, y: 600, width: 120, height: 40 };
    const mouth = { x: 800, y: 640 };
    let t = 0;
    const at: Array<{ x: number; y: number }> = [];
    const out = await r.play((fx) => fx.tilt({ strength: 1, contact: { x: rect.x, y: 620 }, toward: mouth, hold: () => ((t += 1 / 30) < 2 ? 1 : null), onMove: (p) => void at.push(p) }));
    expect(out.tier).toBe('composite');
    // 拽了两秒，不是拽一下
    expect(at.length).toBeGreaterThan(50);
    const held = at[40];
    expect(held?.x).toBeLessThan(rect.x - 2);
    expect(held?.y).toBeGreaterThan(620);
    // 稳稳拽着，不抖
    expect(Math.abs((at[50]?.x ?? 0) - (held?.x ?? 0))).toBeLessThan(0.1);
    // 轴在远的那一头
    expect(transformsOf(r)[40]?.['transformOrigin']).toBe('120.0px 20.0px');
    const xs = transformsOf(r).map((s) => num(s['translate'], /^(-?[\d.]+)px 0px$/));
    // 松手以后弹过头再弹回来
    expect(Math.max(...xs)).toBeGreaterThan(0.2);
    expect(Math.abs(xs.at(-1) ?? 9)).toBeLessThan(0.5);
    CLEAN(r);
  });

  it('tilt 拽着不放也有个头：最多 6 秒；半路让位就不动原物', async () => {
    const long = effectRig('composite', 'button');
    let n = 0;
    await long.play((fx) => fx.tilt({ hold: () => (n++, 1) }));
    expect(n / 30).toBeGreaterThan(5.8);
    expect(n / 30).toBeLessThan(6.2);
    CLEAN(long);
    const r = effectRig('composite', 'button');
    let k = 0;
    const out = await r.play((fx) => fx.tilt({ hold: () => (++k < 40 ? 1 : null) }), [{ at: 0.5, run: () => r.fw.sandbox.rollbackAll('user-preempt') }]);
    expect(out.tier).toBe('overlay');
    CLEAN(r);
  });

  it('overlay：不签发租约，冲击波纹画在覆盖层', async () => {
    const r = effectRig('overlay', 'button');
    const out = await r.play((fx) => fx.press());
    expect(out.tier).toBe('overlay');
    expect(r.fw.sandbox.leases).toHaveLength(0);
    expect(r.maxInk).toBeGreaterThan(20);
    CLEAN(r);
  });

  it('玻璃不形变：即使允许合成也只画一道流光', async () => {
    const r = effectRig('composite', 'glass');
    const out = await r.play((fx) => fx.bump());
    expect(out.tier).toBe('overlay');
    expect(out.degraded).toBe(true);
    expect(r.fw.sandbox.leases).toHaveLength(0);
    expect(r.maxInk).toBeGreaterThan(20);
  });

  it('pose：没有目标或材质不允许时只做姿态表演', async () => {
    const none = effectRig('proxy', null);
    expect((await none.play((fx) => fx.press())).tier).toBe('pose');
    expect(none.maxInk).toBe(0);
    const ground = effectRig('proxy', 'ground');
    expect((await ground.play((fx) => fx.tilt())).tier).toBe('pose');
    expect(ground.fw.sandbox.leases).toHaveLength(0);
  });

  it('会话被拒（策略收紧）：自动落到覆盖层', async () => {
    const r = effectRig('composite', 'card-a');
    r.fw.sandbox.setPolicy('overlay-only');
    const out = await r.play((fx) => fx.press());
    expect(out.tier).toBe('overlay');
    expect(r.maxInk).toBeGreaterThan(0);
  });

  it('中途让位（用户触碰）：合成效果当帧复原，剩余时间在覆盖层收尾', async () => {
    const r = effectRig('composite', 'card-a');
    const out = await r.play((fx) => fx.tilt({ strength: 1 }), [{ at: 0.1, run: () => r.fw.sandbox.rollbackAll('user-preempt') }]);
    expect(out.tier).toBe('overlay');
    expect(r.fw.sandbox.leases[0]?.revokedWith).toBe('user-preempt');
    expect(r.inkAfter(0.12)).toBeGreaterThan(0);
    CLEAN(r);
  });
});

describe('PaperCornerFolder（fold）', () => {
  it('composite：clip-path 切角并在覆盖层画出纸背；松手后回落、零残留', async () => {
    const r = effectRig('composite', 'card-a');
    const out = await r.play((fx) => fx.fold({ corner: 'top-right', holdSec: 0.5 }));
    expect(out.tier).toBe('composite');
    const clips = transformsOf(r).map((s) => s['clipPath']).filter((c): c is string => typeof c === 'string');
    expect(clips.some((c) => c.startsWith('polygon('))).toBe(true);
    expect(r.fw.sandbox.leases[0]?.kind).toBe('composite');
    expect(r.maxInk).toBeGreaterThan(20);
    CLEAN(r);
  });

  it('翻折大小由 pull 驱动：pull 越大切得越多', async () => {
    const legOf = async (pull: number): Promise<number> => {
      const r = effectRig('composite', 'card-a');
      await r.play((fx) => fx.fold({ pull, holdSec: 0.3 }));
      // 右上角折线与上沿（向外放出 FOLD_BLEED_PX）的交点 x = 宽 − 折边 − bleed
      return Math.max(...transformsOf(r).map((s) => num(s['clipPath'], /polygon\([-\d.]+px [-\d.]+px, ([-\d.]+)px/)).map((x) => 360 - FOLD_BLEED_PX - x).filter(Number.isFinite));
    };
    const small = await legOf(0.3);
    const large = await legOf(1);
    expect(large).toBeGreaterThan(small * 2);
    expect(large).toBeLessThanOrEqual(72.01); // 卡片短边 180 × 40%
  });

  it('overlay：只画纸背，不签发租约；不支持 fold 的材质只做姿态', async () => {
    const r = effectRig('overlay', 'card-a');
    expect((await r.play((fx) => fx.fold({ holdSec: 0.2 }))).tier).toBe('overlay');
    expect(r.fw.sandbox.leases).toHaveLength(0);
    expect(r.maxInk).toBeGreaterThan(20);
    const code = effectRig('composite', 'code');
    expect((await code.play((fx) => fx.fold())).tier).toBe('pose');
  });

  it('深色纸、深色图片上折起来的那一角比纸亮、带一道浅边，看得见；浅色纸照旧略暗一点', async () => {
    /** 折到位以后，纸背正中间、折过去的那个尖附近的边上各是什么颜色 */
    const flap = async (surfaceColor: readonly [number, number, number, number], canClip = true): Promise<{ back: number[]; edge: number[] }> => {
      const r = effectRig('composite', 'card-a', withPlatform(richSnapshot(), entityId('card-a'), { surfaceColor, domCapabilities: { canComposite: true, canClip, canLiftGlyph: true, liftRegion: 'paint' } }));
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const box = r.fw.snapshot.platforms.find((p) => p.id === entityId('card-a'))?.rect;
      if (!c || !box) throw new Error('card-a');
      [c.canvas.width, c.canvas.height] = [1280, 800];
      const f = Math.min(FOLD_MAX_PX, Math.min(box.width, box.height) * FOLD_MAX_RATIO);
      const at = (x: number, y: number): number[] => [...c.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3);
      const seen = { back: [] as number[], edge: [] as number[] };
      const look = (): void => {
        c.fillStyle = `rgb(${surfaceColor.slice(0, 3).join(', ')})`;
        c.fillRect(0, 0, 1280, 800);
        for (const l of r.fc.liveLayers) l.renderForegroundProps?.(c, r.fw.snapshot, r.fw.world.viewport);
        seen.back = at(box.x + box.width - f * 0.7, box.y + f * 0.6);
        seen.edge = at(box.x + box.width - f - 0.5, box.y + f * 0.6);
      };
      await r.play((fx) => fx.fold({ corner: 'top-right', pull: 1, holdSec: 1 }), [{ at: 0.9, run: look }]);
      return seen;
    };
    const light = (c: readonly number[]): number => ((c[0] ?? 0) + (c[1] ?? 0) + (c[2] ?? 0)) / 3;
    for (const paper of [[22, 27, 34, 1], [1, 4, 9, 1], [0, 0, 0, 1], [40, 30, 60, 1]] as const) {
      for (const canClip of [true, false]) {
        const { back, edge } = await flap(paper, canClip);
        expect(light(back) - light(paper), paper.join()).toBeGreaterThan(40);
        expect(light(edge) - light(paper), paper.join()).toBeGreaterThan(40);
      }
    }
    for (const paper of [[255, 255, 255, 1], [247, 201, 72, 1], [228, 87, 46, 1], [250, 244, 230, 1]] as const) {
      expect((await flap(paper)).back, paper.join()).toEqual([paper[0] * 0.9, paper[1] * 0.88, paper[2] * 0.82].map(Math.round));
    }
  });

  it('宿主不能裁剪（canClip=false）时 fold 落到覆盖层', async () => {
    const snap = withPlatform(richSnapshot(), entityId('card-a'), { domCapabilities: { canComposite: true, canClip: false, canLiftGlyph: true, liftRegion: 'paint' } });
    const r = effectRig('composite', 'card-a', snap);
    expect((await r.play((fx) => fx.fold({ holdSec: 0.2 }))).tier).toBe('overlay');
    expect(r.fw.sandbox.leases).toHaveLength(0);
  });
});

describe('PhysicalGlyphToy（pluck）', () => {
  it('proxy：字块颠球后磁吸归位，最后一帧与原位像素对齐才释放隐字', async () => {
    const r = effectRig('proxy', 'heading');
    const out = await r.play((fx) => fx.pluck({ juggles: 2 }));
    expect(out.tier).toBe('proxy');
    const rec = r.fw.sandbox.leases[0];
    expect(rec?.kind).toBe('glyph');
    const poses = rec?.proxyPoses ?? [];
    expect(poses.length).toBeGreaterThan(10);
    const last = poses.at(-1);
    // 默认快照的标题矩形中心
    expect(last?.x).toBeCloseTo(120 + 520 / 2, 6);
    expect(last?.y).toBeCloseTo(120 + 48 / 2, 6);
    expect(last?.rotationRad).toBe(0);
    expect(last?.scale).toBe(1);
    // 颠球时离开过原位：替身躯体的头顶在 y = 720
    expect(Math.max(...poses.map((p) => p.y))).toBeGreaterThan(650);
    expect(rec?.revokedWith).toBe('completed');
    CLEAN(r);
  });

  it('onReturn：送回原位的每一帧把字的位置交出来（舌头跟着推回去），最后一帧在原位、k = 1', async () => {
    const r = effectRig('proxy', 'heading');
    const seen: Array<{ x: number; y: number; k: number }> = [];
    const out = await r.play((fx) => fx.pluck({ juggles: 1, onReturn: (p, k) => seen.push({ ...p, k }) }));
    expect(out.tier).toBe('proxy');
    // 0.6 s 的归位段，一帧不落
    expect(seen.length).toBeGreaterThan(10);
    for (let i = 1; i < seen.length; i++) expect(seen[i]?.k ?? 0).toBeGreaterThanOrEqual(seen[i - 1]?.k ?? 0);
    const last = seen.at(-1);
    expect(last?.k).toBe(1);
    expect(last?.x).toBeCloseTo(120 + 520 / 2, 6);
    expect(last?.y).toBeCloseTo(120 + 48 / 2, 6);
    const poses = r.fw.sandbox.leases[0]?.proxyPoses ?? [];
    expect(poses.at(-1)?.x).toBeCloseTo(last?.x ?? 0, 6);
    CLEAN(r);
  });

  it('onCatch 数着接了几次；restSec：颠够了搁在接字点上端详一会儿，再送回去', async () => {
    const r = effectRig('proxy', 'heading');
    const caught: number[] = [];
    const log: string[] = [];
    const head = { x: 380, y: 300 };
    await r.play((fx) => fx.pluck({ juggles: 3, catchAt: () => head, onCatch: (n) => void caught.push(n), restSec: 1, onRest: () => void log.push('rest'), onReturn: () => { if (log.at(-1) !== 'back') log.push('back'); } }));
    expect(caught).toEqual([1, 2, 3]);
    expect(log).toEqual(['rest', 'back']);
    const poses = r.fw.sandbox.leases[0]?.proxyPoses ?? [];
    const still = poses.filter((p) => Math.abs(p.x - head.x) < 3 && Math.abs(p.y - (head.y - 24)) < 0.01);
    expect(still.length / 30).toBeGreaterThan(0.8);
    CLEAN(r);
  });

  it('toss：抛得低，字不蹿到老高，转得也少；接几次、停多久照旧', async () => {
    const head = { x: 380, y: 400 };
    const play = async (toss?: number): Promise<{ up: number; turn: number; n: number }> => {
      const r = effectRig('proxy', 'heading');
      let n = 0;
      let sent = false;
      const seen: Array<{ y: number; rot: number }> = [];
      await r.play((fx) => fx.pluck({ juggles: 3, toss, pullSec: 0.3, catchAt: () => head, onCatch: () => (n += 1), onReturn: () => (sent = true) }));
      // 归位那一段本来就要飞回标题那么高，不算
      const poses = r.fw.sandbox.leases[0]?.proxyPoses ?? [];
      expect(sent).toBe(true);
      const from = poses.findIndex((p) => p.y > head.y - 40);
      const air = poses.slice(from, poses.length - Math.round(0.65 * 30));
      for (const p of air) seen.push({ y: p.y, rot: p.rotationRad });
      CLEAN(r);
      return { up: head.y - 24 - Math.min(...seen.map((p) => p.y)), turn: Math.max(...seen.map((p) => Math.abs(p.rot))), n };
    };
    const [full, low] = [await play(), await play(0.5)];
    expect(low.n).toBe(full.n);
    expect(low.up).toBeGreaterThan(full.up * 0.35);
    expect(low.up).toBeLessThan(full.up * 0.65);
    expect(low.turn).toBeLessThan(full.turn * 0.8);
  });

  it('composite：退为标题被顶得晃一晃；overlay：迸出星点；code 不可抠', async () => {
    const c = effectRig('composite', 'heading');
    expect((await c.play((fx) => fx.pluck())).tier).toBe('composite');
    expect(c.fw.sandbox.leases.every((l) => l.kind === 'composite')).toBe(true);
    const o = effectRig('overlay', 'heading');
    expect((await o.play((fx) => fx.pluck())).tier).toBe('overlay');
    expect(o.maxInk).toBeGreaterThan(20);
    const code = effectRig('proxy', 'code');
    expect((await code.play((fx) => fx.pluck())).tier).toBe('pose');
  });

  it('复制或触碰让字块当帧消失，不再绘制', async () => {
    const r = effectRig('proxy', 'heading');
    const out = await r.play((fx) => fx.pluck({ juggles: 4 }), [{ at: 0.3, run: () => r.fw.sandbox.rollbackAll('user-preempt') }]);
    expect(out.tier).toBe('overlay');
    const n = r.fw.sandbox.leases[0]?.proxyPoses.length ?? 0;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(14);
    CLEAN(r);
  });
});

describe('RegionLiftActor（lift）', () => {
  it('proxy：徽章被叼起、晃一晃再放回原位', async () => {
    const r = effectRig('proxy', 'badge');
    const out = await r.play((fx) => fx.lift({ carrySec: 0.6 }));
    expect(out.tier).toBe('proxy');
    const poses = r.fw.sandbox.leases[0]?.proxyPoses ?? [];
    const home = { x: 1040 + 24, y: 140 + 24 };
    expect(Math.max(...poses.map((p) => Math.hypot(p.x - home.x, p.y - home.y)))).toBeGreaterThan(100);
    expect(Math.max(...poses.map((p) => Math.abs(p.rotationRad)))).toBeGreaterThan(0.05);
    const last = poses.at(-1);
    expect(last?.x).toBeCloseTo(home.x, 6);
    expect(last?.y).toBeCloseTo(home.y, 6);
    CLEAN(r);
  });

  it("hold: 'at'（叼在嘴里）：站着不动时东西也一动不动，不自己在嘴边翘来翘去", async () => {
    const r = effectRig('proxy', 'badge');
    const mouth = { x: 500, y: 500 };
    await r.play((fx) => fx.lift({ carrySec: 2, hold: 'at', anchor: () => mouth }));
    const poses = r.fw.sandbox.leases[0]?.proxyPoses ?? [];
    // 叼起 0.4 s 之后、放下 0.55 s 之前
    const held = poses.slice(Math.round(0.8 * 30), Math.round(2.2 * 30));
    expect(held.length).toBeGreaterThan(30);
    for (const p of held) {
      expect(Math.hypot(p.x - mouth.x, p.y - mouth.y)).toBeLessThan(0.2);
      expect(Math.abs(p.rotationRad)).toBeLessThan(0.01);
    }
    CLEAN(r);
  });

  it('putWhen：宠物说放才放（走回原物旁边了），carrySec 只是最多叼多久；放下照样回到原位', async () => {
    const r = effectRig('proxy', 'badge');
    let asked = 0;
    const out = await r.play((fx) => fx.lift({ carrySec: 4, putWhen: () => ++asked > 30 }));
    expect(out.tier).toBe('proxy');
    const poses = r.fw.sandbox.leases[0]?.proxyPoses ?? [];
    // 叼起 0.4 s + 叼着约 0.5 s + 放下 0.55 s，远不到叼满 4 s
    expect(poses.length).toBeLessThan(60 * 2);
    const home = { x: 1040 + 24, y: 140 + 24 };
    expect(poses.at(-1)?.x).toBeCloseTo(home.x, 6);
    expect(poses.at(-1)?.y).toBeCloseTo(home.y, 6);
    CLEAN(r);
  });

  it('叼着逛一大圈：最多九秒，不走到一半就自己放回去', async () => {
    const r = effectRig('proxy', 'badge');
    let k = 0;
    await r.play((fx) => fx.lift({ carrySec: 9, putWhen: () => ++k > 30 * 8 }));
    const poses = r.fw.sandbox.leases[0]?.proxyPoses ?? [];
    expect(poses.length / 30).toBeGreaterThan(8.5);
    CLEAN(r);
  });

  it('大图不可叼（media lift < 4% 视口）；composite 退为倾斜，overlay 画轮廓光圈', async () => {
    const c = effectRig('composite', 'badge');
    expect((await c.play((fx) => fx.lift())).tier).toBe('composite');
    expect(transformsOf(c).some((s) => typeof s['rotate'] === 'string')).toBe(true);
    const o = effectRig('overlay', 'badge');
    expect((await o.play((fx) => fx.lift())).tier).toBe('overlay');
    expect(o.maxInk).toBeGreaterThan(20);
    expect(pickTarget(['lift'], richSnapshot(), { ...c.fc.ctx.locomotion.getState() }).targetId).not.toBeNull();
  });
});

describe('LensMagnifier（lens）', () => {
  it('composite 档也只画在覆盖层：不裁真实元素（圆形 clip-path 会让镜片外的内容整块消失）', async () => {
    const r = effectRig('composite', 'code');
    const out = await r.play((fx) => fx.magnify({ durationSec: 1 }));
    expect(out.tier).toBe('overlay');
    expect(r.fw.sandbox.leases).toHaveLength(0);
    expect(transformsOf(r)).toEqual([]);
    expect(r.maxInk).toBeGreaterThan(20);
    CLEAN(r);
  });

  it('读得了整块的目标：镜片里画它放大的复绘（原物不动、不留合成变换），演完交还', async () => {
    const r = effectRig('proxy', 'badge');
    const out = await r.play((fx) => fx.magnify({ durationSec: 1 }));
    expect(out.tier).toBe('proxy');
    expect(r.fw.sandbox.leases.map((l) => l.kind)).toEqual(['region']);
    const rec = r.fw.sandbox.leases[0];
    expect(rec?.lease.active).toBe(false);
    expect(rec?.proxyPoses.length).toBeGreaterThan(5);
    expect(rec?.proxyPoses.every((p) => p.scale === MAGNIFY)).toBe(true);
    expect(transformsOf(r)).toEqual([]);
    CLEAN(r);
    // 策略不许整块代理（合成档）：只有镜框
    const c = effectRig('composite', 'badge');
    expect((await c.play((fx) => fx.magnify({ durationSec: 0.8 }))).tier).toBe('overlay');
    expect(c.fw.sandbox.leases).toHaveLength(0);
  });

  it('onMove 报镜柄离手还差多少：镜子就在手边时是 0（不用丝带去够），伸远了才差一截', async () => {
    const r = effectRig('overlay', 'code');
    const rect = r.fc.ctx.world.getSnapshot().platforms.find((p) => p.id === r.fc.ctx.targetPlatformId)?.rect;
    if (!rect) throw new Error('target');
    const hand = { x: rect.x + 60, y: rect.y - 30 };
    const short: number[] = [];
    await r.play((fx) => fx.magnify({ durationSec: 2, fromHand: true, holder: () => hand, path: (u) => ({ x: (60 + 300 * Math.sin(Math.PI * u)) / rect.width, y: 0.5 }), onMove: (_grip, _alpha, gap) => void short.push(gap) }));
    expect(short[0]).toBe(0);
    expect(short.at(-1)).toBeLessThan(1);
    expect(Math.max(...short)).toBeGreaterThan(100);
    CLEAN(r);
  });

  it('整块搬不动、只有原物不动才肯给的块（带复制按钮的代码块）：照样要得到，镜片里是放大的', async () => {
    const r = effectRig('proxy', 'badge');
    const { domSandbox } = r.fc.ctx.world;
    const open = domSandbox.openSession.bind(domSandbox);
    Object.assign(domSandbox, {
      openSession: (o: Parameters<typeof open>[0]): ReturnType<typeof open> => {
        const got = open(o);
        if (!got.ok) return got;
        const { session: s } = got;
        return { ok: true, session: { ...s, canLease: (id, kind) => kind !== 'region' && s.canLease(id, kind), liftRegion: (id, opts) => (opts.keepOrigin === true ? s.liftRegion(id, opts) : null) } };
      },
    });
    expect((await r.play((fx) => fx.magnify({ durationSec: 1 }))).tier).toBe('proxy');
    expect(r.fw.sandbox.leases[0]?.proxyPoses.every((p) => p.scale === MAGNIFY)).toBe(true);
    CLEAN(r);
  });

  it('until：说一声就提前收回手里，不等到点', async () => {
    const r = effectRig('proxy', 'badge');
    const hand = { x: 900, y: 500 };
    const seen: Array<{ readonly x: number; readonly alpha: number }> = [];
    let asked = 0;
    await r.play((fx) => fx.magnify({ durationSec: 6, fromHand: true, holder: () => hand, onMove: (at, alpha) => void seen.push({ x: at.x, alpha }), until: () => ++asked > 30 }));
    expect(seen.length).toBeLessThan(30 * 2);
    expect(seen.at(-1)?.alpha).toBeLessThan(0.5);
    expect(Math.abs((seen.at(-1)?.x ?? 0) - hand.x)).toBeLessThan(60);
    CLEAN(r);
  });

  it('照到一半那份放大的字被收走了：镜子当场收回，不拿着空镜框接着扫；照实说没演成那一档', async () => {
    const r = effectRig('proxy', 'badge');
    const at: number[] = [];
    let t = 0;
    const out = await r.play((fx) => fx.magnify({ durationSec: 6, onMove: () => void at.push((t += 1 / 30)) }), [{ at: 1, run: () => r.fw.sandbox.rollbackAll('user-preempt') }]);
    expect(at.length / 30).toBeLessThan(1.6);
    expect(out).toMatchObject({ tier: 'overlay', degraded: true });
    CLEAN(r);
  });

  it('量不出字行的一大块（几屏高）：在露出来的那一截里扫，不扫到窗口外面去', async () => {
    const tall = platform('tall', { x: 200, y: -4000, width: 700, height: 4600 }, { semantic: 'code', material: 'code' });
    const r = effectRig('overlay', 'tall', createSnapshot({ platforms: [...createSnapshot().platforms, tall] }));
    const ys: number[] = [];
    await r.play((fx) => fx.magnify({ durationSec: 1, holder: () => ({ x: 600, y: 700 }), radiusPx: 40, onMove: (g) => void ys.push(g.y) }));
    expect(Math.min(...ys)).toBeGreaterThan(200);
    expect(Math.max(...ys)).toBeLessThan(800);
    CLEAN(r);
  });

  it('行比框宽：缺省在框里来回扫，不停在框边上', async () => {
    const wide = platform('wide', { x: 200, y: 300, width: 400, height: 120 }, { semantic: 'code', material: 'code' });
    const r = effectRig('overlay', 'wide', createSnapshot({ platforms: [...createSnapshot().platforms, wide] }));
    Object.assign(r.fw.world.domSandbox, { textLines: () => [{ x: 220, y: 330, width: 1600, height: 24 }] });
    const xs: number[] = [];
    await r.play((fx) => fx.magnify({ durationSec: 2, holder: () => ({ x: 900, y: 354 }), radiusPx: 40, onMove: (g) => void xs.push(g.x - 40 * LENS_GRIP) }));
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(100);
    CLEAN(r);
  });

  it('开演以后没人等的那一份出了错：不成为宿主页面上没人接的 promise；等着的照样收得到', async () => {
    const r = effectRig('proxy', 'badge');
    Object.assign(r.fw.world.domSandbox, { openSession: () => { throw new Error('boom'); } });
    const loose: unknown[] = [];
    const on = (e: PromiseRejectionEvent): void => {
      e.preventDefault();
      loose.push(e.reason);
    };
    window.addEventListener('unhandledrejection', on);
    void r.fx.lift();
    void r.fx.magnify();
    await expect(r.fx.lift()).rejects.toThrow('boom');
    await new Promise((done) => setTimeout(done, 50));
    window.removeEventListener('unhandledrejection', on);
    expect(loose).toEqual([]);
  });

  it('overlay：只画镜框；玻璃不可放大', async () => {
    const r = effectRig('overlay', 'code');
    expect((await r.play((fx) => fx.magnify({ durationSec: 0.8 }))).tier).toBe('overlay');
    expect(r.fw.sandbox.leases).toHaveLength(0);
    expect(r.maxInk).toBeGreaterThan(20);
    const g = effectRig('composite', 'glass');
    expect((await g.play((fx) => fx.magnify())).tier).toBe('pose');
  });
});

describe('镜片多大（lensRadius）', () => {
  it('跟着目标走，但不比拿镜子的宠物大：对着一整张卡片也不把它自己盖住', () => {
    expect(lensRadius({ x: 0, y: 0, width: 300, height: 80 })).toBe(36);
    expect(lensRadius({ x: 0, y: 0, width: 900, height: 700 })).toBeLessThanOrEqual(48);
    // 只有一行字的：小了只装得下一个字，照不出什么
    expect(lensRadius({ x: 0, y: 0, width: 300, height: 10 })).toBe(30);
  });
});

describe('镜柄有人拿着（lens holder / onMove）', () => {
  it('镜柄朝着拿它的手，每帧报末端在哪儿、镜子多实：淡入淡出时是半实的', async () => {
    const r = effectRig('overlay', 'code');
    const hand = { x: 5000, y: 300 };
    const seen: Array<{ readonly at: { readonly x: number; readonly y: number }; readonly alpha: number }> = [];
    await r.play((fx) => fx.magnify({ durationSec: 1.2, radiusPx: 30, path: () => ({ x: 0.5, y: 0.5 }), holder: () => hand, onMove: (at, alpha) => void seen.push({ at, alpha }) }));
    const rect = r.fw.world.getSnapshot().platforms.find((p) => p.id === entityId('code'))?.rect;
    if (!rect) throw new Error('no target');
    const mid = seen[Math.floor(seen.length / 2)];
    expect(mid?.alpha).toBe(1);
    expect(mid?.at.x).toBeCloseTo(rect.x + rect.width / 2 + 30 * LENS_GRIP, 0);
    expect(seen[0]?.alpha).toBeLessThan(0.5);
    expect(seen.at(-1)?.alpha).toBeLessThan(0.5);
    CLEAN(r);
  });
});

describe('镜子从手里长出来（lens fromHand）', () => {
  it('一开始就在手边、小小的，伸到该看的地方才是整只；末了收回手里', async () => {
    const r = effectRig('overlay', 'code');
    const hand = { x: 620, y: 700 };
    const seen: Array<{ readonly at: { readonly x: number; readonly y: number }; readonly alpha: number }> = [];
    await r.play((fx) => fx.magnify({ durationSec: 2, radiusPx: 30, fromHand: true, path: () => ({ x: 0.5, y: 0.5 }), holder: () => hand, onMove: (at, alpha) => void seen.push({ at, alpha }) }));
    const off = (i: number): number => Math.hypot((seen.at(i)?.at.x ?? 0) - hand.x, (seen.at(i)?.at.y ?? 0) - hand.y);
    const far = off(Math.floor(seen.length / 2));
    expect(far).toBeGreaterThan(200);
    expect(off(0)).toBeLessThan(far * 0.3);
    expect(off(-1)).toBeLessThan(far * 0.3);
    CLEAN(r);
  });
});

describe('PlatformDecalProjector（mark）', () => {
  it('任何等级都只画覆盖层：印记交给驻留池，贴合平台', async () => {
    for (const tier of ['proxy', 'composite', 'overlay'] as const) {
      for (const kind of ['highlight', 'stamp', 'footprint', 'shed', 'ink', 'scuff', 'shine'] as const) {
        const r = effectRig(tier, 'card-a');
        const out = await r.play((fx) => fx.mark({ kind, drawSec: 0.2 }));
        expect(out.tier, kind).toBe('overlay');
        expect(r.fw.sandbox.leases, kind).toHaveLength(0);
        expect(r.fc.decals.length, kind).toBe(1);
        expect(r.maxInk, kind).toBeGreaterThan(kind === 'shine' ? 3 : 8);
      }
    }
  });

  it('反光给了半径就只亮那一小截：卡片再宽也不横穿到标题上', () => {
    const xs: number[] = [];
    const at = (x: number): void => void xs.push(x);
    const none = (): void => undefined;
    const ctx = { save: none, restore: none, beginPath: none, stroke: none, moveTo: at, lineTo: at } as unknown as CanvasRenderingContext2D;
    const card = { x: 0, y: 0, width: 300, height: 100 };
    drawDecal(ctx, 'shine', card, { x: 286, y: 14 }, 1, 1, '#fff', 1, undefined, 10);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(275);
    expect(Math.max(...xs)).toBeLessThanOrEqual(297);
  });

  it('荧光笔划到哪儿和 strokeAt 是同一条：拿笔的宠物照着走，笔尖不离开颜色', () => {
    const line = { x: 20, y: 40, width: 200, height: 24 };
    for (const u of [0.2, 0.5, 0.8]) {
      const c = document.createElement('canvas');
      c.width = 260;
      c.height = 100;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      drawDecal(ctx, 'highlight', { x: 0, y: 0, width: 260, height: 100 }, { x: 0, y: 0 }, u, 1, '#000', 1, [line]);
      const row = ctx.getImageData(0, 52, 260, 1).data;
      let end = 0;
      for (let x = 0; x < 260; x++) if ((row[x * 4 + 3] ?? 0) > 60) end = x;
      expect(Math.abs(end - (line.x + line.width * strokeAt(u))), String(u)).toBeLessThan(8);
    }
  });

  it('上沿歪着的卡片：印记的位置从外框算起，不从宠物脚下的高低算起', async () => {
    const base = createSnapshot();
    const card = base.platforms.find((p) => p.id === entityId('card-a'));
    if (!card) throw new Error('card-a');
    const { rect } = card;
    const foot = { ...card, rect: { ...rect, y: rect.y + 24, height: rect.height - 24 } };
    const ledges = [{ ...card, topLine: { x0: rect.x, y0: rect.y, x1: rect.x + rect.width, y1: rect.y + 30 } }];
    const fw = createFakeWorld({ snapshot: { ...base, platforms: base.platforms.map((p) => (p === card ? foot : p)), ledges } });
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: card.id, origin: 'user' });
    void createSkillEffects(fc.ctx).mark({ kind: 'highlight', drawSec: 0.1, color: '#000', lines: [{ x: rect.x + 10, y: rect.y + 50, width: 200, height: 20 }] });
    await new Promise((r) => setTimeout(r, 20));
    const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 800 }).getContext('2d', { willReadFrequently: true });
    if (!c) throw new Error('no 2d context');
    fc.decals[0]?.render(c, rect, 1, 1);
    const inked = (y: number): boolean => (c.getImageData(rect.x + 100, y, 1, 1).data[3] ?? 0) > 60;
    expect([inked(rect.y + 45), inked(rect.y + 64), inked(rect.y + 88)]).toEqual([false, true, false]);
  });

  it('until：笔抬起来了线就停在那儿，不自己接着往下划', async () => {
    const fw = createFakeWorld({ snapshot: createSnapshot() });
    const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: entityId('card-a'), origin: 'auto' });
    const r = fw.snapshot.platforms.find((p) => p.id === entityId('card-a'))?.rect;
    if (!r) throw new Error('card-a');
    let up = false;
    const st = { done: false };
    const drawn = createSkillEffects(fc.ctx).mark({ kind: 'highlight', drawSec: 2, color: '#000', lines: [{ x: r.x + 10, y: r.y + 10, width: 300, height: 24 }], until: () => up }).finally(() => {
      st.done = true;
    });
    const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 800 }).getContext('2d', { willReadFrequently: true });
    if (!c) throw new Error('no 2d context');
    /** 这么久以后线划到哪儿 */
    const end = (ageSec: number): number => {
      c.clearRect(0, 0, 1280, 800);
      fc.decals[0]?.render(c, r, ageSec, 1);
      const row = c.getImageData(0, r.y + 22, 1280, 1).data;
      let x = 1279;
      while (x > 0 && (row[x * 4 + 3] ?? 0) < 60) x--;
      return x - r.x - 10;
    };
    let t = 0;
    for (; t < 1; t += 1 / 30) {
      await fc.pump(1 / 30);
      end(t);
    }
    up = true;
    const there = end(t);
    expect(there).toBeGreaterThan(80);
    expect(there).toBeLessThan(230);
    for (let k = 0; k < 6; k++) await fc.pump(1 / 30);
    expect(st.done).toBe(true); // 手也不用等到点
    expect(end(t + 5)).toBeCloseTo(there, 0);
    await drawn;
  });

  it('荧光笔的墨看底色挑：黄底、橙底上换成橙红的薄薄一层，看得出划过、字还是深的；别的底色照旧用给的那支黄', async () => {
    const YELLOW = [255, 225, 74, 0.46] as const;
    const line = { x: 20, y: 20, width: 200, height: 24 };
    /** 在这个底色上划一道：底色变成什么、压着的黑字变成什么 */
    const on = async (surface: readonly [number, number, number], kind: 'highlight' | 'stamp' = 'highlight'): Promise<{ band: number[]; letter: number[]; color: string }> => {
      const card = platform('card', { x: 0, y: 0, width: 260, height: 60 }, { surfaceColor: [...surface, 255] });
      const fw = createFakeWorld({ snapshot: createSnapshot({ platforms: [...createSnapshot().platforms, card] }) });
      const fc = createFakeSkillContext(fw, { allowedTier: 'overlay', targetPlatformId: card.id, origin: 'user' });
      const drawn = createSkillEffects(fc.ctx).mark({ kind, drawSec: 0.1, color: `rgba(${YELLOW.join(', ')})`, lines: [line] });
      for (let i = 0; i < 6; i++) await fc.pump(1 / 30);
      await drawn;
      const ctx = Object.assign(document.createElement('canvas'), { width: 260, height: 60 }).getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('no 2d context');
      ctx.fillStyle = `rgb(${surface.join(', ')})`;
      ctx.fillRect(0, 0, 260, 60);
      ctx.fillStyle = 'rgb(20, 20, 20)';
      ctx.fillRect(100, 20, 10, 24);
      let color = '';
      const spy = new Proxy(ctx, {
        get: (c, k) => {
          const v = Reflect.get(c, k) as unknown;
          return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(c) : v;
        },
        set: (c, k, v) => {
          if (k === 'fillStyle') color = String(v);
          return Reflect.set(c, k, v);
        },
      });
      fc.decals[0]?.render(spy, card.rect, 1, 1);
      return { band: [...ctx.getImageData(60, 36, 1, 1).data].slice(0, 3), letter: [...ctx.getImageData(105, 36, 1, 1).data].slice(0, 3), color };
    };
    const apart = (a: readonly number[], b: readonly number[]): number => Math.hypot(...a.map((v, i) => v - (b[i] ?? 0)));
    for (const yellow of [[255, 225, 74], [255, 214, 64], [255, 165, 60], [255, 138, 0], [218, 165, 32]] as const) {
      const got = await on(yellow);
      expect(apart(got.band, yellow), String(yellow)).toBeGreaterThan(28);
      // 字：黄墨会刷成 (128, 114, 45)
      expect(apart(got.letter, [20, 20, 20]), String(yellow)).toBeLessThan(60);
      expect(got.letter[1], String(yellow)).toBeLessThanOrEqual(20);
    }
    for (const other of [[255, 255, 255], [251, 248, 240], [255, 249, 196], [255, 228, 225], [255, 218, 185], [24, 26, 32], [139, 90, 43], [0, 180, 80], [230, 60, 40]] as const) expect((await on(other)).color, String(other)).toBe(`rgba(${YELLOW.join(', ')})`);
    expect((await on([255, 225, 74], 'stamp')).color).toBe(`rgba(${YELLOW.join(', ')})`);
  });

  it('荧光笔给了文字行就只盖住字：每道贴着一行，短的末行不刷到元素右边', () => {
    // 只记路径：每次 beginPath 开一道新笔画
    const strokes: Array<Array<readonly [number, number]>> = [];
    const pen = (x: number, y: number): void => {
      strokes.at(-1)?.push([x, y]);
    };
    const ctx = new Proxy({}, {
      get: (_t, k) => (k === 'beginPath' ? () => strokes.push([]) : k === 'moveTo' || k === 'lineTo' ? pen : () => undefined),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    const box = { x: 100, y: 200, width: 600, height: 64 };
    drawDecal(ctx, 'highlight', box, { x: 0, y: 0 }, 1, 1, '#ffe14a', 3, [
      { x: 0, y: 4, width: 600, height: 26 },
      { x: 0, y: 34, width: 180, height: 26 },
    ]);
    expect(strokes).toHaveLength(2);
    const [first, last] = strokes.map((s) => ({ x1: Math.max(...s.map(([x]) => x)), y0: Math.min(...s.map(([, y]) => y)), y1: Math.max(...s.map(([, y]) => y)) }));
    expect(first?.x1).toBeGreaterThan(690);
    expect(last?.x1).toBeLessThanOrEqual(100 + 180 + 8);
    // 竖向落在各自那一行里
    expect(first?.y0).toBeGreaterThanOrEqual(200 + 4);
    expect(first?.y1).toBeLessThanOrEqual(200 + 30 + 2);
    expect(last?.y0).toBeGreaterThanOrEqual(200 + 34);
  });

  it('缺省印记取材质表；地面也能留脚印；没有目标只做姿态', async () => {
    // 给了文字行、可哪一行都不在目标框里（滚到滚动区外面去了）：不划，不拿均分的几道横穿整块字
    const off = effectRig('overlay', 'button');
    expect((await off.play((fx) => fx.mark({ kind: 'highlight', drawSec: 0.1, lines: [{ x: -900, y: -900, width: 100, height: 20 }] }))).tier).toBe('pose');
    const r = effectRig('overlay', 'button');
    await r.play((fx) => fx.mark({ drawSec: 0.1 }));
    expect(r.maxInk).toBeGreaterThan(0);
    const g = effectRig('overlay', 'ground');
    expect((await g.play((fx) => fx.mark({ kind: 'footprint', drawSec: 0.1 }))).tier).toBe('overlay');
    const none = effectRig('overlay', null);
    expect((await none.play((fx) => fx.mark())).tier).toBe('pose');
  });
});

describe('pickTarget：锚定平台规则（5.7 规则 4）', () => {
  it('宠物站在卡片上时，fold / lift 不选这张卡；press 显式允许时可以', () => {
    const snap = richSnapshot();
    const loco = effectRig('overlay', null).fc.ctx.locomotion;
    loco.navigateToPlatform(entityId('card-a'));
    const state = loco.getState();
    const near = (p: { id: string }): number => (p.id === entityId('card-a') ? 1 : 0.1);
    expect(pickTarget(['fold'], snap, state, { prefer: near }).targetId).not.toBe(entityId('card-a'));
    expect(pickTarget(['press'], snap, state, { prefer: near, allowAnchored: true }).targetId).toBe(entityId('card-a'));
    expect(pickTarget(['pluck'], snap, state).targetId).toBe(entityId('heading'));
    // 等在窗口外面老远（离哪儿都超过一个窗口宽）时也挑得出来：访客点名要它演，不能说“没有合适的地方”
    expect(pickTarget(['pluck'], snap, { ...state, x: -2 * snap.viewport.width, offscreenDurationSec: 3 }).targetId).toBe(entityId('heading'));
    // 正承受效果的平台不被选为目标
    const busy = withPlatform(snap, entityId('heading'), { effectOffset: { dx: 0, dy: 2, rotRad: 0 } });
    expect(pickTarget(['pluck'], busy, state).targetId).not.toBe(entityId('heading'));
  });
});

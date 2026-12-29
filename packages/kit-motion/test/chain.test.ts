import type { PhysicsChainSpec } from '@pawge/contracts';
import { seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createVerletChain, reservePerch } from '../src/index.js';

const spec: PhysicsChainSpec = { segments: 6, segmentLengthPx: 8, restAngleRad: 0.15, stiffness: 0.08, damping: 0.96, gravityScale: 0.4, maxBendRad: 0.9 };
const calm = { stiffness: 1, amplitude: 1 };

function segLengths(nodes: ReadonlyArray<{ x: number; y: number }>): number[] {
  const out: number[] = [];
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1];
    const b = nodes[i];
    if (a && b) out.push(Math.hypot(b.x - a.x, b.y - a.y));
  }
  return out;
}

describe('VerletChain：只旋转不拉伸', () => {
  it('剧烈随机甩动 20 秒，每节长度恒等、相邻弯折不超限、数值有限', () => {
    const rnd = seededRandom(5);
    const chain = createVerletChain(spec);
    chain.reset({ x: 0, y: 0, angleRad: Math.PI });
    let x = 0;
    let y = 0;
    for (let i = 0; i < 60 * 20; i++) {
      x += (rnd() - 0.5) * 80;
      y += (rnd() - 0.5) * 80;
      chain.step(1 / 60, { x, y, angleRad: Math.PI + (rnd() - 0.5) }, { stiffness: 0.5 + rnd(), amplitude: 0.5 + rnd() });
      if (i % 7 === 0) chain.impulse((rnd() - 0.5) * 900, (rnd() - 0.5) * 900);
      for (const len of segLengths(chain.nodes)) expect(Math.abs(len - 8)).toBeLessThan(1e-6);
      const angs = chain.angles;
      for (let k = 1; k < angs.length; k++) {
        let d = (angs[k] ?? 0) - (angs[k - 1] ?? 0);
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        expect(Math.abs(d)).toBeLessThanOrEqual(0.9 + 1e-6);
      }
      for (const n of chain.nodes) expect(Number.isFinite(n.x) && Number.isFinite(n.y)).toBe(true);
    }
    expect(chain.nodes.length).toBe(7);
    expect(chain.angles.length).toBe(6);
  });

  it('根节点在 30 / 60 / 144 fps 下做同样的运动，链尖轨迹一致', () => {
    const tip = (fps: number): Array<{ x: number; y: number }> => {
      const c = createVerletChain(spec);
      c.reset({ x: 0, y: 0, angleRad: Math.PI });
      const out: Array<{ x: number; y: number }> = [];
      for (let i = 1; i <= fps * 3; i++) {
        const t = i / fps;
        c.step(1 / fps, { x: Math.sin(t * 4) * 60, y: 0, angleRad: Math.PI }, calm);
        if (Number.isInteger((i * 6) / fps)) {
          const n = c.nodes[c.nodes.length - 1];
          if (n) out.push({ x: n.x, y: n.y });
        }
      }
      return out;
    };
    const base = tip(60);
    for (const fps of [30, 144]) {
      const other = tip(fps);
      base.forEach((p, i) => {
        const q = other[i];
        expect(q).toBeDefined();
        // 根节点只在帧时刻被采样、帧间线性插值，低帧率看到的正弦更“折线”，因此允许 1.5px（链长 48px）的采样误差
        if (q) expect(Math.hypot(p.x - q.x, p.y - q.y), `${String(fps)}fps #${String(i)}`).toBeLessThan(1.5);
      });
    }
  });

  it('情绪耦合：amplitude 高时根节点急停后的甩尾幅度更大，刚度高时回正更快', () => {
    const swing = (mood: { stiffness: number; amplitude: number }): { peak: number; settle: number } => {
      const c = createVerletChain(spec);
      c.reset({ x: 0, y: 0, angleRad: Math.PI });
      for (let i = 0; i < 30; i++) c.step(1 / 60, { x: -i * 8, y: 0, angleRad: Math.PI }, mood);
      const stopX = -29 * 8;
      let peak = 0;
      let settle = 0;
      for (let i = 0; i < 240; i++) {
        c.step(1 / 60, { x: stopX, y: 0, angleRad: Math.PI }, mood);
        const tipNode = c.nodes[c.nodes.length - 1];
        const dev = Math.abs((tipNode?.x ?? 0) - stopX + 45);
        peak = Math.max(peak, dev);
        if (dev > 3) settle = i;
      }
      return { peak, settle };
    };
    const happy = swing({ stiffness: 1.25, amplitude: 1.3 });
    const tired = swing({ stiffness: 0.72, amplitude: 0.65 });
    expect(happy.peak).toBeGreaterThan(tired.peak);
    const stiff = swing({ stiffness: 1.25, amplitude: 1 });
    const soft = swing({ stiffness: 0.72, amplitude: 1 });
    expect(stiff.settle).toBeLessThanOrEqual(soft.settle);
  });
});

describe('reservePerch：多宠预约错位栖息点', () => {
  it('期望点被占时向两侧找最近的空位；整段挤不下时退回期望点', () => {
    expect(reservePerch(500, 300, 800, [], 72)).toBe(500);
    const x = reservePerch(500, 300, 800, [500, 560], 72);
    expect(Math.min(Math.abs(x - 500), Math.abs(x - 560))).toBeGreaterThanOrEqual(71.5);
    expect(Math.abs(x - 500)).toBeLessThan(90);
    expect(reservePerch(320, 300, 340, [320], 72)).toBe(320);
  });
});

describe('VerletChain：镜像', () => {
  it('mirror = -1 时静止弯曲角反向：同一根链朝左时与朝右时左右对称', () => {
    const right = createVerletChain(spec);
    const left = createVerletChain(spec);
    right.reset({ x: 0, y: 0, angleRad: Math.PI / 2 });
    left.reset({ x: 0, y: 0, angleRad: Math.PI / 2, mirror: -1 });
    for (let i = 0; i < 240; i++) {
      right.step(1 / 60, { x: 0, y: 0, angleRad: Math.PI / 2 }, calm);
      left.step(1 / 60, { x: 0, y: 0, angleRad: Math.PI / 2, mirror: -1 }, calm);
    }
    const tipR = right.nodes.at(-1);
    const tipL = left.nodes.at(-1);
    expect(tipR && tipL).toBeTruthy();
    if (!tipR || !tipL) return;
    expect(Math.abs(tipR.x)).toBeGreaterThan(1);
    expect(tipL.x).toBeCloseTo(-tipR.x, 3);
    expect(tipL.y).toBeCloseTo(tipR.y, 3);
  });
});

describe('VerletChain：布料飘动', () => {
  it('静止根部下仍按 wave 飘动，节长恒等；不设 wave 时静止不动', () => {
    const still = createVerletChain(spec);
    const wavy = createVerletChain({ ...spec, wave: { ampRad: 0.15, freqHz: 1, phasePerSeg: 0.8 } });
    const root = { x: 0, y: 0, angleRad: Math.PI / 2 };
    for (const c of [still, wavy]) c.reset(root);
    const tipX = (c: typeof still): number => c.nodes[c.nodes.length - 1]?.x ?? 0;
    const seen = { still: [] as number[], wavy: [] as number[] };
    for (let i = 0; i < 60 * 6; i++) {
      still.step(1 / 60, root, calm);
      wavy.step(1 / 60, root, calm);
      if (i > 60 * 3) {
        seen.still.push(tipX(still));
        seen.wavy.push(tipX(wavy));
      }
      for (const len of segLengths(wavy.nodes)) expect(Math.abs(len - 8)).toBeLessThan(1e-6);
    }
    const spread = (a: number[]): number => Math.max(...a) - Math.min(...a);
    expect(spread(seen.still)).toBeLessThan(0.05);
    expect(spread(seen.wavy)).toBeGreaterThan(2);
  });
});

describe('VerletChain：换了地方', () => {
  it('窗口变了大小、一帧挪出老远：整条跟着搬，不甩出去；跑得再快也还是照常摆', () => {
    const root = (x: number): { x: number; y: number; angleRad: number } => ({ x, y: 0, angleRad: Math.PI / 2 });
    const settled = (): ReturnType<typeof createVerletChain> => {
      const c = createVerletChain(spec);
      c.reset(root(0));
      for (let i = 0; i < 240; i++) c.step(1 / 60, root(0), calm);
      return c;
    };
    const tip = (c: ReturnType<typeof createVerletChain>, x: number): number => (c.nodes.at(-1)?.x ?? 0) - x;
    const c = settled();
    const rest = tip(c, 0);
    let worst = 0;
    for (let i = 0; i < 30; i++) {
      c.step(1 / 60, root(600), calm);
      worst = Math.max(worst, Math.abs(tip(c, 600) - rest));
    }
    expect(worst).toBeLessThan(0.5);
    const flung = settled();
    flung.step(1 / 60, root(60), calm);
    expect(Math.abs(tip(flung, 60) - rest)).toBeGreaterThan(5);
  });
});

describe('reservePerch：按同伴体型给出的间距', () => {
  it('宽体型同伴要求更大的间距时，栖息点让到身体之外', () => {
    // 同伴在 500，体型宽到需要 130px 才不叠；默认 72px 的间距不够
    const x = reservePerch(520, 300, 800, [500], 72, [130]);
    expect(Math.abs(x - 500)).toBeGreaterThanOrEqual(129.5);
  });
  it('单独间距小于默认值时仍以默认值为下限', () => {
    const x = reservePerch(520, 300, 800, [500], 72, [10]);
    expect(Math.abs(x - 500)).toBeGreaterThanOrEqual(71.5);
  });
});

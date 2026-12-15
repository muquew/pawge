import type { StageInteractionEvent } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { GestureRecognizer, HoverTracker, type GestureSink, type PointerKind } from '../src/gestures.js';

function rig() {
  const events: Array<StageInteractionEvent | { type: 'menu'; x: number; y: number } | { type: 'dragBegan' } | { type: 'ended' }> = [];
  const sink: GestureSink = {
    interaction: (_slot, e) => events.push(e),
    menu: (_slot, x, y) => events.push({ type: 'menu', x, y }),
    dragBegan: () => events.push({ type: 'dragBegan' }),
    sequenceEnded: () => events.push({ type: 'ended' }),
  };
  const g = new GestureRecognizer(sink);
  const down = (x: number, y: number, t: number, kind: PointerKind = 'mouse', button = 0): void => {
    g.down({ pointerId: 1, x, y, t, kind, button }, 'slot-0');
  };
  const types = (): string[] => events.map((e) => e.type);
  return { g, events, down, types };
}

describe('GestureRecognizer（蓝图 3.3 阈值表）', () => {
  it('鼠标：位移 < 8px 松手为 tap', () => {
    const r = rig();
    r.down(100, 100, 0);
    r.g.move({ pointerId: 1, x: 105, y: 102, t: 50 });
    r.g.up({ pointerId: 1, x: 105, y: 102, t: 90 });
    expect(r.types()).toEqual(['tap', 'ended']);
  });

  it('鼠标：位移达到 8px 进入拖拽，之后逐帧 dragMove，松手抛出', () => {
    const r = rig();
    r.down(100, 100, 0);
    r.g.move({ pointerId: 1, x: 108, y: 100, t: 20 });
    expect(r.types()).toEqual(['dragBegan', 'grabStart', 'dragMove']);
    for (let i = 1; i <= 5; i++) r.g.move({ pointerId: 1, x: 108 + i * 20, y: 100, t: 20 + i * 16 });
    r.g.up({ pointerId: 1, x: 208, y: 100, t: 100 });
    const rel = r.events.find((e) => e.type === 'throwRelease');
    expect(rel).toMatchObject({ type: 'throwRelease', x: 208 });
    if (rel?.type === 'throwRelease') expect(rel.vx).toBeGreaterThan(1000);
    expect(r.types().at(-1)).toBe('ended');
  });

  it('鼠标：原地按住 200ms 进入拖拽（199ms 不进入）', () => {
    const r = rig();
    r.down(100, 100, 0);
    r.g.tick(199);
    expect(r.types()).toEqual([]);
    r.g.tick(200);
    expect(r.types()).toEqual(['dragBegan', 'grabStart']);
  });

  it('鼠标右键直接呼出菜单，不形成按下序列', () => {
    const r = rig();
    r.down(50, 60, 0, 'mouse', 2);
    expect(r.events).toEqual([{ type: 'menu', x: 50, y: 60 }]);
    expect(r.g.activePointerId).toBeNull();
  });

  it('触屏：原地静按 480ms 呼出菜单，之后松手不产生 tap', () => {
    const r = rig();
    r.down(100, 100, 0, 'touch');
    r.g.move({ pointerId: 1, x: 104, y: 103, t: 200 });
    r.g.tick(479);
    expect(r.types()).toEqual([]);
    r.g.tick(480);
    expect(r.types()).toEqual(['menu']);
    r.g.up({ pointerId: 1, x: 104, y: 103, t: 700 });
    expect(r.types()).toEqual(['menu', 'ended']);
  });

  it('触屏：按住 300ms 不会像鼠标那样进入拖拽，移动 8px 立即拖拽', () => {
    const r = rig();
    r.down(100, 100, 0, 'touch');
    r.g.tick(300);
    expect(r.types()).toEqual([]);
    r.g.move({ pointerId: 1, x: 100, y: 109, t: 310 });
    expect(r.types().slice(0, 2)).toEqual(['dragBegan', 'grabStart']);
  });

  it('双击：280ms 内且相距 < 16px', () => {
    const r = rig();
    r.down(100, 100, 0);
    r.g.up({ pointerId: 1, x: 100, y: 100, t: 60 });
    r.down(104, 102, 200);
    r.g.up({ pointerId: 1, x: 104, y: 102, t: 260 });
    expect(r.types().filter((t) => t !== 'ended')).toEqual(['tap', 'doubleTap']);
  });

  it('超出窗口或距离不算双击', () => {
    const r = rig();
    r.down(100, 100, 0);
    r.g.up({ pointerId: 1, x: 100, y: 100, t: 10 });
    r.down(100, 100, 300);
    r.g.up({ pointerId: 1, x: 100, y: 100, t: 310 });
    r.down(130, 100, 400);
    r.g.up({ pointerId: 1, x: 130, y: 100, t: 410 });
    expect(r.types().filter((t) => t !== 'ended')).toEqual(['tap', 'tap', 'tap']);
  });

  it('拖拽中取消（失去捕获、窗口失焦）：原地放下，速度为 0', () => {
    const r = rig();
    r.down(100, 100, 0);
    r.g.move({ pointerId: 1, x: 150, y: 100, t: 30 });
    r.g.cancel(1, 40);
    expect(r.events.at(-2)).toEqual({ type: 'throwRelease', x: 150, y: 100, vx: 0, vy: 0 });
    expect(r.g.activePointerId).toBeNull();
  });

  it('松手前停顿超过采样窗口时速度为 0（不会被“甩”出去）', () => {
    const r = rig();
    r.down(100, 100, 0);
    r.g.move({ pointerId: 1, x: 200, y: 100, t: 20 });
    r.g.up({ pointerId: 1, x: 200, y: 100, t: 400 });
    expect(r.events.find((e) => e.type === 'throwRelease')).toMatchObject({ vx: 0, vy: 0 });
  });

  it('其他指针的事件被忽略', () => {
    const r = rig();
    r.down(100, 100, 0);
    r.g.move({ pointerId: 2, x: 300, y: 300, t: 10 });
    r.g.up({ pointerId: 2, x: 300, y: 300, t: 20 });
    expect(r.types()).toEqual([]);
  });
});

describe('HoverTracker（悬停与往复抚摸）', () => {
  it('进入与离开产出 hoverStart / hoverEnd', () => {
    const ev: string[] = [];
    const h = new HoverTracker((_s, e) => ev.push(e.type));
    h.sample(10, 10, 0, null);
    h.sample(20, 10, 16, 'a');
    h.sample(30, 10, 32, 'a');
    h.sample(40, 10, 48, null);
    expect(ev).toEqual(['hoverStart', 'hoverEnd']);
  });

  it('900ms 内两次往复（速度 >= 60px/s）产出一次 pet，强度在 (0, 1]', () => {
    const out: StageInteractionEvent[] = [];
    const h = new HoverTracker((_s, e) => out.push(e));
    const xs = [100, 110, 120, 110, 100, 110, 120];
    xs.forEach((x, i) => {
      h.sample(x, 50, i * 50, 'a');
    });
    const pets = out.filter((e) => e.type === 'pet');
    expect(pets.length).toBe(1);
    const p = pets[0];
    if (p?.type === 'pet') expect(p.intensity).toBeGreaterThan(0);
  });

  it('缓慢移动不算抚摸', () => {
    const out: string[] = [];
    const h = new HoverTracker((_s, e) => out.push(e.type));
    [100, 101, 102, 101, 100, 101].forEach((x, i) => {
      h.sample(x, 50, i * 100, 'a');
    });
    expect(out).toEqual(['hoverStart']);
  });
});

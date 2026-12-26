import type { LocomotionAdapter, LocomotionSnapshot, PageSnapshot, PetWorld } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { entityId } from '../ids.js';
import { createSnapshot } from '../snapshot.js';
import { TEST_VIEWPORT } from './puppet.js';
import { rectsIntersect, withSeededRandom } from './util.js';

export interface LocomotionConformanceOptions {
  readonly create: () => LocomotionAdapter;
  readonly snapshot?: PageSnapshot | undefined;
  /** 跨帧率弹道一致性的位置容差（像素），蓝图 8.3 要求恒等，默认 0.5 */
  readonly tolerancePx?: number | undefined;
}

function run(loco: LocomotionAdapter, snap: PageSnapshot, vp: PetWorld['viewport'], fps: number, seconds: number, script: (t: number, l: LocomotionAdapter) => void): LocomotionSnapshot[] {
  const out: LocomotionSnapshot[] = [];
  const dt = 1 / fps;
  const frames = Math.round(seconds * fps);
  for (let i = 1; i <= frames; i++) {
    script((i - 1) / fps, loco);
    const s = loco.step(dt, snap, [], vp);
    if (i % fps === 0) out.push(s);
  }
  return out;
}

/** LocomotionAdapter 一致性套件（蓝图 2.2、8.3） */
export function describeLocomotionConformance(name: string, opts: LocomotionConformanceOptions): void {
  const snap = opts.snapshot ?? createSnapshot();
  const vp: PetWorld['viewport'] = { ...TEST_VIEWPORT, width: snap.viewport.width, height: snap.viewport.height, visible: { x: 0, y: 0, width: snap.viewport.width, height: snap.viewport.height } };
  const tol = opts.tolerancePx ?? 0.5;

  describe(`LocomotionAdapter 一致性：${name}`, () => {
    it('出生在可见区内且避开回避区（含悬浮挂件）', async () => {
      const widget = { id: entityId('widget'), rect: { x: snap.viewport.width - 120, y: snap.viewport.height - 120, width: 100, height: 100 }, reason: 'floatingWidget' as const };
      const s2: PageSnapshot = { ...snap, avoidZones: [widget] };
      for (let seed = 1; seed <= 20; seed++) {
        await withSeededRandom(seed, () => {
          const loco = opts.create();
          loco.spawn(s2, [], vp);
          const st = loco.step(1 / 60, s2, [], vp);
          expect(st.x).toBeGreaterThanOrEqual(0);
          expect(st.x).toBeLessThanOrEqual(vp.width);
          const body = { x: st.x - 20, y: st.y - 72, width: 40, height: 72 };
          expect(rectsIntersect(body, widget.rect), `seed ${String(seed)} 出生在悬浮挂件上`).toBe(false);
        });
      }
    });

    it('15 / 30 / 60 / 144 / 240 fps 下弹道逐秒一致（蓝图 8.3、9.3）', async () => {
      // 事件放在整秒时刻，使所有被测帧率都恰好在同一模拟时刻触发
      const events = (fps: number) => (t: number, l: LocomotionAdapter): void => {
        const f = Math.round(t * fps);
        if (f === fps) l.hop();
        if (f === 2 * fps) l.moveToPoint(snap.viewport.width * 0.7, { speed: 'run' });
      };
      const trace = (fps: number): Promise<LocomotionSnapshot[]> =>
        withSeededRandom(7, () => {
          const l = opts.create();
          l.spawn(snap, [], vp);
          return run(l, snap, vp, fps, 6, events(fps));
        });
      const baseline = await trace(60);
      for (const fps of [15, 30, 144, 240]) {
        const other = await trace(fps);
        for (let i = 0; i < baseline.length; i++) {
          const a = baseline[i];
          const b = other[i];
          expect(a && b).toBeTruthy();
          if (a && b) {
            expect(Math.abs(a.x - b.x), `${String(fps)}fps 第 ${String(i + 1)} 秒 x`).toBeLessThanOrEqual(tol);
            expect(Math.abs(a.y - b.y), `${String(fps)}fps 第 ${String(i + 1)} 秒 y`).toBeLessThanOrEqual(tol);
          }
        }
      }
    });

    it('长时间漫游数值有限、不离开布局视口水平范围', async () => {
      await withSeededRandom(3, () => {
        const l = opts.create();
        l.spawn(snap, [], vp);
        for (let i = 0; i < 60 * 60; i++) {
          if (i % 180 === 0) l.moveToPoint(Math.random() * vp.width, { speed: Math.random() < 0.3 ? 'run' : 'walk' });
          if (i % 420 === 0) l.hop();
          const s = l.step(1 / 60, snap, [], vp);
          for (const v of [s.x, s.y, s.vx, s.vy, s.gaitPhase, s.groundDistancePx]) expect(Number.isFinite(v)).toBe(true);
          expect(s.x).toBeGreaterThanOrEqual(-1);
          expect(s.x).toBeLessThanOrEqual(vp.width + 1);
        }
      });
    });

    it('拖拽跟手、抛掷后落地', () => {
      const l = opts.create();
      l.spawn(snap, [], vp);
      l.step(1 / 60, snap, [], vp);
      l.beginDrag(300, 300);
      let s = l.step(1 / 60, snap, [], vp);
      expect(s.stance).toBe('dragged');
      l.moveDrag(360, 280, 60, -20);
      s = l.step(1 / 60, snap, [], vp);
      expect(Math.abs(s.x - 360)).toBeLessThanOrEqual(40);
      l.releaseDrag(900, -400);
      for (let i = 0; i < 60 * 6; i++) s = l.step(1 / 60, snap, [], vp);
      expect(['grounded', 'climbing']).toContain(s.stance);
    });

    it('抛出视口后 2.5s 看门狗触发回归，数秒内回到可见区', () => {
      const l = opts.create();
      l.spawn(snap, [], vp);
      l.step(1 / 60, snap, [], vp);
      l.beginDrag(vp.width - 10, 200);
      l.moveDrag(vp.width + 200, 200, 210, 0);
      l.step(1 / 60, snap, [], vp);
      l.releaseDrag(3000, -200);
      l.step(1 / 60, snap, [], vp);
      let s: LocomotionSnapshot;
      let back = false;
      for (let i = 0; i < 60 * 8 && !back; i++) {
        s = l.step(1 / 60, snap, [], vp);
        back = s.x >= 0 && s.x <= vp.width && s.y <= vp.height + 1 && s.offscreenDurationSec === 0;
      }
      expect(back).toBe(true);
    });

    it('能导航到可达平台并锚定其上（不管出生在哪儿、这会儿正在做什么）', async () => {
      const target = snap.platforms.find((p) => p.semantic !== 'edge' && p.rect.y > 200);
      expect(target).toBeDefined();
      if (!target) return;
      // 出生点是随机的：挨着屏幕边出生的，一秒后可能正往别处爬，点名的时候它还没落稳
      for (let seed = 1; seed <= 110; seed++) {
        await withSeededRandom(seed, () => {
          const l = opts.create();
          l.spawn(snap, [], vp);
          for (let i = 0; i < 60; i++) l.step(1 / 60, snap, [], vp);
          expect(l.navigateToPlatform(target.id), `seed ${String(seed)}`).toBe(true);
          let s = l.getState();
          for (let i = 0; i < 60 * 20 && s.anchorPlatformId !== target.id; i++) s = l.step(1 / 60, snap, [], vp);
          for (let i = 0; i < 60 && s.inTransit; i++) s = l.step(1 / 60, snap, [], vp);
          expect(s.anchorPlatformId, `seed ${String(seed)}`).toBe(target.id);
          expect(Math.abs(s.y - target.rect.y)).toBeLessThanOrEqual(2);
        });
      }
    });
  });
}
